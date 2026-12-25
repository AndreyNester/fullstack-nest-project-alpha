import { Inject, Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import type { Redis } from 'ioredis';
import { createHash, randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import type { CacheConfig } from './cache.tokens';
import { CACHE_CONFIG, REDIS_CLIENT } from './cache.tokens';

interface SearchParams {
	q: string;
	limit: number;
	offset: number;
}
type CacheRead<T> =
	| { available: false; hit: false }
	| { available: true; hit: false }
	| { available: true; hit: true; value: T };

const CONNECTION_COOLDOWN_MS = 1000;
const WARNING_INTERVAL_MS = 1000;
const SHUTDOWN_TIMEOUT_MS = 500;

const LOCK_RETRY_DELAYS_MS = [75, 150, 225];

// Lua скрипт , атомарно выполняется на стороне Redis, проверяет значение ключа KEYS[1] на равенстве с переданным литераьны занчением ARGV[1]
// Нужно для удостоверения принадлежности к блокировки, для дальнейшего удаление ключа
const RELEASE_LOCK_SCRIPT = `
	if redis.call('get', KEYS[1]) == ARGV[1] then
		return redis.call('del', KEYS[1])
	end
	return 0
`;

export function ttlWithJitter(ttlSeconds: number, random: () => number = Math.random): number {
	const spread = Math.floor(ttlSeconds * 0.1);
	const offset = Math.floor(random() * (2 * spread + 1)) - spread;

	return ttlSeconds + offset;
}

@Injectable()
export class CacheService implements OnModuleDestroy {
	private readonly logger = new Logger(CacheService.name);
	private readonly lastWarningAt = new Map<string, number>();
	private connectionPromise: Promise<boolean> | null = null;
	private retryAfter = 0;
	private shuttingDown = false;

	constructor(
		@Inject(CACHE_CONFIG) private readonly config: CacheConfig,
		@Inject(REDIS_CLIENT) private readonly redis: Redis | null,
	) {
		this.redis?.on('error', (error: Error) => {
			this.logFailure('client', error);
		});
	}

	get projectsTtlSeconds(): number {
		return this.config.projectsTtlSeconds;
	}

	get searchTtlSeconds(): number {
		return this.config.searchTtlSeconds;
	}

	private workspacePrefix(workspaceId: string): string {
		return `wsdocs:v1:workspace:${workspaceId}`;
	}

	// название ключика по которому будем смотреть акутальную версию кеша с учетом tenance
	workspaceVersionKey(workspaceId: string): string {
		return `${this.workspacePrefix(workspaceId)}:version`;
	}

	// название ключа по которому будет складываться/доставить кеш с учетом версии и tenance
	projectsKey(workspaceId: string, version: string): string {
		return `${this.workspacePrefix(workspaceId)}:v${version}:projects`;
	}

	// название ключа по которому будет складываться/доставить кеш с учетом версии и tenance
	searchKey(workspaceId: string, version: string, params: SearchParams): string {
		const canonicalParams = JSON.stringify({
			q: params.q.trim(),
			limit: params.limit,
			offset: params.offset,
		});
		const hash = createHash('sha256').update(canonicalParams).digest('hex');

		return `${this.workspacePrefix(workspaceId)}:v${version}:search:${hash}`;
	}

	async getWorkspaceVersion(workspaceId: string): Promise<string | null> {
		const redis = this.redis;
		if (!redis || !(await this.ensureConnected())) return null;

		try {
			const version = await redis.get(this.workspaceVersionKey(workspaceId));
			return version ?? '0';
		} catch (error) {
			this.logFailure('GET version', error);
			return null;
		}
	}

	async invalidateWorkspace(workspaceId: string): Promise<void> {
		const redis = this.redis;
		if (!redis || !(await this.ensureConnected())) return;

		try {
			await redis.incr(this.workspaceVersionKey(workspaceId));
		} catch (error) {
			this.logFailure('INCR version', error);
		}
	}

	async remember<T>(key: string, ttlSeconds: number, load: () => Promise<T>): Promise<T> {
		const redis = this.redis;
		if (!this.config.enabled || !redis) return load();

		const firstRead = await this.read<T>(key);
		if (firstRead.hit) return firstRead.value;
		if (!firstRead.available) return load();

		const lockKey = `${key}:lock`;
		const token = randomUUID();

		let acquired: string | null;
		try {
			acquired = await redis.set(lockKey, token, 'PX', this.config.lockTtlMs, 'NX');
		} catch (error) {
			this.logFailure('lock acquisition', error);
			return load();
		}

		if (acquired === 'OK') {
			try {
				// Между первым cache miss и захватом блокировки другой запрос мог успеть загрузить данные, заполнить кеш и освободить блокировку. Поэтому double check
				const secondRead = await this.read<T>(key);
				if (secondRead.hit) return secondRead.value;
				if (!secondRead.available) return load();

				const value = await load();
				await this.write(key, value, ttlSeconds);
				return value;
			} finally {
				await this.releaseLock(lockKey, token);
			}
		}

		for (const delayMs of LOCK_RETRY_DELAYS_MS) {
			await delay(delayMs);

			const retry = await this.read<T>(key);
			if (retry.hit) return retry.value;
			if (!retry.available) return load();
		}

		return load();
	}

	private async releaseLock(lockKey: string, token: string): Promise<void> {
		try {
			await this.redis?.eval(RELEASE_LOCK_SCRIPT, 1, lockKey, token);
		} catch (error) {
			this.logFailure('lock release', error);
		}
	}

	private async read<T>(key: string): Promise<CacheRead<T>> {
		const redis = this.redis;
		if (!redis || !(await this.ensureConnected())) {
			return { available: false, hit: false };
		}

		let raw: string | null;
		try {
			raw = await redis.get(key);
		} catch (error) {
			this.logFailure('GET', error);
			return { available: false, hit: false };
		}

		if (raw === null) {
			return { available: true, hit: false };
		}

		try {
			const value = JSON.parse(raw) as T;
			return { available: true, hit: true, value };
		} catch (error) {
			this.logFailure('JSON parse', error);
			await this.deleteCorruptedKey(key);
			return { available: true, hit: false };
		}
	}

	private async deleteCorruptedKey(key: string): Promise<void> {
		try {
			await this.redis?.del(key);
		} catch (error) {
			this.logFailure('DEL corrupted key', error);
		}
	}

	private async write<T>(key: string, value: T, ttlSeconds: number): Promise<void> {
		const redis = this.redis;
		if (!redis || !(await this.ensureConnected())) return;

		try {
			const payload = JSON.stringify(value);
			const ttl = ttlWithJitter(ttlSeconds);
			await redis.set(key, payload, 'EX', ttl);
		} catch (error) {
			this.logFailure('SET', error);
		}
	}

	private async ensureConnected(): Promise<boolean> {
		const redis = this.redis;
		if (!this.config.enabled || !redis || this.shuttingDown) return false;
		if (redis.status === 'ready') return true;
		if (this.connectionPromise) return this.connectionPromise;
		if (Date.now() < this.retryAfter) return false;

		if (redis.status !== 'wait' && redis.status !== 'end') return false;

		this.connectionPromise = redis
			.connect()
			.then(() => redis.status === 'ready' && !this.shuttingDown)
			.catch((error: unknown) => {
				this.retryAfter = Date.now() + CONNECTION_COOLDOWN_MS;
				this.logFailure('connect', error);
				return false;
			})
			.finally(() => {
				this.connectionPromise = null;
			});

		return this.connectionPromise;
	}

	private logFailure(operation: string, error: unknown): void {
		const now = Date.now();
		const previous = this.lastWarningAt.get(operation);
		if (previous !== undefined && now - previous < WARNING_INTERVAL_MS) return;

		this.lastWarningAt.set(operation, now);

		const name = error instanceof Error ? error.name : 'UnknownError';
		const code = error instanceof Error && 'code' in error ? error.code : undefined;
		const safeName = /^[A-Za-z][A-Za-z0-9_]{0,63}$/.test(name) ? name : 'Error';
		const safeCode =
			typeof code === 'string' && /^[A-Z][A-Z0-9_]{0,63}$/.test(code) ? code : undefined;

		this.logger.warn({
			operation,
			name: safeName,
			...(safeCode ? { code: safeCode } : {}),
		});
	}

	async onModuleDestroy(): Promise<void> {
		this.shuttingDown = true;
		const redis = this.redis;
		if (!redis || redis.status === 'end') return;

		let timer: NodeJS.Timeout | undefined;
		let onEnd: (() => void) | undefined;

		try {
			const closed = new Promise<void>((resolve) => {
				onEnd = resolve;
				redis.once('end', onEnd);
			});
			const timeout = new Promise<never>((_, reject) => {
				timer = setTimeout(() => reject(new Error('Redis shutdown timeout')), SHUTDOWN_TIMEOUT_MS);
			});

			if (redis.status === 'ready') {
				await Promise.race([Promise.all([redis.quit(), closed]), timeout]);
			} else {
				redis.disconnect();
				await Promise.race([closed, timeout]);
			}
		} catch (error) {
			this.logFailure('shutdown', error);
			redis.disconnect();

			// через setImmediate() мы даём Node.js возможность обработать ожидающие асинхронные события, потенциально связанные с закрытием сокета Redis, прежде чем перейти в finally.
			await new Promise<void>((resolve) => setImmediate(resolve));
		} finally {
			clearTimeout(timer);
			if (onEnd) redis.off('end', onEnd);
		}
	}
}

import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import Redis from 'ioredis';
import { CacheService } from './cache.service';
import type { CacheConfig } from './cache.tokens';
import { CACHE_CONFIG, REDIS_CLIENT } from './cache.tokens';

function parseEnabled(value: string | undefined): boolean {
	if (value === undefined || value === 'false') return false;
	if (value === 'true') return true;

	throw new Error('CACHE_ENABLED must be true or false');
}

function positiveInteger(value: string | undefined, fallback: number, name: string): number {
	const parsed = Number(value ?? fallback);

	if (!Number.isSafeInteger(parsed) || parsed < 1) {
		throw new Error(`${name} must be a positive integer`);
	}

	return parsed;
}

@Module({
	providers: [
		{
			provide: CACHE_CONFIG,
			inject: [ConfigService],
			useFactory: (config: ConfigService): CacheConfig => ({
				enabled: parseEnabled(config.get<string>('CACHE_ENABLED')),
				projectsTtlSeconds: positiveInteger(
					config.get<string>('CACHE_PROJECTS_TTL_SECONDS'),
					60,
					'CACHE_PROJECTS_TTL_SECONDS',
				),
				searchTtlSeconds: positiveInteger(
					config.get<string>('CACHE_SEARCH_TTL_SECONDS'),
					30,
					'CACHE_SEARCH_TTL_SECONDS',
				),
				lockTtlMs: positiveInteger(
					config.get<string>('CACHE_LOCK_TTL_MS'),
					5000,
					'CACHE_LOCK_TTL_MS',
				),
			}),
		},
		{
			provide: REDIS_CLIENT,
			inject: [ConfigService, CACHE_CONFIG],
			useFactory: (config: ConfigService, cacheConfig: CacheConfig): Redis | null => {
				if (!cacheConfig.enabled) return null;

				const url = config.get<string>('REDIS_URL')?.trim();
				if (!url) {
					throw new Error('REDIS_URL is required when cache is enabled');
				}

				return new Redis(url, {
					lazyConnect: true,
					enableOfflineQueue: false,
					enableReadyCheck: true,
					maxRetriesPerRequest: 1,
					connectTimeout: 500,
					retryStrategy: () => null,
				});
			},
		},
		CacheService,
	],
	exports: [CacheService],
})
export class CacheModule {}

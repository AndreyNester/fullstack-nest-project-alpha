export const CACHE_CONFIG = Symbol('CACHE_CONFIG');
export const REDIS_CLIENT = Symbol('REDIS_CLIENT');

export interface CacheConfig {
	enabled: boolean;
	projectsTtlSeconds: number;
	searchTtlSeconds: number;
	lockTtlMs: number;
}

import type { SecondaryStorage } from 'better-auth'
import type { Redis } from 'ioredis'

/** Better Auth secondary storage (sessions cache, rate limits) backed by Redis. */
export function redisStorage(redis: Redis, prefix = 'auth:'): SecondaryStorage {
  const k = (key: string) => prefix + key
  return {
    get: (key) => redis.get(k(key)),
    getAndDelete: (key) => redis.getdel(k(key)),
    async set(key, value, ttl) {
      if (ttl) await redis.set(k(key), value, 'EX', ttl)
      else await redis.set(k(key), value)
    },
    async delete(key) {
      await redis.del(k(key))
    },
    async increment(key, ttl) {
      if (!Number.isInteger(ttl) || ttl <= 0) {
        throw new TypeError('Redis increment TTL must be a positive integer')
      }
      const results = await redis.multi().incr(k(key)).expire(k(key), ttl, 'NX').exec()
      return Number(results?.[0]?.[1] ?? 0)
    },
  }
}

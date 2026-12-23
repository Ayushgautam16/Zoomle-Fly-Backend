import { Injectable } from '@nestjs/common';
import type { ThrottlerStorage } from '@nestjs/throttler';
import type { Redis } from 'ioredis';

interface ThrottlerStorageRecord {
  totalHits: number;
  timeToExpire: number;
  isBlocked: boolean;
  timeToBlockExpire: number;
}

@Injectable()
export class RedisThrottlerStorage implements ThrottlerStorage {
  private readonly fallback = new Map<string, { hits: number; expiresAt: number }>();

  constructor(private readonly redis: Redis) {}

  async increment(
    key: string,
    ttl: number,
    limit: number,
    blockDuration: number,
    throttlerName: string,
  ): Promise<ThrottlerStorageRecord> {
    const redisKey = `zf:throttle:${throttlerName}:${key}`;
    const blockKey = `${redisKey}:blocked`;
    const ttlMs = Math.max(1000, ttl);

    try {
      if (this.redis.status === 'wait') {
        await this.redis.connect();
      }
      const blockedTtl = await this.redis.pttl(blockKey);
      if (blockedTtl > 0) {
        return {
          totalHits: limit + 1,
          timeToExpire: blockedTtl,
          isBlocked: true,
          timeToBlockExpire: blockedTtl,
        };
      }

      const hits = await this.redis.incr(redisKey);
      let timeToExpire = await this.redis.pttl(redisKey);
      if (hits === 1 || timeToExpire < 0) {
        await this.redis.pexpire(redisKey, ttlMs);
        timeToExpire = ttlMs;
      }

      let isBlocked = false;
      let timeToBlockExpire = 0;
      if (hits > limit && blockDuration > 0) {
        await this.redis.set(blockKey, '1', 'PX', blockDuration);
        isBlocked = true;
        timeToBlockExpire = blockDuration;
      }

      return { totalHits: hits, timeToExpire, isBlocked, timeToBlockExpire };
    } catch {
      // In-memory safety fallback only if Redis is transiently unreachable
      const now = Date.now();
      const entry = this.fallback.get(redisKey);
      if (!entry || entry.expiresAt <= now) {
        this.fallback.set(redisKey, { hits: 1, expiresAt: now + ttlMs });
        return { totalHits: 1, timeToExpire: ttlMs, isBlocked: false, timeToBlockExpire: 0 };
      }
      entry.hits += 1;
      const remaining = Math.max(0, entry.expiresAt - now);
      return {
        totalHits: entry.hits,
        timeToExpire: remaining,
        isBlocked: entry.hits > limit && blockDuration > 0,
        timeToBlockExpire: entry.hits > limit ? blockDuration : 0,
      };
    }
  }
}

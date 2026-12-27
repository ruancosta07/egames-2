import { Injectable, Logger, type OnModuleDestroy } from '@nestjs/common';
import { Redis } from 'ioredis';

interface MemoryEntry {
  value: string;
  expiresAt: number | null;
}

export interface IncrementResult {
  count: number;
  ttlSeconds: number;
}

const INCR_WITH_TTL_LUA = `
local current = redis.call("INCR", KEYS[1])
if current == 1 then
  redis.call("EXPIRE", KEYS[1], tonumber(ARGV[1]))
end
local ttl = redis.call("TTL", KEYS[1])
if ttl < 0 then
  redis.call("EXPIRE", KEYS[1], tonumber(ARGV[1]))
  ttl = tonumber(ARGV[1])
end
return { current, ttl }
`;

@Injectable()
export class RedisService implements OnModuleDestroy {
  private readonly logger = new Logger(RedisService.name);
  private readonly memoryStore = new Map<string, MemoryEntry>();
  private client: Redis | null = null;
  private redisUnavailable = false;

  constructor() {
    const redisUrl = process.env.REDIS_URL?.trim();
    const isTestEnv =
      process.env.VITEST === 'true' || process.env.NODE_ENV === 'test';
    const useRedisInTests = process.env.E2E_USE_REDIS === 'true';

    if (redisUrl && (!isTestEnv || useRedisInTests)) {
      this.client = new Redis(redisUrl, {
        lazyConnect: true,
        maxRetriesPerRequest: 2,
        retryStrategy: (times) => (times <= 3 ? Math.min(times * 200, 1000) : null),
      });

      this.client.on('error', (err) => {
        if (!this.redisUnavailable) {
          this.logger.warn(
            `Redis indisponível (${err.message}); usando fallback em memória.`,
          );
          this.redisUnavailable = true;
        }
      });

      this.client.on('ready', () => {
        this.redisUnavailable = false;
      });
    }
  }

  async onModuleDestroy(): Promise<void> {
    if (this.client) {
      const client = this.client;
      this.client = null;
      await client.quit().catch(() => {
        client.disconnect();
      });
    }
    this.memoryStore.clear();
  }

  private getActiveMemoryEntry(key: string): MemoryEntry | null {
    const entry = this.memoryStore.get(key);
    if (!entry) {
      return null;
    }
    if (entry.expiresAt !== null && entry.expiresAt <= Date.now()) {
      this.memoryStore.delete(key);
      return null;
    }
    return entry;
  }

  private async runWithFallback<T>(
    redisOp: (client: Redis) => Promise<T>,
    memoryOp: () => T | Promise<T>,
  ): Promise<T> {
    if (!this.client || this.redisUnavailable) {
      return memoryOp();
    }

    try {
      return await redisOp(this.client);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      if (!this.redisUnavailable) {
        this.logger.warn(
          `Falha ao executar comando no Redis (${message}); utilizando fallback em memória.`,
        );
        this.redisUnavailable = true;
      }
      return memoryOp();
    }
  }

  async get(key: string): Promise<string | null> {
    return this.runWithFallback(
      (client) => client.get(key),
      () => this.getActiveMemoryEntry(key)?.value ?? null,
    );
  }

  async set(key: string, value: string, ttlSeconds?: number): Promise<void> {
    await this.runWithFallback(
      async (client) => {
        if (ttlSeconds && ttlSeconds > 0) {
          await client.set(key, value, 'EX', ttlSeconds);
        } else {
          await client.set(key, value);
        }
      },
      () => {
        const expiresAt =
          ttlSeconds && ttlSeconds > 0 ? Date.now() + ttlSeconds * 1000 : null;
        this.memoryStore.set(key, { value, expiresAt });
      },
    );
  }

  async del(...keys: string[]): Promise<number> {
    if (keys.length === 0) {
      return 0;
    }

    return this.runWithFallback(
      (client) => client.del(...keys),
      () => {
        let deleted = 0;
        for (const key of keys) {
          if (this.memoryStore.delete(key)) {
            deleted += 1;
          }
        }
        return deleted;
      },
    );
  }

  async getDel(key: string): Promise<string | null> {
    return this.runWithFallback(
      (client) => client.getdel(key),
      () => {
        const entry = this.getActiveMemoryEntry(key);
        if (!entry) {
          return null;
        }
        this.memoryStore.delete(key);
        return entry.value;
      },
    );
  }

  async ttl(key: string): Promise<number> {
    return this.runWithFallback(
      (client) => client.ttl(key),
      () => {
        const entry = this.getActiveMemoryEntry(key);
        if (!entry) {
          return -2;
        }
        if (entry.expiresAt === null) {
          return -1;
        }
        return Math.max(1, Math.ceil((entry.expiresAt - Date.now()) / 1000));
      },
    );
  }

  async incrWithTtl(
    key: string,
    ttlSeconds: number,
  ): Promise<IncrementResult> {
    const safeTtl = Math.max(1, Math.floor(ttlSeconds));

    return this.runWithFallback(
      async (client) => {
        const result = (await client.eval(
          INCR_WITH_TTL_LUA,
          1,
          key,
          String(safeTtl),
        )) as [number | string, number | string];

        return {
          count: Number(result[0]),
          ttlSeconds: Math.max(1, Number(result[1])),
        };
      },
      () => {
        const existing = this.getActiveMemoryEntry(key);
        if (!existing) {
          const expiresAt = Date.now() + safeTtl * 1000;
          this.memoryStore.set(key, { value: '1', expiresAt });
          return { count: 1, ttlSeconds: safeTtl };
        }

        const nextCount = (Number.parseInt(existing.value, 10) || 0) + 1;
        const expiresAt = existing.expiresAt ?? Date.now() + safeTtl * 1000;
        this.memoryStore.set(key, {
          value: String(nextCount),
          expiresAt,
        });

        const remainingTtl = Math.max(
          1,
          Math.ceil((expiresAt - Date.now()) / 1000),
        );
        return { count: nextCount, ttlSeconds: remainingTtl };
      },
    );
  }

  async ping(): Promise<{
    ok: boolean;
    mode: 'redis' | 'memory';
    error?: string;
  }> {
    if (!this.client) {
      return { ok: true, mode: 'memory' };
    }

    try {
      const response = await Promise.race([
        this.client.ping(),
        new Promise<never>((_, reject) =>
          setTimeout(() => reject(new Error('Redis ping timeout')), 2000),
        ),
      ]);
      return { ok: response === 'PONG', mode: 'redis' };
    } catch (error) {
      return {
        ok: false,
        mode: 'redis',
        error: error instanceof Error ? error.message : String(error),
      };
    }
  }
}

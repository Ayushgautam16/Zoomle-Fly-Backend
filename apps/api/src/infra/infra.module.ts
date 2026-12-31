import { Global, Inject, Injectable, Module, type OnModuleDestroy } from '@nestjs/common';
import { getConfig, type AppConfig } from '@zoomle/config';
import { createPrismaClient, type Pool, type PrismaClient } from '@zoomle/database';
import { createLogger, type Logger } from '@zoomle/logger';
import type { RealmJwtSecrets } from '@zoomle/security';
import { Redis } from 'ioredis';
import { EmailService } from './email.service.js';

@Injectable()
export class AppConfigService {
  readonly config: AppConfig = getConfig();
  readonly logger: Logger = createLogger('zoomle-api', this.config.LOG_LEVEL);

  get jwtSecrets(): RealmJwtSecrets {
    return {
      customer: {
        accessSecret: this.config.AUTH_CUSTOMER_ACCESS_SECRET,
        refreshSecret: this.config.AUTH_CUSTOMER_REFRESH_SECRET,
      },
      admin: {
        accessSecret: this.config.AUTH_ADMIN_ACCESS_SECRET,
        refreshSecret: this.config.AUTH_ADMIN_REFRESH_SECRET,
      },
      advertiser: {
        accessSecret: this.config.AUTH_ADVERTISER_ACCESS_SECRET,
        refreshSecret: this.config.AUTH_ADVERTISER_REFRESH_SECRET,
      },
    };
  }
}

@Injectable()
export class PrismaService implements OnModuleDestroy {
  readonly client: PrismaClient;
  private readonly pool: Pool;

  constructor(@Inject(AppConfigService) appConfig: AppConfigService) {
    const { prisma, pool } = createPrismaClient(appConfig.config.DATABASE_URL);
    this.client = prisma;
    this.pool = pool;
  }

  async onModuleDestroy(): Promise<void> {
    await this.client.$disconnect();
    await this.pool.end();
  }
}

@Injectable()
export class RedisService implements OnModuleDestroy {
  readonly client: Redis;

  constructor(@Inject(AppConfigService) appConfig: AppConfigService) {
    const rawUrl = appConfig.config.REDIS_URL.trim();
    let parsed: URL;
    try {
      parsed = new URL(rawUrl);
    } catch {
      throw new Error('Invalid REDIS_URL format: expected redis:// or rediss:// connection URL (no redis-cli prefix or quotes)');
    }
    if (parsed.protocol !== 'redis:' && parsed.protocol !== 'rediss:') {
      throw new Error('Invalid REDIS_URL protocol: expected redis:// or rediss://');
    }
    // Upstash TCP endpoints require TLS (rediss://); prevent ECONNRESET if single-s redis:// is supplied
    const isUpstash = parsed.hostname.endsWith('.upstash.io');
    const useTls = parsed.protocol === 'rediss:' || isUpstash;
    if (isUpstash && parsed.protocol === 'redis:') {
      parsed.protocol = 'rediss:';
    }
    this.client = new Redis(parsed.toString(), {
      maxRetriesPerRequest: 2,
      lazyConnect: true,
      enableReadyCheck: true,
      keepAlive: 10000,
      connectTimeout: 5000,
      commandTimeout: 3000,
      ...(useTls ? { tls: { servername: parsed.hostname } } : {}),
    });
    // Prevent unhandled 'error' events (e.g., Upstash idle ECONNRESET) from crashing the API process
    this.client.on('error', (err) => {
      appConfig.logger.warn({ err: err.message }, 'Redis client transient error');
    });
  }

  async onModuleDestroy(): Promise<void> {
    if (this.client.status === 'ready' || this.client.status === 'connecting') {
      await this.client.quit();
    }
  }
}

@Global()
@Module({
  providers: [AppConfigService, PrismaService, RedisService, EmailService],
  exports: [AppConfigService, PrismaService, RedisService, EmailService],
})
export class InfraModule {}

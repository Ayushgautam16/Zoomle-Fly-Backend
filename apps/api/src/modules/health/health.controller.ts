import { Controller, Get, Inject, ServiceUnavailableException } from '@nestjs/common';
import { SkipThrottle } from '@nestjs/throttler';
import { ErrorCode } from '@zoomle/contracts';
import { Public } from '../../common/auth.guards.js';
import { AppConfigService, PrismaService, RedisService } from '../../infra/infra.module.js';

@Controller('health')
@Public()
@SkipThrottle()
export class HealthController {
  constructor(
    @Inject(AppConfigService) private readonly appConfig: AppConfigService,
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(RedisService) private readonly redis: RedisService,
  ) {}

  @Get('live')
  live() {
    return { status: 'ok', service: 'zoomle-api', timestamp: new Date().toISOString() };
  }

  @Get('ready')
  async ready() {
    let postgresOk = false;
    let redisOk = false;
    try {
      await this.prisma.client.$queryRaw`SELECT 1`;
      postgresOk = true;
    } catch (err) {
      this.appConfig.logger.warn({ dep: 'postgres', code: (err as { code?: string })?.code, err: err instanceof Error ? err.message : 'db_error' }, 'Readiness postgres check failed');
    }
    try {
      if (this.redis.client.status === 'wait') {
        await this.redis.client.connect();
      }
      const pong = await this.redis.client.ping();
      redisOk = pong === 'PONG';
    } catch (err) {
      this.appConfig.logger.warn({ dep: 'redis', err: err instanceof Error ? err.message : 'redis_error' }, 'Readiness redis check failed');
    }
    if (!postgresOk || !redisOk) {
      throw new ServiceUnavailableException({
        code: ErrorCode.SERVICE_UNAVAILABLE,
        message: 'One or more dependencies are unavailable',
      });
    }
    return {
      status: 'ready',
      dependencies: { postgres: 'up', redis: 'up' },
      timestamp: new Date().toISOString(),
    };
  }
}

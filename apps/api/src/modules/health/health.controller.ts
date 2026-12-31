import { Controller, Get, Inject, ServiceUnavailableException } from '@nestjs/common';
import { SkipThrottle } from '@nestjs/throttler';
import { ErrorCode } from '@zoomle/contracts';
import { Public } from '../../common/auth.guards.js';
import { AppConfigService, PrismaService, RedisService } from '../../infra/infra.module.js';

function classifyDepError(err: unknown): 'timeout' | 'auth' | 'tls' | 'network' | 'unknown' {
  const msg = (err instanceof Error ? err.message : '').toLowerCase();
  const code = String((err as { code?: unknown })?.code ?? '').toLowerCase();
  if (msg.includes('timeout') || msg.includes('timed out') || code === 'etimedout' || code === 'p1001') return 'timeout';
  if (msg.includes('wrongpass') || msg.includes('noauth') || msg.includes('password') || msg.includes('auth') || code === '28p01') return 'auth';
  if (msg.includes('cert') || msg.includes('tls') || msg.includes('ssl')) return 'tls';
  if (msg.includes('enetunreach') || msg.includes('econnrefused') || msg.includes('econnreset') || msg.includes('enotfound') || code === 'econnrefused' || code === 'enetunreach') return 'network';
  return 'unknown';
}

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
    let pgReason: string | undefined;
    let redisReason: string | undefined;
    try {
      await this.prisma.client.$queryRaw`SELECT 1`;
      postgresOk = true;
    } catch (err) {
      pgReason = classifyDepError(err);
      this.appConfig.logger.warn({ dep: 'postgres', reason: pgReason, code: (err as { code?: string })?.code, err: err instanceof Error ? err.message : 'db_error' }, 'Readiness postgres check failed');
    }
    try {
      if (this.redis.client.status === 'wait') {
        await this.redis.client.connect();
      }
      const pong = await this.redis.client.ping();
      redisOk = pong === 'PONG';
    } catch (err) {
      redisReason = classifyDepError(err);
      this.appConfig.logger.warn({ dep: 'redis', reason: redisReason, err: err instanceof Error ? err.message : 'redis_error' }, 'Readiness redis check failed');
    }
    if (!postgresOk || !redisOk) {
      throw new ServiceUnavailableException({
        code: ErrorCode.SERVICE_UNAVAILABLE,
        message: 'One or more dependencies are unavailable',
        details: [
          { field: 'postgres', issue: postgresOk ? 'up' : `down:${pgReason ?? 'unknown'}` },
          { field: 'redis', issue: redisOk ? 'up' : `down:${redisReason ?? 'unknown'}` },
        ],
      });
    }
    return {
      status: 'ready',
      dependencies: { postgres: 'up', redis: 'up' },
      timestamp: new Date().toISOString(),
    };
  }
}

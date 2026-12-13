import { Controller, Get, Inject, ServiceUnavailableException } from '@nestjs/common';
import { ErrorCode } from '@zoomle/contracts';
import { Public } from '../../common/auth.guards.js';
import { PrismaService, RedisService } from '../../infra/infra.module.js';

@Controller('health')
@Public()
export class HealthController {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(RedisService) private readonly redis: RedisService,
  ) {}

  @Get('live')
  live() {
    return { status: 'ok', service: 'zoomle-api', timestamp: new Date().toISOString() };
  }

  @Get('ready')
  async ready() {
    try {
      await this.prisma.client.$queryRaw`SELECT 1`;
      if (this.redis.client.status === 'wait') {
        await this.redis.client.connect();
      }
      const pong = await this.redis.client.ping();
      if (pong !== 'PONG') {
        throw new Error('Redis ping failed');
      }
      return {
        status: 'ready',
        dependencies: { postgres: 'up', redis: 'up' },
        timestamp: new Date().toISOString(),
      };
    } catch {
      throw new ServiceUnavailableException({
        code: ErrorCode.SERVICE_UNAVAILABLE,
        message: 'One or more dependencies are unavailable',
      });
    }
  }
}

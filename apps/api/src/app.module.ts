import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { RealmAuthGuard } from './common/auth.guards.js';
import { InfraModule, RedisService } from './infra/infra.module.js';
import { RedisThrottlerStorage } from './infra/redis-throttler.storage.js';
import { AdminModule } from './modules/admin/admin.module.js';
import { AuditModule } from './modules/audit/audit.module.js';
import { AuthModule } from './modules/auth/auth.module.js';
import { HealthController } from './modules/health/health.controller.js';
import { ReportsModule } from './modules/reports/reports.module.js';
import { UsersModule } from './modules/users/users.module.js';

@Module({
  imports: [
    InfraModule,
    ThrottlerModule.forRootAsync({
      inject: [RedisService],
      useFactory: (redisService: RedisService) => ({
        storage: new RedisThrottlerStorage(redisService.client),
        throttlers: [
          {
            ttl: 60_000,
            limit: 120,
          },
        ],
      }),
    }),
    AuditModule,
    AuthModule,
    UsersModule,
    ReportsModule,
    AdminModule,
  ],
  controllers: [HealthController],
  providers: [
    {
      provide: APP_GUARD,
      useClass: ThrottlerGuard,
    },
    {
      provide: APP_GUARD,
      useClass: RealmAuthGuard,
    },
  ],
})
export class AppModule {}

import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { RealmAuthGuard } from './common/auth.guards.js';
import { InfraModule, RedisService } from './infra/infra.module.js';
import { RedisThrottlerStorage } from './infra/redis-throttler.storage.js';
import { AdminModule } from './modules/admin/admin.module.js';
import { AiModule } from './modules/ai/ai.module.js';
import { AuditModule } from './modules/audit/audit.module.js';
import { AuthModule } from './modules/auth/auth.module.js';
import { ChallengesModule } from './modules/challenges/challenges.module.js';
import { CommunitiesModule } from './modules/communities/communities.module.js';
import { EventsModule } from './modules/events/events.module.js';
import { HealthController } from './modules/health/health.controller.js';
import { LmsModule } from './modules/lms/lms.module.js';
import { MediaModule } from './modules/media/media.module.js';
import { MessagingModule } from './modules/messaging/messaging.module.js';
import { MonetizationModule } from './modules/monetization/monetization.module.js';
import { NotificationsModule } from './modules/notifications/notifications.module.js';
import { PostsModule } from './modules/posts/posts.module.js';
import { ReportsModule } from './modules/reports/reports.module.js';
import { SocialModule } from './modules/social/social.module.js';
import { StoriesModule } from './modules/stories/stories.module.js';
import { UsersModule } from './modules/users/users.module.js';
import { VideoModule } from './modules/video/video.module.js';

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
    SocialModule,
    MediaModule,
    PostsModule,
    StoriesModule,
    VideoModule,
    MessagingModule,
    CommunitiesModule,
    LmsModule,
    EventsModule,
    ChallengesModule,
    AiModule,
    MonetizationModule,
    NotificationsModule,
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

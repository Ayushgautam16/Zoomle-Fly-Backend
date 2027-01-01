import {
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Inject,
  Module,
  NotFoundException,
  Param,
  Post,
} from '@nestjs/common';
import { ErrorCode } from '@zoomle/contracts';
import { CurrentUser, Realms } from '../../common/auth.guards.js';
import type { RequestWithContext } from '../../common/correlation.middleware.js';
import { PrismaService } from '../../infra/infra.module.js';

@Controller('notifications')
@Realms('customer')
export class NotificationsController {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  @Get('unread-count')
  async unreadCount(@CurrentUser() user: NonNullable<RequestWithContext['user']>) {
    const count = await this.prisma.client.notification.count({
      where: { recipientId: user.userId, readAt: null },
    });
    return { data: { unreadCount: count } };
  }

  @Get()
  async list(@CurrentUser() user: NonNullable<RequestWithContext['user']>) {
    const rows = await this.prisma.client.notification.findMany({
      where: { recipientId: user.userId },
      orderBy: { createdAt: 'desc' },
      take: 50,
      select: {
        id: true,
        type: true,
        entityType: true,
        entityId: true,
        readAt: true,
        createdAt: true,
        actor: {
          select: {
            id: true,
            profile: { select: { handle: true, displayName: true } },
          },
        },
      },
    });
    return {
      data: rows.map((r) => ({
        id: r.id,
        type: r.type,
        entityType: r.entityType,
        entityId: r.entityId,
        readAt: r.readAt,
        createdAt: r.createdAt,
        actorHandle: r.actor.profile?.handle ?? 'user',
        actorDisplayName: r.actor.profile?.displayName ?? 'User',
      })),
    };
  }

  @Post(':id/read')
  @HttpCode(HttpStatus.OK)
  async markRead(
    @CurrentUser() user: NonNullable<RequestWithContext['user']>,
    @Param('id') id: string,
  ) {
    await this.prisma.client.notification.updateMany({
      where: { id, recipientId: user.userId, readAt: null },
      data: { readAt: new Date() },
    });
    return { data: { read: true, id } };
  }

  @Post('read-all')
  @HttpCode(HttpStatus.OK)
  async markAllRead(@CurrentUser() user: NonNullable<RequestWithContext['user']>) {
    await this.prisma.client.notification.updateMany({
      where: { recipientId: user.userId, readAt: null },
      data: { readAt: new Date() },
    });
    return { data: { readAll: true } };
  }

  @Delete(':id')
  async remove(
    @CurrentUser() user: NonNullable<RequestWithContext['user']>,
    @Param('id') id: string,
  ) {
    const res = await this.prisma.client.notification.deleteMany({
      where: { id, recipientId: user.userId },
    });
    if (res.count === 0) {
      throw new NotFoundException({ code: ErrorCode.NOT_FOUND, message: 'Notification not found' });
    }
    return { data: { deleted: true, id } };
  }
}

@Module({
  controllers: [NotificationsController],
})
export class NotificationsModule {}

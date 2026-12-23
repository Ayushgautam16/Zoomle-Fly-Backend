import {
  Body,
  ConflictException,
  Controller,
  ForbiddenException,
  Get,
  HttpCode,
  HttpStatus,
  Inject,
  Module,
  NotFoundException,
  Param,
  Post,
  Query,
} from '@nestjs/common';
import { z } from 'zod';
import { ErrorCode } from '@zoomle/contracts';
import { CurrentUser, Realms } from '../../common/auth.guards.js';
import type { RequestWithContext } from '../../common/correlation.middleware.js';
import { ZodValidationPipe } from '../../common/zod-validation.pipe.js';
import { PrismaService } from '../../infra/infra.module.js';

const createChannelSchema = z.object({
  handle: z.string().trim().min(3).max(40).regex(/^[a-zA-Z0-9_]+$/),
  name: z.string().trim().min(2).max(100),
  description: z.string().trim().max(1000).optional(),
});

const createVideoSchema = z.object({
  channelId: z.string().uuid().optional(),
  mediaAssetId: z.string().uuid().optional(),
  kind: z.enum(['reel', 'long']).default('long'),
  title: z.string().trim().min(1).max(160),
  description: z.string().trim().max(2000).optional(),
  category: z.string().trim().max(40).default('general'),
  durationSeconds: z.number().int().min(0).max(14400).default(0),
});

const watchProgressSchema = z.object({
  progressSeconds: z.number().int().min(0).max(14400),
});

@Controller()
@Realms('customer')
export class VideoController {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  @Post('channels')
  async createChannel(
    @CurrentUser() user: NonNullable<RequestWithContext['user']>,
    @Body(new ZodValidationPipe(createChannelSchema)) body: z.infer<typeof createChannelSchema>,
  ) {
    const handle = body.handle.toLowerCase();
    const exists = await this.prisma.client.channel.findUnique({ where: { handle } });
    if (exists) throw new ConflictException({ code: ErrorCode.CONFLICT, message: 'Channel handle already taken' });
    const channel = await this.prisma.client.channel.create({
      data: {
        ownerUserId: user.userId,
        handle,
        name: body.name,
        description: body.description ?? null,
      },
    });
    return { data: channel };
  }

  @Get('channels')
  async listChannels(@Query('q') q?: string) {
    const rows = await this.prisma.client.channel.findMany({
      where: {
        status: 'active',
        ...(q?.trim() ? { name: { contains: q.trim(), mode: 'insensitive' } } : {}),
      },
      orderBy: { createdAt: 'desc' },
      take: 40,
    });
    return { data: rows };
  }

  @Post('videos')
  async createVideo(
    @CurrentUser() user: NonNullable<RequestWithContext['user']>,
    @Body(new ZodValidationPipe(createVideoSchema)) body: z.infer<typeof createVideoSchema>,
  ) {
    if (body.channelId) {
      const ch = await this.prisma.client.channel.findUnique({ where: { id: body.channelId } });
      if (!ch || ch.ownerUserId !== user.userId) {
        throw new ForbiddenException({ code: ErrorCode.FORBIDDEN, message: 'Not channel owner' });
      }
    }
    const video = await this.prisma.client.video.create({
      data: {
        authorId: user.userId,
        channelId: body.channelId ?? null,
        mediaAssetId: body.mediaAssetId ?? null,
        kind: body.kind,
        title: body.title,
        description: body.description ?? null,
        category: body.category,
        durationSeconds: body.durationSeconds,
        processingStatus: 'ready',
        status: 'published',
      },
    });
    return { data: video };
  }

  @Get('videos')
  async listVideos(@Query('kind') kind?: string, @Query('category') category?: string, @Query('q') q?: string) {
    const rows = await this.prisma.client.video.findMany({
      where: {
        status: 'published',
        ...(kind === 'reel' || kind === 'long' ? { kind } : {}),
        ...(category?.trim() ? { category: category.trim() } : {}),
        ...(q?.trim() ? { title: { contains: q.trim(), mode: 'insensitive' } } : {}),
      },
      orderBy: { createdAt: 'desc' },
      take: 40,
    });
    return { data: rows };
  }

  @Get('reels')
  async listReels(@CurrentUser() user: NonNullable<RequestWithContext['user']>) {
    const [reels, adFree] = await Promise.all([
      this.prisma.client.video.findMany({
        where: { kind: 'reel', status: 'published' },
        orderBy: { createdAt: 'desc' },
        take: 30,
      }),
      this.prisma.client.adFreeReelsEntitlement.findFirst({
        where: { userId: user.userId, expiresAt: { gt: new Date() } },
        orderBy: { expiresAt: 'desc' },
      }),
    ]);
    return {
      data: reels,
      adConfig: {
        adMobEnabled: false,
        interstitialIntervalSeconds: 210,
        adFreeUntil: adFree?.expiresAt ?? null,
      },
    };
  }

  @Post('videos/:id/progress')
  @HttpCode(HttpStatus.OK)
  async saveProgress(
    @CurrentUser() user: NonNullable<RequestWithContext['user']>,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(watchProgressSchema)) body: z.infer<typeof watchProgressSchema>,
  ) {
    const video = await this.prisma.client.video.findUnique({ where: { id } });
    if (!video) throw new NotFoundException({ code: ErrorCode.NOT_FOUND, message: 'Video not found' });
    const row = await this.prisma.client.videoWatchHistory.upsert({
      where: { userId_videoId: { userId: user.userId, videoId: id } },
      create: { userId: user.userId, videoId: id, progressSeconds: body.progressSeconds },
      update: { progressSeconds: body.progressSeconds },
    });
    return { data: row };
  }

  @Get('videos/history/me')
  async myHistory(@CurrentUser() user: NonNullable<RequestWithContext['user']>) {
    const rows = await this.prisma.client.videoWatchHistory.findMany({
      where: { userId: user.userId },
      orderBy: { updatedAt: 'desc' },
      take: 40,
      include: { video: true },
    });
    return { data: rows };
  }
}

@Module({ controllers: [VideoController] })
export class VideoModule {}

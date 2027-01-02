import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  HttpCode,
  HttpStatus,
  Inject,
  Module,
  NotFoundException,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { z } from 'zod';
import { ErrorCode } from '@zoomle/contracts';
import { CurrentUser, Realms } from '../../common/auth.guards.js';
import type { RequestWithContext } from '../../common/correlation.middleware.js';
import { ZodValidationPipe } from '../../common/zod-validation.pipe.js';
import { PrismaService } from '../../infra/infra.module.js';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const createChannelSchema = z.object({
  handle: z.string().trim().min(3).max(40).regex(/^[a-zA-Z0-9_]+$/),
  name: z.string().trim().min(2).max(100),
  description: z.string().trim().max(1000).optional(),
});

const updateChannelSchema = z.object({
  name: z.string().trim().min(2).max(100).optional(),
  description: z.string().trim().max(1000).nullable().optional(),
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
      include: { _count: { select: { videos: true } } },
    });
    return { data: rows };
  }

  @Get('channels/:id')
  async getChannel(@Param('id') id: string) {
    if (!UUID_REGEX.test(id)) throw new BadRequestException({ code: ErrorCode.VALIDATION_ERROR, message: 'Invalid channel ID' });
    const channel = await this.prisma.client.channel.findUnique({
      where: { id },
      include: {
        videos: { where: { status: 'published' }, orderBy: { createdAt: 'desc' }, take: 40 },
      },
    });
    if (!channel || channel.status !== 'active') {
      throw new NotFoundException({ code: ErrorCode.NOT_FOUND, message: 'Channel not found' });
    }
    return {
      data: {
        ...channel,
        videos: channel.videos.map((v) => ({
          ...v,
          mediaUrl: v.mediaAssetId ? `/api/v1/media/${v.mediaAssetId}` : null,
        })),
      },
    };
  }

  @Patch('channels/:id')
  async updateChannel(
    @CurrentUser() user: NonNullable<RequestWithContext['user']>,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(updateChannelSchema)) body: z.infer<typeof updateChannelSchema>,
  ) {
    if (!UUID_REGEX.test(id)) throw new BadRequestException({ code: ErrorCode.VALIDATION_ERROR, message: 'Invalid channel ID' });
    const channel = await this.prisma.client.channel.findUnique({ where: { id } });
    if (!channel) throw new NotFoundException({ code: ErrorCode.NOT_FOUND, message: 'Channel not found' });
    if (channel.ownerUserId !== user.userId) {
      throw new ForbiddenException({ code: ErrorCode.FORBIDDEN, message: 'Not channel owner' });
    }
    const updated = await this.prisma.client.channel.update({
      where: { id },
      data: {
        ...(body.name !== undefined ? { name: body.name } : {}),
        ...(body.description !== undefined ? { description: body.description } : {}),
      },
    });
    return { data: updated };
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
    if (body.mediaAssetId) {
      const asset = await this.prisma.client.mediaAsset.findFirst({
        where: { id: body.mediaAssetId, ownerUserId: user.userId, status: 'ready' },
      });
      if (!asset) {
        throw new ForbiddenException({ code: ErrorCode.FORBIDDEN, message: 'Invalid or unauthorized media asset' });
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
    return {
      data: {
        ...video,
        mediaUrl: video.mediaAssetId ? `/api/v1/media/${video.mediaAssetId}` : null,
      },
    };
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
      include: { channel: { select: { id: true, handle: true, name: true } } },
    });
    return {
      data: rows.map((v) => ({
        ...v,
        mediaUrl: v.mediaAssetId ? `/api/v1/media/${v.mediaAssetId}` : null,
      })),
    };
  }

  @Get('videos/history/me')
  async myHistory(@CurrentUser() user: NonNullable<RequestWithContext['user']>) {
    const rows = await this.prisma.client.videoWatchHistory.findMany({
      where: { userId: user.userId },
      orderBy: { updatedAt: 'desc' },
      take: 40,
      include: { video: true },
    });
    return {
      data: rows.map((r) => ({
        ...r,
        video: {
          ...r.video,
          mediaUrl: r.video.mediaAssetId ? `/api/v1/media/${r.video.mediaAssetId}` : null,
        },
      })),
    };
  }

  @Delete('videos/history/me')
  @HttpCode(HttpStatus.OK)
  async clearHistory(@CurrentUser() user: NonNullable<RequestWithContext['user']>) {
    const res = await this.prisma.client.videoWatchHistory.deleteMany({ where: { userId: user.userId } });
    return { data: { cleared: res.count } };
  }

  @Get('videos/:id')
  async getVideo(@CurrentUser() user: NonNullable<RequestWithContext['user']>, @Param('id') id: string) {
    if (!UUID_REGEX.test(id)) throw new BadRequestException({ code: ErrorCode.VALIDATION_ERROR, message: 'Invalid video ID' });
    const [video, liked] = await Promise.all([
      this.prisma.client.video.findUnique({
        where: { id },
        include: { channel: { select: { id: true, handle: true, name: true } } },
      }),
      this.prisma.client.videoLike.findUnique({ where: { videoId_userId: { videoId: id, userId: user.userId } } }),
    ]);
    if (!video || video.status !== 'published') {
      throw new NotFoundException({ code: ErrorCode.NOT_FOUND, message: 'Video not found' });
    }
    return {
      data: {
        ...video,
        likedByMe: Boolean(liked),
        mediaUrl: video.mediaAssetId ? `/api/v1/media/${video.mediaAssetId}` : null,
      },
    };
  }

  @Post('videos/:id/like')
  @HttpCode(HttpStatus.OK)
  async likeVideo(@CurrentUser() user: NonNullable<RequestWithContext['user']>, @Param('id') id: string) {
    if (!UUID_REGEX.test(id)) throw new BadRequestException({ code: ErrorCode.VALIDATION_ERROR, message: 'Invalid video ID' });
    const video = await this.prisma.client.video.findUnique({ where: { id }, select: { id: true, status: true } });
    if (!video || video.status !== 'published') {
      throw new NotFoundException({ code: ErrorCode.NOT_FOUND, message: 'Video not found' });
    }
    await this.prisma.client.$transaction(async (tx) => {
      const existing = await tx.videoLike.findUnique({ where: { videoId_userId: { videoId: id, userId: user.userId } } });
      if (existing) return;
      await tx.videoLike.create({ data: { videoId: id, userId: user.userId } });
      await tx.video.update({ where: { id }, data: { likesCount: { increment: 1 } } });
    });
    return { data: { liked: true, videoId: id } };
  }

  @Delete('videos/:id/like')
  async unlikeVideo(@CurrentUser() user: NonNullable<RequestWithContext['user']>, @Param('id') id: string) {
    if (!UUID_REGEX.test(id)) throw new BadRequestException({ code: ErrorCode.VALIDATION_ERROR, message: 'Invalid video ID' });
    await this.prisma.client.$transaction(async (tx) => {
      const del = await tx.videoLike.deleteMany({ where: { videoId: id, userId: user.userId } });
      if (del.count === 1) {
        await tx.$executeRaw`UPDATE videos SET likes_count = GREATEST(0, likes_count - 1) WHERE id = ${id}::uuid`;
      }
    });
    return { data: { liked: false, videoId: id } };
  }

  @Delete('videos/:id')
  async deleteVideo(@CurrentUser() user: NonNullable<RequestWithContext['user']>, @Param('id') id: string) {
    if (!UUID_REGEX.test(id)) throw new BadRequestException({ code: ErrorCode.VALIDATION_ERROR, message: 'Invalid video ID' });
    const video = await this.prisma.client.video.findUnique({
      where: { id },
      select: { id: true, authorId: true, status: true, mediaAssetId: true },
    });
    if (!video || video.status === 'removed') {
      throw new NotFoundException({ code: ErrorCode.NOT_FOUND, message: 'Video not found' });
    }
    if (video.authorId !== user.userId) {
      throw new ForbiddenException({ code: ErrorCode.FORBIDDEN, message: 'You can only delete your own videos or reels' });
    }
    await this.prisma.client.$transaction(async (tx) => {
      await tx.video.update({ where: { id }, data: { status: 'removed' } });
      if (video.mediaAssetId) {
        await tx.outboxEvent.create({
          data: {
            eventType: 'video.media_cleanup',
            aggregateType: 'video',
            aggregateId: id,
            payload: { mediaAssetId: video.mediaAssetId },
          },
        });
      }
    });
    return { data: { deleted: true, id } };
  }

  @Get('reels')
  async listReels(@CurrentUser() user: NonNullable<RequestWithContext['user']>) {
    const [reels, adFree, admobSetting] = await Promise.all([
      this.prisma.client.video.findMany({
        where: { kind: 'reel', status: 'published', processingStatus: 'ready', mediaAssetId: { not: null } },
        orderBy: { createdAt: 'desc' },
        take: 40,
        include: { channel: { select: { id: true, handle: true, name: true } } },
      }),
      this.prisma.client.adFreeReelsEntitlement.findFirst({
        where: { userId: user.userId, expiresAt: { gt: new Date() } },
        orderBy: { expiresAt: 'desc' },
      }),
      this.prisma.client.systemSetting.findUnique({ where: { key: 'admob.config' } }),
    ]);
    const cfg = (admobSetting?.value ?? {}) as {
      globalKillSwitch?: boolean;
      reelsAdsEnabled?: boolean;
      reelsInterstitialSeconds?: number;
    };
    const authorIds = Array.from(new Set(reels.map((r) => r.authorId)));
    const reelIds = reels.map((r) => r.id);
    const [profiles, myLikes] = await Promise.all([
      authorIds.length
        ? this.prisma.client.userProfile.findMany({
            where: { userId: { in: authorIds } },
            select: { userId: true, handle: true, displayName: true, avatarAssetId: true },
          })
        : Promise.resolve([]),
      reelIds.length
        ? this.prisma.client.videoLike.findMany({
            where: { userId: user.userId, videoId: { in: reelIds } },
            select: { videoId: true },
          })
        : Promise.resolve([]),
    ]);
    const profileMap = new Map(profiles.map((p) => [p.userId, p]));
    const likedSet = new Set(myLikes.map((l) => l.videoId));
    return {
      data: reels.map((r) => {
        const author = profileMap.get(r.authorId);
        return {
          ...r,
          likedByMe: likedSet.has(r.id),
          authorHandle: author?.handle ?? r.channel?.handle ?? 'zoomle_user',
          authorDisplayName: author?.displayName ?? r.channel?.name ?? 'Zoomle Member',
          authorAvatarUrl: author?.avatarAssetId ? `/api/v1/media/${author.avatarAssetId}` : null,
          mediaUrl: r.mediaAssetId ? `/api/v1/media/${r.mediaAssetId}` : null,
        };
      }),
      adConfig: {
        adMobEnabled: Boolean(cfg.reelsAdsEnabled && !cfg.globalKillSwitch && process.env.ADMOB_LIVE_ENABLED === 'true'),
        testMode: true,
        interstitialIntervalSeconds: Number(cfg.reelsInterstitialSeconds ?? 210),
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
    if (!UUID_REGEX.test(id)) throw new BadRequestException({ code: ErrorCode.VALIDATION_ERROR, message: 'Invalid video ID' });
    const video = await this.prisma.client.video.findUnique({ where: { id } });
    if (!video) throw new NotFoundException({ code: ErrorCode.NOT_FOUND, message: 'Video not found' });
    const row = await this.prisma.client.videoWatchHistory.upsert({
      where: { userId_videoId: { userId: user.userId, videoId: id } },
      create: { userId: user.userId, videoId: id, progressSeconds: body.progressSeconds },
      update: { progressSeconds: body.progressSeconds },
    });
    return { data: row };
  }
}

@Module({ controllers: [VideoController] })
export class VideoModule {}

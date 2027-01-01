import {
  BadRequestException,
  Body,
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
  Post,
} from '@nestjs/common';
import { z } from 'zod';
import { ErrorCode } from '@zoomle/contracts';
import { CurrentUser, Realms } from '../../common/auth.guards.js';
import type { RequestWithContext } from '../../common/correlation.middleware.js';
import { ZodValidationPipe } from '../../common/zod-validation.pipe.js';
import { PrismaService } from '../../infra/infra.module.js';

const createStorySchema = z.object({
  mediaAssetId: z.string().uuid().optional(),
  caption: z.string().trim().max(500).optional(),
  visibility: z.enum(['public', 'followers']).default('public'),
});

@Controller('stories')
@Realms('customer')
export class StoriesController {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  @Post()
  async create(
    @CurrentUser() user: NonNullable<RequestWithContext['user']>,
    @Body(new ZodValidationPipe(createStorySchema)) body: z.infer<typeof createStorySchema>,
  ) {
    if (!body.mediaAssetId && !body.caption) {
      throw new BadRequestException({ code: ErrorCode.VALIDATION_ERROR, message: 'Caption or media required' });
    }
    if (body.mediaAssetId) {
      const asset = await this.prisma.client.mediaAsset.findFirst({
        where: { id: body.mediaAssetId, ownerUserId: user.userId, status: 'ready' },
      });
      if (!asset) {
        throw new ForbiddenException({ code: ErrorCode.FORBIDDEN, message: 'Invalid media asset' });
      }
    }
    const expiresAt = new Date(Date.now() + 24 * 60 * 60_000);
    const story = await this.prisma.client.story.create({
      data: {
        authorId: user.userId,
        mediaAssetId: body.mediaAssetId ?? null,
        caption: body.caption ?? null,
        visibility: body.visibility,
        expiresAt,
      },
    });
    return { data: story };
  }

  @Get()
  async listActive(@CurrentUser() user: NonNullable<RequestWithContext['user']>) {
    const [follows, blocks] = await Promise.all([
      this.prisma.client.follow.findMany({
        where: { followerId: user.userId, status: 'accepted' },
        select: { followingId: true },
      }),
      this.prisma.client.userBlock.findMany({
        where: { OR: [{ blockerUserId: user.userId }, { blockedUserId: user.userId }] },
        select: { blockerUserId: true, blockedUserId: true },
      }),
    ]);
    const blockedIds = Array.from(
      new Set(blocks.map((b) => (b.blockerUserId === user.userId ? b.blockedUserId : b.blockerUserId))),
    );
    const followIds = follows.map((f) => f.followingId).filter((id) => !blockedIds.includes(id));
    const stories = await this.prisma.client.story.findMany({
      where: {
        expiresAt: { gt: new Date() },
        ...(blockedIds.length ? { authorId: { notIn: blockedIds } } : {}),
        OR: [
          { authorId: user.userId },
          { visibility: 'public' },
          ...(followIds.length ? [{ authorId: { in: followIds }, visibility: 'followers' }] : []),
        ],
      },
      orderBy: { createdAt: 'desc' },
      take: 50,
    });
    const authorIds = Array.from(new Set(stories.map((s) => s.authorId)));
    const profiles = authorIds.length
      ? await this.prisma.client.userProfile.findMany({
          where: { userId: { in: authorIds } },
          select: { userId: true, handle: true, displayName: true, avatarAssetId: true },
        })
      : [];
    const profileMap = new Map(profiles.map((p) => [p.userId, p]));
    return {
      data: stories.map((s) => {
        const author = profileMap.get(s.authorId);
        return {
          ...s,
          authorHandle: author?.handle ?? null,
          authorDisplayName: author?.displayName ?? null,
          authorAvatarUrl: author?.avatarAssetId ? `/api/v1/media/${author.avatarAssetId}` : null,
          mediaUrl: s.mediaAssetId ? `/api/v1/media/${s.mediaAssetId}` : null,
        };
      }),
    };
  }

  @Post(':id/view')
  @HttpCode(HttpStatus.OK)
  async recordView(
    @CurrentUser() user: NonNullable<RequestWithContext['user']>,
    @Param('id') id: string,
  ) {
    const story = await this.prisma.client.story.findUnique({ where: { id } });
    if (!story || story.expiresAt <= new Date()) {
      throw new NotFoundException({ code: ErrorCode.NOT_FOUND, message: 'Story expired or not found' });
    }
    if (story.authorId !== user.userId) {
      const blocked = await this.prisma.client.userBlock.findFirst({
        where: {
          OR: [
            { blockerUserId: user.userId, blockedUserId: story.authorId },
            { blockerUserId: story.authorId, blockedUserId: user.userId },
          ],
        },
      });
      if (blocked) {
        throw new ForbiddenException({ code: ErrorCode.FORBIDDEN, message: 'Story access denied' });
      }
      if (story.visibility === 'followers') {
        const follows = await this.prisma.client.follow.findUnique({
          where: { followerId_followingId: { followerId: user.userId, followingId: story.authorId } },
        });
        if (!follows || follows.status !== 'accepted') {
          throw new ForbiddenException({ code: ErrorCode.FORBIDDEN, message: 'Follow required to view story' });
        }
      }
    }
    await this.prisma.client.$transaction(async (tx) => {
      const existing = await tx.storyView.findUnique({
        where: { storyId_viewerId: { storyId: id, viewerId: user.userId } },
      });
      if (existing) return;
      await tx.storyView.create({ data: { storyId: id, viewerId: user.userId } });
      await tx.story.update({ where: { id }, data: { viewsCount: { increment: 1 } } });
    });
    return { data: { viewed: true, storyId: id } };
  }

  @Get(':id/views')
  async listViews(
    @CurrentUser() user: NonNullable<RequestWithContext['user']>,
    @Param('id') id: string,
  ) {
    const story = await this.prisma.client.story.findUnique({ where: { id } });
    if (!story) throw new NotFoundException({ code: ErrorCode.NOT_FOUND, message: 'Story not found' });
    if (story.authorId !== user.userId) {
      throw new ForbiddenException({ code: ErrorCode.FORBIDDEN, message: 'Only story owner can view viewers' });
    }
    const views = await this.prisma.client.storyView.findMany({
      where: { storyId: id },
      orderBy: { viewedAt: 'desc' },
      take: 100,
    });
    const viewerIds = views.map((v) => v.viewerId);
    const profiles = viewerIds.length
      ? await this.prisma.client.userProfile.findMany({
          where: { userId: { in: viewerIds } },
          select: { userId: true, handle: true, displayName: true, avatarAssetId: true },
        })
      : [];
    const pMap = new Map(profiles.map((p) => [p.userId, p]));
    return {
      data: views.map((v) => {
        const p = pMap.get(v.viewerId);
        return {
          viewerId: v.viewerId,
          handle: p?.handle ?? 'member',
          displayName: p?.displayName ?? 'Zoomlefly Member',
          avatarUrl: p?.avatarAssetId ? `/api/v1/media/${p.avatarAssetId}` : null,
          viewedAt: v.viewedAt,
        };
      }),
    };
  }

  @Delete(':id')
  async remove(
    @CurrentUser() user: NonNullable<RequestWithContext['user']>,
    @Param('id') id: string,
  ) {
    const story = await this.prisma.client.story.findUnique({ where: { id } });
    if (!story) throw new NotFoundException({ code: ErrorCode.NOT_FOUND, message: 'Story not found' });
    if (story.authorId !== user.userId) {
      throw new ForbiddenException({ code: ErrorCode.FORBIDDEN, message: 'Cannot delete another user story' });
    }
    await this.prisma.client.$transaction(async (tx) => {
      await tx.story.delete({ where: { id } });
      if (story.mediaAssetId) {
        await tx.outboxEvent.create({
          data: {
            eventType: 'story.media_cleanup',
            aggregateType: 'story',
            aggregateId: id,
            payload: { mediaAssetId: story.mediaAssetId },
          },
        });
      }
    });
    return { data: { deleted: true, id } };
  }
}

@Module({ controllers: [StoriesController] })
export class StoriesModule {}

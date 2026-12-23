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
    const follows = await this.prisma.client.follow.findMany({
      where: { followerId: user.userId, status: 'accepted' },
      select: { followingId: true },
    });
    const followIds = follows.map((f) => f.followingId);
    const stories = await this.prisma.client.story.findMany({
      where: {
        expiresAt: { gt: new Date() },
        OR: [
          { authorId: user.userId },
          { visibility: 'public' },
          ...(followIds.length ? [{ authorId: { in: followIds }, visibility: 'followers' }] : []),
        ],
      },
      orderBy: { createdAt: 'desc' },
      take: 50,
    });
    return { data: stories };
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
    await this.prisma.client.story.delete({ where: { id } });
    return { data: { deleted: true, id } };
  }
}

@Module({ controllers: [StoriesController] })
export class StoriesModule {}

import {
  BadRequestException,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  HttpCode,
  HttpStatus,
  Inject,
  Injectable,
  Module,
  NotFoundException,
  Param,
  Post,
  Query,
} from '@nestjs/common';
import {
  ErrorCode,
  searchUsersQuerySchema,
  type SearchUsersQueryInput,
} from '@zoomle/contracts';
import { CurrentUser, Realms } from '../../common/auth.guards.js';
import type { RequestWithContext } from '../../common/correlation.middleware.js';
import { ZodValidationPipe } from '../../common/zod-validation.pipe.js';
import { PrismaService, RedisService } from '../../infra/infra.module.js';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

@Injectable()
export class SocialService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(RedisService) private readonly redis: RedisService,
  ) {}

  private async getBlockedIds(userId: string): Promise<Set<string>> {
    const rows = await this.prisma.client.userBlock.findMany({
      where: {
        OR: [{ blockerUserId: userId }, { blockedUserId: userId }],
      },
      select: { blockerUserId: true, blockedUserId: true },
    });
    const set = new Set<string>();
    for (const r of rows) {
      if (r.blockerUserId !== userId) set.add(r.blockerUserId);
      if (r.blockedUserId !== userId) set.add(r.blockedUserId);
    }
    return set;
  }

  async searchUsers(viewerId: string, query: SearchUsersQueryInput) {
    const blockedIds = Array.from(await this.getBlockedIds(viewerId));
    const q = query.q.trim();
    const rows = await this.prisma.client.userProfile.findMany({
      where: {
        userId: blockedIds.length ? { notIn: blockedIds } : undefined,
        user: { status: 'active' },
        OR: [
          { handle: { contains: q.toLowerCase(), mode: 'insensitive' } },
          { displayName: { contains: q, mode: 'insensitive' } },
        ],
      },
      take: query.limit,
      select: {
        userId: true,
        handle: true,
        displayName: true,
        bio: true,
        avatarAssetId: true,
        followersCount: true,
        user: { select: { privacySettings: { select: { isPrivate: true } } } },
      },
    });
    return rows.map((r) => ({
      userId: r.userId,
      handle: r.handle,
      displayName: r.displayName,
      avatarUrl: r.avatarAssetId ? `/api/v1/media/${r.avatarAssetId}` : null,
      isPrivate: r.user.privacySettings?.isPrivate ?? false,
      bio: r.user.privacySettings?.isPrivate ? null : r.bio,
      followersCount: r.followersCount,
    }));
  }

  async suggestedUsers(viewerId: string) {
    const blockedIds = await this.getBlockedIds(viewerId);
    const existingFollows = await this.prisma.client.follow.findMany({
      where: { followerId: viewerId },
      select: { followingId: true },
    });
    const exclude = new Set<string>([viewerId, ...blockedIds, ...existingFollows.map((f) => f.followingId)]);

    const rows = await this.prisma.client.userProfile.findMany({
      where: {
        userId: { notIn: Array.from(exclude) },
        user: { status: 'active' },
      },
      orderBy: { followersCount: 'desc' },
      take: 8,
      select: {
        userId: true,
        handle: true,
        displayName: true,
        avatarAssetId: true,
        followersCount: true,
        user: { select: { privacySettings: { select: { isPrivate: true } } } },
      },
    });
    return rows.map((r) => ({
      userId: r.userId,
      handle: r.handle,
      displayName: r.displayName,
      avatarUrl: r.avatarAssetId ? `/api/v1/media/${r.avatarAssetId}` : null,
      isPrivate: r.user.privacySettings?.isPrivate ?? false,
      followersCount: r.followersCount,
    }));
  }

  async followUser(followerId: string, followingId: string) {
    if (!UUID_REGEX.test(followingId)) {
      throw new BadRequestException({ code: ErrorCode.VALIDATION_ERROR, message: 'Invalid user ID' });
    }
    if (followerId === followingId) {
      throw new BadRequestException({ code: ErrorCode.VALIDATION_ERROR, message: 'Cannot follow yourself' });
    }

    const block = await this.prisma.client.userBlock.findFirst({
      where: {
        OR: [
          { blockerUserId: followerId, blockedUserId: followingId },
          { blockerUserId: followingId, blockedUserId: followerId },
        ],
      },
    });
    if (block) {
      throw new ForbiddenException({ code: ErrorCode.FORBIDDEN, message: 'Cannot follow this user' });
    }

    const target = await this.prisma.client.user.findUnique({
      where: { id: followingId },
      select: { id: true, status: true, privacySettings: { select: { isPrivate: true } } },
    });
    if (!target || target.status !== 'active') {
      throw new NotFoundException({ code: ErrorCode.NOT_FOUND, message: 'User not found' });
    }

    const targetStatus = target.privacySettings?.isPrivate ? 'pending' : 'accepted';

    const result = await this.prisma.client.$transaction(async (tx) => {
      const existing = await tx.follow.findUnique({
        where: { followerId_followingId: { followerId, followingId } },
      });
      if (existing) {
        return { status: existing.status, changed: false };
      }

      await tx.follow.create({
        data: { followerId, followingId, status: targetStatus },
      });

      if (targetStatus === 'accepted') {
        await tx.userProfile.update({
          where: { userId: followerId },
          data: { followingCount: { increment: 1 } },
        });
        await tx.userProfile.update({
          where: { userId: followingId },
          data: { followersCount: { increment: 1 } },
        });
      }

      await tx.notification.create({
        data: {
          recipientId: followingId,
          actorId: followerId,
          type: targetStatus === 'accepted' ? 'follow' : 'follow_request',
          entityType: 'user',
          entityId: followerId,
        },
      });

      return { status: targetStatus, changed: true };
    });

    await this.invalidateFeedCache(followerId);
    return { followingId, status: result.status };
  }

  async unfollowUser(followerId: string, followingId: string) {
    if (!UUID_REGEX.test(followingId)) {
      throw new BadRequestException({ code: ErrorCode.VALIDATION_ERROR, message: 'Invalid user ID' });
    }

    await this.prisma.client.$transaction(async (tx) => {
      const existing = await tx.follow.findUnique({
        where: { followerId_followingId: { followerId, followingId } },
      });
      if (!existing) return;

      await tx.follow.delete({
        where: { followerId_followingId: { followerId, followingId } },
      });

      if (existing.status === 'accepted') {
        await tx.$executeRaw`UPDATE user_profiles SET following_count = GREATEST(0, following_count - 1) WHERE user_id = ${followerId}::uuid`;
        await tx.$executeRaw`UPDATE user_profiles SET followers_count = GREATEST(0, followers_count - 1) WHERE user_id = ${followingId}::uuid`;
      }
    });

    await this.invalidateFeedCache(followerId);
    return { followingId, status: 'none' };
  }

  async listFollowRequests(userId: string) {
    const rows = await this.prisma.client.follow.findMany({
      where: { followingId: userId, status: 'pending' },
      orderBy: { createdAt: 'desc' },
      select: {
        followerId: true,
        createdAt: true,
        follower: { select: { profile: { select: { handle: true, displayName: true } } } },
      },
    });
    return rows.map((r) => ({
      userId: r.followerId,
      handle: r.follower.profile?.handle ?? null,
      displayName: r.follower.profile?.displayName ?? null,
      createdAt: r.createdAt,
    }));
  }

  async acceptFollowRequest(targetUserId: string, requesterId: string) {
    if (!UUID_REGEX.test(requesterId)) {
      throw new BadRequestException({ code: ErrorCode.VALIDATION_ERROR, message: 'Invalid user ID' });
    }

    const accepted = await this.prisma.client.$transaction(async (tx) => {
      const updated = await tx.follow.updateMany({
        where: { followerId: requesterId, followingId: targetUserId, status: 'pending' },
        data: { status: 'accepted' },
      });
      if (updated.count !== 1) return false;

      await tx.userProfile.update({
        where: { userId: requesterId },
        data: { followingCount: { increment: 1 } },
      });
      await tx.userProfile.update({
        where: { userId: targetUserId },
        data: { followersCount: { increment: 1 } },
      });
      await tx.notification.create({
        data: {
          recipientId: requesterId,
          actorId: targetUserId,
          type: 'follow_accepted',
          entityType: 'user',
          entityId: targetUserId,
        },
      });
      return true;
    });

    if (!accepted) {
      throw new NotFoundException({ code: ErrorCode.NOT_FOUND, message: 'Follow request not found' });
    }
    await this.invalidateFeedCache(requesterId);
    return { followerId: requesterId, status: 'accepted' };
  }

  async rejectFollowRequest(targetUserId: string, requesterId: string) {
    if (!UUID_REGEX.test(requesterId)) {
      throw new BadRequestException({ code: ErrorCode.VALIDATION_ERROR, message: 'Invalid user ID' });
    }
    await this.prisma.client.follow.deleteMany({
      where: { followerId: requesterId, followingId: targetUserId, status: 'pending' },
    });
    return { followerId: requesterId, status: 'rejected' };
  }

  async listFollowers(viewerId: string, userId: string) {
    await this.assertCanViewSocialList(viewerId, userId);
    const rows = await this.prisma.client.follow.findMany({
      where: { followingId: userId, status: 'accepted' },
      orderBy: { createdAt: 'desc' },
      take: 100,
      select: {
        followerId: true,
        follower: { select: { profile: { select: { handle: true, displayName: true } } } },
      },
    });
    return rows.map((r) => ({
      userId: r.followerId,
      handle: r.follower.profile?.handle ?? null,
      displayName: r.follower.profile?.displayName ?? null,
    }));
  }

  async listFollowing(viewerId: string, userId: string) {
    await this.assertCanViewSocialList(viewerId, userId);
    const rows = await this.prisma.client.follow.findMany({
      where: { followerId: userId, status: 'accepted' },
      orderBy: { createdAt: 'desc' },
      take: 100,
      select: {
        followingId: true,
        following: { select: { profile: { select: { handle: true, displayName: true } } } },
      },
    });
    return rows.map((r) => ({
      userId: r.followingId,
      handle: r.following.profile?.handle ?? null,
      displayName: r.following.profile?.displayName ?? null,
    }));
  }

  private async assertCanViewSocialList(viewerId: string, targetUserId: string) {
    if (!UUID_REGEX.test(targetUserId)) {
      throw new BadRequestException({ code: ErrorCode.VALIDATION_ERROR, message: 'Invalid user ID' });
    }
    if (viewerId === targetUserId) return;

    const block = await this.prisma.client.userBlock.findFirst({
      where: {
        OR: [
          { blockerUserId: viewerId, blockedUserId: targetUserId },
          { blockerUserId: targetUserId, blockedUserId: viewerId },
        ],
      },
    });
    if (block) {
      throw new ForbiddenException({ code: ErrorCode.FORBIDDEN, message: 'Access denied' });
    }

    const privacy = await this.prisma.client.userPrivacySetting.findUnique({
      where: { userId: targetUserId },
      select: { isPrivate: true },
    });
    if (privacy?.isPrivate) {
      const follow = await this.prisma.client.follow.findUnique({
        where: { followerId_followingId: { followerId: viewerId, followingId: targetUserId } },
        select: { status: true },
      });
      if (follow?.status !== 'accepted') {
        throw new ForbiddenException({ code: ErrorCode.FORBIDDEN, message: 'Account is private' });
      }
    }
  }

  private async invalidateFeedCache(userId: string) {
    try {
      if (this.redis.client.status === 'wait') await this.redis.client.connect();
      await this.redis.client.del(`zf:feed:${userId}:home`, `zf:feed:${userId}:following`);
    } catch {
      // Cache invalidation failure is non-fatal
    }
  }
}

@Controller('social')
@Realms('customer')
export class SocialController {
  constructor(@Inject(SocialService) private readonly social: SocialService) {}

  @Get('search')
  async search(
    @CurrentUser() user: NonNullable<RequestWithContext['user']>,
    @Query(new ZodValidationPipe(searchUsersQuerySchema)) query: SearchUsersQueryInput,
  ) {
    return { data: await this.social.searchUsers(user.userId, query) };
  }

  @Get('suggested')
  async suggested(@CurrentUser() user: NonNullable<RequestWithContext['user']>) {
    return { data: await this.social.suggestedUsers(user.userId) };
  }

  @Get('follow-requests')
  async listRequests(@CurrentUser() user: NonNullable<RequestWithContext['user']>) {
    return { data: await this.social.listFollowRequests(user.userId) };
  }

  @Post('follow/:userId')
  @HttpCode(HttpStatus.OK)
  async follow(
    @CurrentUser() user: NonNullable<RequestWithContext['user']>,
    @Param('userId') targetUserId: string,
  ) {
    return { data: await this.social.followUser(user.userId, targetUserId) };
  }

  @Delete('follow/:userId')
  async unfollow(
    @CurrentUser() user: NonNullable<RequestWithContext['user']>,
    @Param('userId') targetUserId: string,
  ) {
    return { data: await this.social.unfollowUser(user.userId, targetUserId) };
  }

  @Post('follow-requests/:userId/accept')
  @HttpCode(HttpStatus.OK)
  async accept(
    @CurrentUser() user: NonNullable<RequestWithContext['user']>,
    @Param('userId') requesterId: string,
  ) {
    return { data: await this.social.acceptFollowRequest(user.userId, requesterId) };
  }

  @Post('follow-requests/:userId/reject')
  @HttpCode(HttpStatus.OK)
  async reject(
    @CurrentUser() user: NonNullable<RequestWithContext['user']>,
    @Param('userId') requesterId: string,
  ) {
    return { data: await this.social.rejectFollowRequest(user.userId, requesterId) };
  }

  @Get(':userId/followers')
  async followers(
    @CurrentUser() user: NonNullable<RequestWithContext['user']>,
    @Param('userId') targetUserId: string,
  ) {
    return { data: await this.social.listFollowers(user.userId, targetUserId) };
  }

  @Get(':userId/following')
  async following(
    @CurrentUser() user: NonNullable<RequestWithContext['user']>,
    @Param('userId') targetUserId: string,
  ) {
    return { data: await this.social.listFollowing(user.userId, targetUserId) };
  }
}

@Controller('search')
@Realms('customer')
export class UnifiedSearchController {
  constructor(
    @Inject(SocialService) private readonly social: SocialService,
    @Inject(PrismaService) private readonly prisma: PrismaService,
  ) {}

  @Get()
  async search(
    @CurrentUser() user: NonNullable<RequestWithContext['user']>,
    @Query('q') qRaw = '',
  ) {
    const q = qRaw.trim();
    if (q.length < 1) {
      return { data: { users: [], posts: [], communities: [], videos: [], courses: [], events: [] } };
    }
    const [users, posts, communities, videos, courses, events] = await Promise.all([
      this.social.searchUsers(user.userId, { q, limit: 10 }),
      this.prisma.client.post.findMany({
        where: { deletedAt: null, status: 'published', visibility: 'public', body: { contains: q, mode: 'insensitive' } },
        take: 10,
        orderBy: { createdAt: 'desc' },
        select: { id: true, body: true, createdAt: true, authorId: true },
      }),
      this.prisma.client.community.findMany({
        where: { status: 'active', visibility: 'public', name: { contains: q, mode: 'insensitive' } },
        take: 8,
        select: { id: true, slug: true, name: true, membersCount: true },
      }),
      this.prisma.client.video.findMany({
        where: { status: 'published', title: { contains: q, mode: 'insensitive' } },
        take: 8,
        select: { id: true, kind: true, title: true, viewsCount: true, mediaAssetId: true },
      }),
      this.prisma.client.course.findMany({
        where: { status: 'published', title: { contains: q, mode: 'insensitive' } },
        take: 8,
        select: { id: true, title: true, category: true, isPremium: true },
      }),
      this.prisma.client.event.findMany({
        where: { status: 'published', title: { contains: q, mode: 'insensitive' } },
        take: 8,
        select: { id: true, title: true, venue: true, startsAt: true },
      }),
    ]);
    return {
      data: {
        users,
        posts,
        communities,
        videos: videos.map((v) => ({ ...v, mediaUrl: v.mediaAssetId ? `/api/v1/media/${v.mediaAssetId}` : null })),
        courses,
        events,
      },
    };
  }
}

@Module({
  controllers: [SocialController, UnifiedSearchController],
  providers: [SocialService],
  exports: [SocialService],
})
export class SocialModule {}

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
  Injectable,
  Module,
  NotFoundException,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import {
  createCommentSchema,
  createPostSchema,
  ErrorCode,
  feedQuerySchema,
  updateCommentSchema,
  updatePostSchema,
  type CreateCommentInput,
  type CreatePostInput,
  type FeedQueryInput,
  type UpdateCommentInput,
  type UpdatePostInput,
} from '@zoomle/contracts';
import { CurrentUser, Realms } from '../../common/auth.guards.js';
import type { RequestWithContext } from '../../common/correlation.middleware.js';
import { ZodValidationPipe } from '../../common/zod-validation.pipe.js';
import { PrismaService, RedisService } from '../../infra/infra.module.js';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function extractHashtags(body: string): string[] {
  const matches = body.match(/#[a-zA-Z0-9_]{1,40}/g) ?? [];
  return Array.from(new Set(matches.map((m) => m.slice(1).toLowerCase()))).slice(0, 15);
}

@Injectable()
export class PostsService {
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

  private async getAcceptedFollowingIds(userId: string): Promise<string[]> {
    const rows = await this.prisma.client.follow.findMany({
      where: { followerId: userId, status: 'accepted' },
      select: { followingId: true },
    });
    return rows.map((r) => r.followingId);
  }

  async createPost(authorId: string, input: CreatePostInput) {
    // Verify all attached media assets belong to author and are ready
    if (input.mediaAssetIds.length > 0) {
      const owned = await this.prisma.client.mediaAsset.findMany({
        where: { id: { in: input.mediaAssetIds }, ownerUserId: authorId, status: 'ready' },
        select: { id: true },
      });
      if (owned.length !== input.mediaAssetIds.length) {
        throw new ForbiddenException({
          code: ErrorCode.FORBIDDEN,
          message: 'One or more media assets are invalid or not owned by you',
        });
      }
    }

    const hashtags = extractHashtags(input.body);

    const created = await this.prisma.client.$transaction(async (tx) => {
      const root = await tx.post.create({
        data: {
          authorId,
          contentType: input.contentType,
          body: input.body,
          hashtags,
          visibility: input.visibility,
          threadRootId: input.threadRootId ?? null,
          threadParentId: input.threadParentId ?? null,
          threadOrder: 0,
          media: input.mediaAssetIds.length
            ? {
                create: input.mediaAssetIds.map((mediaAssetId, idx) => ({
                  mediaAssetId,
                  sortOrder: idx,
                })),
              }
            : undefined,
        },
        include: {
          author: { select: { id: true, profile: { select: { handle: true, displayName: true } } } },
          media: {
            orderBy: { sortOrder: 'asc' },
            select: { asset: { select: { id: true, mediaKind: true, mimeType: true } } },
          },
        },
      });

      // Create connected thread posts when threadItems are provided
      if (input.contentType === 'thread' && input.threadItems?.length) {
        await tx.post.update({
          where: { id: root.id },
          data: { threadRootId: root.id, threadOrder: 0 },
        });
        let parentId = root.id;
        for (let i = 0; i < input.threadItems.length; i++) {
          const text = input.threadItems[i] as string;
          const child = await tx.post.create({
            data: {
              authorId,
              contentType: 'thread',
              body: text,
              hashtags: extractHashtags(text),
              visibility: input.visibility,
              threadRootId: root.id,
              threadParentId: parentId,
              threadOrder: i + 1,
            },
          });
          parentId = child.id;
        }
      }

      await tx.userProfile.update({
        where: { userId: authorId },
        data: { postsCount: { increment: 1 } },
      });

      return root;
    });

    await this.invalidateUserFeedCache(authorId);
    return this.mapPost(created, false);
  }

  async getFeed(viewerId: string, query: FeedQueryInput) {
    const blockedIds = Array.from(await this.getBlockedIds(viewerId));
    const followingIds = await this.getAcceptedFollowingIds(viewerId);
    const cacheKey = !query.cursor ? `zf:feed:${viewerId}:${query.mode}` : null;

    if (cacheKey) {
      try {
        if (this.redis.client.status === 'wait') await this.redis.client.connect();
        const cached = await this.redis.client.get(cacheKey);
        if (cached) return JSON.parse(cached);
      } catch {
        // Proceed to Postgres
      }
    }

    const mutedRows = await this.prisma.client.userMute.findMany({
      where: { muterUserId: viewerId },
      select: { mutedUserId: true },
    });
    const excludedAuthors = Array.from(new Set([...blockedIds, ...mutedRows.map((m) => m.mutedUserId)]));

    const allowedAuthors = query.mode === 'following' ? [viewerId, ...followingIds] : undefined;

    const rows = await this.prisma.client.post.findMany({
      where: {
        status: 'published',
        deletedAt: null,
        authorId: {
          ...(excludedAuthors.length ? { notIn: excludedAuthors } : {}),
          ...(allowedAuthors ? { in: allowedAuthors } : {}),
        },
        author: { status: 'active' },
        OR: [
          { authorId: viewerId },
          {
            visibility: 'public',
            author: { privacySettings: { isPrivate: false } },
          },
          ...(followingIds.length
            ? [
                {
                  authorId: { in: followingIds },
                  visibility: { in: ['public', 'followers'] },
                },
              ]
            : []),
        ],
      },
      take: query.limit + 1,
      ...(query.cursor ? { cursor: { id: query.cursor }, skip: 1 } : {}),
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      include: {
        author: { select: { id: true, profile: { select: { handle: true, displayName: true, avatarAssetId: true } } } },
        media: {
          orderBy: { sortOrder: 'asc' },
          select: { asset: { select: { id: true, mediaKind: true, mimeType: true } } },
        },
        repostOf: {
          select: {
            id: true,
            body: true,
            status: true,
            deletedAt: true,
            author: { select: { profile: { select: { handle: true, displayName: true } } } },
          },
        },
      },
    });

    const hasMore = rows.length > query.limit;
    const pageRows = hasMore ? rows.slice(0, query.limit) : rows;
    const postIds = pageRows.map((p) => p.id);

    // Avoid N+1 likes lookup
    const myLikes = postIds.length
      ? await this.prisma.client.postLike.findMany({
          where: { userId: viewerId, postId: { in: postIds } },
          select: { postId: true },
        })
      : [];
    const likedSet = new Set(myLikes.map((l) => l.postId));

    const payload = {
      data: pageRows.map((p) => this.mapPost(p, likedSet.has(p.id))),
      pagination: {
        nextCursor: hasMore ? (pageRows[pageRows.length - 1]?.id ?? null) : null,
        hasMore,
        limit: query.limit,
      },
      adSlots: {
        enabled: false,
        nativePositions: [5, 10],
      },
    };

    if (cacheKey) {
      try {
        await this.redis.client.set(cacheKey, JSON.stringify(payload), 'EX', 30);
      } catch {
        // Non-fatal cache write error
      }
    }

    return payload;
  }

  async getPostById(viewerId: string, postId: string) {
    if (!UUID_REGEX.test(postId)) {
      throw new BadRequestException({ code: ErrorCode.VALIDATION_ERROR, message: 'Invalid post ID' });
    }
    const post = await this.prisma.client.post.findUnique({
      where: { id: postId },
      include: {
        author: {
          select: {
            id: true,
            status: true,
            profile: { select: { handle: true, displayName: true, avatarAssetId: true } },
            privacySettings: { select: { isPrivate: true } },
          },
        },
        media: {
          orderBy: { sortOrder: 'asc' },
          select: { asset: { select: { id: true, mediaKind: true, mimeType: true } } },
        },
      },
    });

    if (!post || post.deletedAt || post.status !== 'published' || post.author.status !== 'active') {
      throw new NotFoundException({ code: ErrorCode.NOT_FOUND, message: 'Post not found' });
    }

    await this.assertCanAccessPost(viewerId, post);
    const liked = Boolean(
      await this.prisma.client.postLike.findUnique({
        where: { postId_userId: { postId, userId: viewerId } },
      }),
    );

    const threadItems = post.threadRootId
      ? await this.prisma.client.post.findMany({
          where: { threadRootId: post.threadRootId, status: 'published', deletedAt: null },
          orderBy: { threadOrder: 'asc' },
          include: {
            author: { select: { id: true, profile: { select: { handle: true, displayName: true } } } },
            media: {
              orderBy: { sortOrder: 'asc' },
              select: { asset: { select: { id: true, mediaKind: true, mimeType: true } } },
            },
          },
        })
      : [];

    return {
      ...this.mapPost(post, liked),
      threadItems: threadItems.map((ti) => this.mapPost(ti, false)),
    };
  }

  async updatePost(userId: string, postId: string, input: UpdatePostInput) {
    if (!UUID_REGEX.test(postId)) {
      throw new BadRequestException({ code: ErrorCode.VALIDATION_ERROR, message: 'Invalid post ID' });
    }
    const existing = await this.prisma.client.post.findUnique({ where: { id: postId } });
    if (!existing || existing.deletedAt) {
      throw new NotFoundException({ code: ErrorCode.NOT_FOUND, message: 'Post not found' });
    }
    if (existing.authorId !== userId) {
      throw new ForbiddenException({ code: ErrorCode.FORBIDDEN, message: 'You can only edit your own posts' });
    }

    const updated = await this.prisma.client.post.update({
      where: { id: postId },
      data: {
        ...(input.body !== undefined ? { body: input.body, hashtags: extractHashtags(input.body) } : {}),
        ...(input.visibility !== undefined ? { visibility: input.visibility } : {}),
      },
      include: {
        author: { select: { id: true, profile: { select: { handle: true, displayName: true } } } },
        media: {
          orderBy: { sortOrder: 'asc' },
          select: { asset: { select: { id: true, mediaKind: true, mimeType: true } } },
        },
      },
    });
    await this.invalidateUserFeedCache(userId);
    return this.mapPost(updated, false);
  }

  async deletePost(userId: string, postId: string) {
    if (!UUID_REGEX.test(postId)) {
      throw new BadRequestException({ code: ErrorCode.VALIDATION_ERROR, message: 'Invalid post ID' });
    }
    const existing = await this.prisma.client.post.findUnique({ where: { id: postId } });
    if (!existing || existing.deletedAt) {
      throw new NotFoundException({ code: ErrorCode.NOT_FOUND, message: 'Post not found' });
    }
    if (existing.authorId !== userId) {
      throw new ForbiddenException({ code: ErrorCode.FORBIDDEN, message: 'You can only delete your own posts' });
    }

    const attachedMedia = await this.prisma.client.postMedia.findMany({
      where: { postId },
      select: { mediaAssetId: true },
    });

    await this.prisma.client.$transaction(async (tx) => {
      await tx.post.update({
        where: { id: postId },
        data: { deletedAt: new Date(), status: 'removed' },
      });
      await tx.$executeRaw`UPDATE user_profiles SET posts_count = GREATEST(0, posts_count - 1) WHERE user_id = ${userId}::uuid`;
      for (const m of attachedMedia) {
        await tx.outboxEvent.create({
          data: {
            eventType: 'post.media_cleanup',
            aggregateType: 'post',
            aggregateId: postId,
            payload: { mediaAssetId: m.mediaAssetId },
          },
        });
      }
    });
    await this.invalidateUserFeedCache(userId);
    return { deleted: true, id: postId };
  }

  async likePost(userId: string, postId: string) {
    const post = await this.loadAccessiblePost(userId, postId);
    await this.prisma.client.$transaction(async (tx) => {
      const existing = await tx.postLike.findUnique({ where: { postId_userId: { postId, userId } } });
      if (existing) return;
      await tx.postLike.create({ data: { postId, userId } });
      await tx.post.update({ where: { id: postId }, data: { likesCount: { increment: 1 } } });
      if (post.authorId !== userId) {
        await tx.notification.create({
          data: {
            recipientId: post.authorId,
            actorId: userId,
            type: 'like',
            entityType: 'post',
            entityId: postId,
          },
        });
      }
    });
    await this.invalidateUserFeedCache(userId);
    if (post.authorId !== userId) await this.invalidateUserFeedCache(post.authorId);
    return { liked: true, postId };
  }

  async unlikePost(userId: string, postId: string) {
    if (!UUID_REGEX.test(postId)) {
      throw new BadRequestException({ code: ErrorCode.VALIDATION_ERROR, message: 'Invalid post ID' });
    }
    await this.prisma.client.$transaction(async (tx) => {
      const del = await tx.postLike.deleteMany({ where: { postId, userId } });
      if (del.count === 1) {
        await tx.$executeRaw`UPDATE posts SET likes_count = GREATEST(0, likes_count - 1) WHERE id = ${postId}::uuid`;
      }
    });
    await this.invalidateUserFeedCache(userId);
    return { liked: false, postId };
  }

  async repost(userId: string, postId: string) {
    const original = await this.loadAccessiblePost(userId, postId);
    const created = await this.prisma.client.$transaction(async (tx) => {
      const existing = await tx.post.findFirst({
        where: { authorId: userId, repostOfPostId: postId, deletedAt: null },
      });
      if (existing) return existing;
      const rep = await tx.post.create({
        data: {
          authorId: userId,
          contentType: 'text',
          body: original.body,
          visibility: 'public',
          repostOfPostId: postId,
        },
      });
      await tx.post.update({ where: { id: postId }, data: { repostsCount: { increment: 1 } } });
      if (original.authorId !== userId) {
        await tx.notification.create({
          data: {
            recipientId: original.authorId,
            actorId: userId,
            type: 'repost',
            entityType: 'post',
            entityId: postId,
          },
        });
      }
      return rep;
    });
    await this.invalidateUserFeedCache(userId);
    return { reposted: true, postId, repostPostId: created.id };
  }

  async undoRepost(userId: string, postId: string) {
    await this.prisma.client.$transaction(async (tx) => {
      const existing = await tx.post.findFirst({
        where: { authorId: userId, repostOfPostId: postId, deletedAt: null },
      });
      if (!existing) return;
      await tx.post.update({
        where: { id: existing.id },
        data: { deletedAt: new Date(), status: 'removed' },
      });
      await tx.$executeRaw`UPDATE posts SET reposts_count = GREATEST(0, reposts_count - 1) WHERE id = ${postId}::uuid`;
    });
    await this.invalidateUserFeedCache(userId);
    return { reposted: false, postId };
  }

  async recordShare(userId: string, postId: string) {
    await this.loadAccessiblePost(userId, postId);
    await this.prisma.client.post.update({
      where: { id: postId },
      data: { sharesCount: { increment: 1 } },
    });
    await this.invalidateUserFeedCache(userId);
    return { shared: true, postId };
  }

  async listComments(viewerId: string, postId: string) {
    await this.loadAccessiblePost(viewerId, postId);
    const blockedIds = Array.from(await this.getBlockedIds(viewerId));
    const rows = await this.prisma.client.postComment.findMany({
      where: {
        postId,
        status: 'published',
        deletedAt: null,
        authorId: blockedIds.length ? { notIn: blockedIds } : undefined,
      },
      orderBy: [{ createdAt: 'asc' }],
      include: {
        author: { select: { id: true, profile: { select: { handle: true, displayName: true, avatarAssetId: true } } } },
      },
    });
    return rows.map((c) => ({
      id: c.id,
      postId: c.postId,
      parentCommentId: c.parentCommentId,
      body: c.body,
      authorId: c.authorId,
      authorHandle: c.author.profile?.handle ?? 'user',
      authorDisplayName: c.author.profile?.displayName ?? 'User',
      authorAvatarUrl: c.author.profile?.avatarAssetId ? `/api/v1/media/${c.author.profile.avatarAssetId}` : null,
      createdAt: c.createdAt,
    }));
  }

  async createComment(userId: string, postId: string, input: CreateCommentInput) {
    const post = await this.loadAccessiblePost(userId, postId);
    let replyRecipientId: string | null = null;
    if (input.parentCommentId) {
      const parent = await this.prisma.client.postComment.findUnique({ where: { id: input.parentCommentId } });
      if (!parent || parent.postId !== postId || parent.deletedAt) {
        throw new BadRequestException({ code: ErrorCode.VALIDATION_ERROR, message: 'Invalid parent comment' });
      }
      replyRecipientId = parent.authorId;
    }

    const comment = await this.prisma.client.$transaction(async (tx) => {
      const created = await tx.postComment.create({
        data: {
          postId,
          authorId: userId,
          parentCommentId: input.parentCommentId ?? null,
          body: input.body,
        },
        include: {
          author: { select: { id: true, profile: { select: { handle: true, displayName: true, avatarAssetId: true } } } },
        },
      });
      await tx.post.update({ where: { id: postId }, data: { commentsCount: { increment: 1 } } });
      if (replyRecipientId && replyRecipientId !== userId) {
        await tx.notification.create({
          data: {
            recipientId: replyRecipientId,
            actorId: userId,
            type: 'reply',
            entityType: 'comment',
            entityId: created.id,
          },
        });
      } else if (post.authorId !== userId) {
        await tx.notification.create({
          data: {
            recipientId: post.authorId,
            actorId: userId,
            type: 'comment',
            entityType: 'post',
            entityId: postId,
          },
        });
      }
      return created;
    });

    await this.invalidateUserFeedCache(userId);
    return {
      id: comment.id,
      postId: comment.postId,
      parentCommentId: comment.parentCommentId,
      body: comment.body,
      authorId: comment.authorId,
      authorHandle: comment.author.profile?.handle ?? 'user',
      authorDisplayName: comment.author.profile?.displayName ?? 'User',
      authorAvatarUrl: comment.author.profile?.avatarAssetId ? `/api/v1/media/${comment.author.profile.avatarAssetId}` : null,
      createdAt: comment.createdAt,
    };
  }

  async updateComment(userId: string, commentId: string, input: UpdateCommentInput) {
    if (!UUID_REGEX.test(commentId)) {
      throw new BadRequestException({ code: ErrorCode.VALIDATION_ERROR, message: 'Invalid comment ID' });
    }
    const existing = await this.prisma.client.postComment.findUnique({ where: { id: commentId } });
    if (!existing || existing.deletedAt) {
      throw new NotFoundException({ code: ErrorCode.NOT_FOUND, message: 'Comment not found' });
    }
    if (existing.authorId !== userId) {
      throw new ForbiddenException({ code: ErrorCode.FORBIDDEN, message: 'Cannot edit another user comment' });
    }
    return this.prisma.client.postComment.update({
      where: { id: commentId },
      data: { body: input.body },
    });
  }

  async deleteComment(userId: string, commentId: string) {
    if (!UUID_REGEX.test(commentId)) {
      throw new BadRequestException({ code: ErrorCode.VALIDATION_ERROR, message: 'Invalid comment ID' });
    }
    const existing = await this.prisma.client.postComment.findUnique({ where: { id: commentId } });
    if (!existing || existing.deletedAt) {
      throw new NotFoundException({ code: ErrorCode.NOT_FOUND, message: 'Comment not found' });
    }
    if (existing.authorId !== userId) {
      throw new ForbiddenException({ code: ErrorCode.FORBIDDEN, message: 'Cannot delete another user comment' });
    }
    await this.prisma.client.$transaction(async (tx) => {
      await tx.postComment.update({
        where: { id: commentId },
        data: { deletedAt: new Date(), status: 'removed' },
      });
      await tx.$executeRaw`UPDATE posts SET comments_count = GREATEST(0, comments_count - 1) WHERE id = ${existing.postId}::uuid`;
    });
    await this.invalidateUserFeedCache(userId);
    return { deleted: true, id: commentId };
  }

  private async loadAccessiblePost(viewerId: string, postId: string) {
    if (!UUID_REGEX.test(postId)) {
      throw new BadRequestException({ code: ErrorCode.VALIDATION_ERROR, message: 'Invalid post ID' });
    }
    const post = await this.prisma.client.post.findUnique({
      where: { id: postId },
      include: {
        author: {
          select: {
            id: true,
            status: true,
            privacySettings: { select: { isPrivate: true } },
          },
        },
      },
    });
    if (!post || post.deletedAt || post.status !== 'published' || post.author.status !== 'active') {
      throw new NotFoundException({ code: ErrorCode.NOT_FOUND, message: 'Post not found' });
    }
    await this.assertCanAccessPost(viewerId, post);
    return post;
  }

  private async assertCanAccessPost(
    viewerId: string,
    post: { authorId: string; visibility: string; author: { privacySettings?: { isPrivate: boolean } | null } },
  ) {
    if (viewerId === post.authorId) return;

    const block = await this.prisma.client.userBlock.findFirst({
      where: {
        OR: [
          { blockerUserId: viewerId, blockedUserId: post.authorId },
          { blockerUserId: post.authorId, blockedUserId: viewerId },
        ],
      },
    });
    if (block) {
      throw new ForbiddenException({ code: ErrorCode.FORBIDDEN, message: 'Access denied' });
    }

    if (post.visibility === 'private') {
      throw new ForbiddenException({ code: ErrorCode.FORBIDDEN, message: 'Post is private' });
    }

    const authorPrivate = post.author.privacySettings?.isPrivate ?? false;
    if (post.visibility === 'followers' || authorPrivate) {
      const follow = await this.prisma.client.follow.findUnique({
        where: { followerId_followingId: { followerId: viewerId, followingId: post.authorId } },
        select: { status: true },
      });
      if (follow?.status !== 'accepted') {
        throw new ForbiddenException({ code: ErrorCode.FORBIDDEN, message: 'Follow required to view this post' });
      }
    }
  }

  private mapPost(
    p: {
      id: string;
      authorId: string;
      contentType: string;
      body: string;
      hashtags: string[];
      visibility: string;
      threadRootId: string | null;
      threadOrder: number;
      repostOfPostId: string | null;
      likesCount: number;
      commentsCount: number;
      repostsCount: number;
      sharesCount: number;
      createdAt: Date;
      author: { id: string; profile: { handle: string; displayName: string; avatarAssetId?: string | null } | null };
      media: Array<{ asset: { id: string; mediaKind: string; mimeType: string } }>;
      repostOf?: {
        id: string;
        body: string;
        status: string;
        deletedAt: Date | null;
        author: { profile: { handle: string; displayName: string } | null };
      } | null;
    },
    likedByMe: boolean,
  ) {
    return {
      id: p.id,
      authorId: p.authorId,
      authorHandle: p.author.profile?.handle ?? 'user',
      authorDisplayName: p.author.profile?.displayName ?? 'User',
      authorAvatarUrl: p.author.profile?.avatarAssetId ? `/api/v1/media/${p.author.profile.avatarAssetId}` : null,
      contentType: p.contentType,
      body: p.body,
      hashtags: p.hashtags,
      visibility: p.visibility,
      threadRootId: p.threadRootId,
      threadOrder: p.threadOrder,
      repostOf:
        p.repostOf && !p.repostOf.deletedAt && p.repostOf.status === 'published'
          ? {
              id: p.repostOf.id,
              body: p.repostOf.body,
              authorHandle: p.repostOf.author.profile?.handle ?? 'user',
              authorDisplayName: p.repostOf.author.profile?.displayName ?? 'User',
            }
          : null,
      media: p.media.map((m) => ({
        id: m.asset.id,
        mediaKind: m.asset.mediaKind,
        mimeType: m.asset.mimeType,
        url: `/api/v1/media/${m.asset.id}`,
      })),
      likesCount: p.likesCount,
      commentsCount: p.commentsCount,
      repostsCount: p.repostsCount,
      sharesCount: p.sharesCount,
      likedByMe,
      createdAt: p.createdAt,
    };
  }

  async getMyPosts(userId: string) {
    const rows = await this.prisma.client.post.findMany({
      where: { authorId: userId, status: 'published', deletedAt: null },
      orderBy: [{ createdAt: 'desc' }],
      take: 30,
      include: {
        media: {
          orderBy: { sortOrder: 'asc' },
          select: { asset: { select: { id: true, mediaKind: true, mimeType: true } } },
        },
      },
    });
    return rows.map((p) => ({
      id: p.id,
      body: p.body,
      likesCount: p.likesCount,
      commentsCount: p.commentsCount,
      media: p.media.map((m) => ({
        id: m.asset.id,
        mediaKind: m.asset.mediaKind,
        mimeType: m.asset.mimeType,
        url: `/api/v1/media/${m.asset.id}`,
      })),
      createdAt: p.createdAt,
    }));
  }

  private async invalidateUserFeedCache(userId: string) {
    try {
      if (this.redis.client.status === 'wait') await this.redis.client.connect();
      await this.redis.client.del(
        `zf:feed:${userId}:home`,
        `zf:feed:${userId}:following`,
        `zf:feed:${userId}:discover`,
      );
    } catch {
      // Non-fatal
    }
  }
}

@Controller()
@Realms('customer')
export class PostsController {
  constructor(@Inject(PostsService) private readonly posts: PostsService) {}

  @Get('feed')
  async feed(
    @CurrentUser() user: NonNullable<RequestWithContext['user']>,
    @Query(new ZodValidationPipe(feedQuerySchema)) query: FeedQueryInput,
  ) {
    return this.posts.getFeed(user.userId, query);
  }

  @Post('posts')
  async create(
    @CurrentUser() user: NonNullable<RequestWithContext['user']>,
    @Body(new ZodValidationPipe(createPostSchema)) body: CreatePostInput,
  ) {
    return { data: await this.posts.createPost(user.userId, body) };
  }

  @Get('posts/mine')
  async mine(@CurrentUser() user: NonNullable<RequestWithContext['user']>) {
    return { data: await this.posts.getMyPosts(user.userId) };
  }

  @Get('posts/:id')
  async getById(
    @CurrentUser() user: NonNullable<RequestWithContext['user']>,
    @Param('id') id: string,
  ) {
    return { data: await this.posts.getPostById(user.userId, id) };
  }

  @Patch('posts/:id')
  async update(
    @CurrentUser() user: NonNullable<RequestWithContext['user']>,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(updatePostSchema)) body: UpdatePostInput,
  ) {
    return { data: await this.posts.updatePost(user.userId, id, body) };
  }

  @Delete('posts/:id')
  async remove(
    @CurrentUser() user: NonNullable<RequestWithContext['user']>,
    @Param('id') id: string,
  ) {
    return { data: await this.posts.deletePost(user.userId, id) };
  }

  @Post('posts/:id/like')
  @HttpCode(HttpStatus.OK)
  async like(
    @CurrentUser() user: NonNullable<RequestWithContext['user']>,
    @Param('id') id: string,
  ) {
    return { data: await this.posts.likePost(user.userId, id) };
  }

  @Delete('posts/:id/like')
  async unlike(
    @CurrentUser() user: NonNullable<RequestWithContext['user']>,
    @Param('id') id: string,
  ) {
    return { data: await this.posts.unlikePost(user.userId, id) };
  }

  @Post('posts/:id/repost')
  @HttpCode(HttpStatus.OK)
  async repost(
    @CurrentUser() user: NonNullable<RequestWithContext['user']>,
    @Param('id') id: string,
  ) {
    return { data: await this.posts.repost(user.userId, id) };
  }

  @Delete('posts/:id/repost')
  async undoRepost(
    @CurrentUser() user: NonNullable<RequestWithContext['user']>,
    @Param('id') id: string,
  ) {
    return { data: await this.posts.undoRepost(user.userId, id) };
  }

  @Post('posts/:id/share')
  @HttpCode(HttpStatus.OK)
  async share(
    @CurrentUser() user: NonNullable<RequestWithContext['user']>,
    @Param('id') id: string,
  ) {
    return { data: await this.posts.recordShare(user.userId, id) };
  }

  @Get('posts/:id/comments')
  async listComments(
    @CurrentUser() user: NonNullable<RequestWithContext['user']>,
    @Param('id') id: string,
  ) {
    return { data: await this.posts.listComments(user.userId, id) };
  }

  @Post('posts/:id/comments')
  async addComment(
    @CurrentUser() user: NonNullable<RequestWithContext['user']>,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(createCommentSchema)) body: CreateCommentInput,
  ) {
    return { data: await this.posts.createComment(user.userId, id, body) };
  }

  @Patch('comments/:id')
  async editComment(
    @CurrentUser() user: NonNullable<RequestWithContext['user']>,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(updateCommentSchema)) body: UpdateCommentInput,
  ) {
    return { data: await this.posts.updateComment(user.userId, id, body) };
  }

  @Delete('comments/:id')
  async removeComment(
    @CurrentUser() user: NonNullable<RequestWithContext['user']>,
    @Param('id') id: string,
  ) {
    return { data: await this.posts.deleteComment(user.userId, id) };
  }
}

@Module({
  controllers: [PostsController],
  providers: [PostsService],
  exports: [PostsService],
})
export class PostsModule {}

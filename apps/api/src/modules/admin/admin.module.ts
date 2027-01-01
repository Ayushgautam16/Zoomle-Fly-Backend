import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Inject,
  Module,
  NotFoundException,
  Param,
  Patch,
  Put,
  Query,
  Req,
} from '@nestjs/common';
import { z } from 'zod';
import type { Prisma } from '@zoomle/database';
import {
  adminPostsQuerySchema,
  cursorQuerySchema,
  ErrorCode,
  moderateContentSchema,
  updateSystemSettingSchema,
  updateUserStatusSchema,
  type AdminPostsQueryInput,
  type CursorQueryInput,
  type ModerateContentInput,
  type UpdateSystemSettingInput,
  type UpdateUserStatusInput,
} from '@zoomle/contracts';
import { AdminRoles, CurrentUser, Realms, RequireMfa } from '../../common/auth.guards.js';
import type { RequestWithContext } from '../../common/correlation.middleware.js';
import { ZodValidationPipe } from '../../common/zod-validation.pipe.js';
import { PrismaService } from '../../infra/infra.module.js';
import { AuditModule, AuditService } from '../audit/audit.module.js';
import { AdminEcosystemController } from './admin-ecosystem.controller.js';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

@Controller('admin/system-settings')
@Realms('admin')
@RequireMfa()
@AdminRoles('super_admin')
export class AdminSettingsController {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {}

  @Get()
  async list() {
    const items = await this.prisma.client.systemSetting.findMany({
      orderBy: { key: 'asc' },
    });
    return { data: items };
  }

  @Put(':key')
  async upsert(
    @Param('key') key: string,
    @Body(new ZodValidationPipe(updateSystemSettingSchema)) body: UpdateSystemSettingInput,
    @CurrentUser() user: NonNullable<RequestWithContext['user']>,
    @Req() req: RequestWithContext,
  ) {
    const updated = await this.prisma.client.systemSetting.upsert({
      where: { key },
      create: {
        key,
        value: body.value as Prisma.InputJsonValue,
        description: body.description,
        updatedBy: user.userId,
      },
      update: {
        value: body.value as Prisma.InputJsonValue,
        ...(body.description !== undefined ? { description: body.description } : {}),
        updatedBy: user.userId,
      },
    });

    await this.audit.record({
      actorUserId: user.userId,
      action: 'admin.system_setting.updated',
      targetType: 'system_setting',
      targetId: key,
      metadata: { key },
      ipInet: req.ip,
    });

    return { data: updated };
  }
}

@Controller('admin/users')
@Realms('admin')
@RequireMfa()
@AdminRoles('super_admin', 'moderator', 'support_agent')
export class AdminUsersController {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {}

  @Get()
  async list(@Query(new ZodValidationPipe(cursorQuerySchema)) query: CursorQueryInput, @Query('q') q?: string) {
    const trimmed = q?.trim();
    const rows = await this.prisma.client.user.findMany({
      where: trimmed
        ? {
            OR: [
              { email: { contains: trimmed, mode: 'insensitive' } },
              { profile: { handle: { contains: trimmed, mode: 'insensitive' } } },
              { profile: { displayName: { contains: trimmed, mode: 'insensitive' } } },
            ],
          }
        : undefined,
      take: query.limit + 1,
      ...(query.cursor ? { cursor: { id: query.cursor }, skip: 1 } : {}),
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      select: {
        id: true,
        email: true,
        emailVerifiedAt: true,
        role: true,
        preferredLanguage: true,
        status: true,
        createdAt: true,
        profile: { select: { handle: true, displayName: true, bio: true, avatarAssetId: true } },
        adminUser: { select: { adminRole: true, mfaEnabled: true, isActive: true } },
        advertiserAccount: { select: { businessName: true, countryCode: true, approvalStatus: true } },
      },
    });

    const hasMore = rows.length > query.limit;
    const sliced = hasMore ? rows.slice(0, query.limit) : rows;
    const data = sliced.map((u) => ({
      ...u,
      profile: u.profile
        ? {
            ...u.profile,
            avatarUrl: u.profile.avatarAssetId ? `/api/v1/media/${u.profile.avatarAssetId}` : null,
          }
        : null,
    }));
    return {
      data,
      pagination: {
        nextCursor: hasMore ? (data[data.length - 1]?.id ?? null) : null,
        hasMore,
        limit: query.limit,
      },
    };
  }

  @Patch(':id')
  @AdminRoles('super_admin', 'moderator')
  async updateUser(
    @Param('id') id: string,
    @Body(
      new ZodValidationPipe(
        z.object({
          displayName: z.string().trim().min(1).max(80).optional(),
          bio: z.string().trim().max(500).nullable().optional(),
          preferredLanguage: z.enum(['en', 'hi', 'ne']).optional(),
          status: z.enum(['active', 'suspended']).optional(),
        }),
      ),
    )
    body: { displayName?: string; bio?: string | null; preferredLanguage?: string; status?: 'active' | 'suspended' },
    @CurrentUser() actor: NonNullable<RequestWithContext['user']>,
    @Req() req: RequestWithContext,
  ) {
    if (!UUID_REGEX.test(id)) {
      throw new BadRequestException({ code: ErrorCode.VALIDATION_ERROR, message: 'Invalid user ID' });
    }
    const existing = await this.prisma.client.user.findUnique({ where: { id }, select: { id: true } });
    if (!existing) throw new NotFoundException({ code: ErrorCode.NOT_FOUND, message: 'User not found' });
    await this.prisma.client.$transaction(async (tx) => {
      if (body.preferredLanguage !== undefined || body.status !== undefined) {
        await tx.user.update({
          where: { id },
          data: {
            ...(body.preferredLanguage !== undefined ? { preferredLanguage: body.preferredLanguage } : {}),
            ...(body.status !== undefined ? { status: body.status } : {}),
          },
        });
      }
      if (body.displayName !== undefined || body.bio !== undefined) {
        await tx.userProfile.updateMany({
          where: { userId: id },
          data: {
            ...(body.displayName !== undefined ? { displayName: body.displayName } : {}),
            ...(body.bio !== undefined ? { bio: body.bio } : {}),
          },
        });
      }
      if (body.status === 'suspended') {
        await tx.userSession.updateMany({ where: { userId: id, revokedAt: null }, data: { revokedAt: new Date() } });
      }
    });
    await this.audit.record({
      actorUserId: actor.userId,
      action: 'admin.user.updated',
      targetType: 'user',
      targetId: id,
      metadata: { fields: Object.keys(body) },
      ipInet: req.ip,
    });
    return { data: { id, updated: true } };
  }

  @Delete(':id')
  @AdminRoles('super_admin')
  async removeUser(
    @Param('id') id: string,
    @CurrentUser() actor: NonNullable<RequestWithContext['user']>,
    @Req() req: RequestWithContext,
  ) {
    if (!UUID_REGEX.test(id)) {
      throw new BadRequestException({ code: ErrorCode.VALIDATION_ERROR, message: 'Invalid user ID' });
    }
    if (id === actor.userId) {
      throw new BadRequestException({ code: ErrorCode.VALIDATION_ERROR, message: 'Cannot delete your own active admin account' });
    }
    const existing = await this.prisma.client.user.findUnique({ where: { id }, select: { id: true, email: true } });
    if (!existing) throw new NotFoundException({ code: ErrorCode.NOT_FOUND, message: 'User not found' });
    await this.prisma.client.$transaction(async (tx) => {
      await tx.user.update({ where: { id }, data: { status: 'deleted', deletedAt: new Date() } });
      await tx.userSession.updateMany({ where: { userId: id, revokedAt: null }, data: { revokedAt: new Date() } });
    });
    await this.audit.record({
      actorUserId: actor.userId,
      action: 'admin.user.deleted',
      targetType: 'user',
      targetId: id,
      metadata: { email: existing.email },
      ipInet: req.ip,
    });
    return { data: { deleted: true, id } };
  }

  @Patch(':id/status')
  @AdminRoles('super_admin', 'moderator')
  async updateStatus(
    @Param('id') id: string,
    @Body(new ZodValidationPipe(updateUserStatusSchema)) body: UpdateUserStatusInput,
    @CurrentUser() actor: NonNullable<RequestWithContext['user']>,
    @Req() req: RequestWithContext,
  ) {
    if (!UUID_REGEX.test(id)) {
      throw new BadRequestException({ code: ErrorCode.VALIDATION_ERROR, message: 'Invalid user ID' });
    }
    const updated = await this.prisma.client.$transaction(async (tx) => {
      const u = await tx.user.update({
        where: { id },
        data: { status: body.status },
        select: { id: true, status: true },
      });
      if (body.status === 'suspended') {
        await tx.userSession.updateMany({
          where: { userId: id, revokedAt: null },
          data: { revokedAt: new Date() },
        });
      }
      return u;
    });

    await this.audit.record({
      actorUserId: actor.userId,
      action: `admin.user.${body.status}`,
      targetType: 'user',
      targetId: id,
      metadata: { reason: body.reason ?? null },
      ipInet: req.ip,
    });

    return { data: updated };
  }
}

@Controller('admin/posts')
@Realms('admin')
@RequireMfa()
@AdminRoles('super_admin', 'moderator', 'support_agent')
export class AdminPostsController {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {}

  @Get()
  async list(@Query(new ZodValidationPipe(adminPostsQuerySchema)) query: AdminPostsQueryInput) {
    const rows = await this.prisma.client.post.findMany({
      where: {
        deletedAt: null,
        ...(query.status ? { status: query.status } : {}),
        ...(query.q ? { body: { contains: query.q, mode: 'insensitive' } } : {}),
      },
      take: query.limit + 1,
      ...(query.cursor ? { cursor: { id: query.cursor }, skip: 1 } : {}),
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      select: {
        id: true,
        contentType: true,
        body: true,
        visibility: true,
        status: true,
        likesCount: true,
        commentsCount: true,
        repostsCount: true,
        createdAt: true,
        author: { select: { id: true, profile: { select: { handle: true, displayName: true } } } },
        media: { orderBy: { sortOrder: 'asc' }, select: { asset: { select: { id: true, mediaKind: true } } } },
      },
    });
    const hasMore = rows.length > query.limit;
    const sliced = hasMore ? rows.slice(0, query.limit) : rows;
    const data = sliced.map((p) => ({
      ...p,
      media: p.media.map((m) => ({
        id: m.asset.id,
        mediaKind: m.asset.mediaKind,
        url: `/api/v1/media/${m.asset.id}`,
      })),
    }));
    return {
      data,
      pagination: {
        nextCursor: hasMore ? (data[data.length - 1]?.id ?? null) : null,
        hasMore,
        limit: query.limit,
      },
    };
  }

  @Patch(':id')
  @AdminRoles('super_admin', 'moderator')
  async editPost(
    @Param('id') id: string,
    @Body(
      new ZodValidationPipe(
        z.object({
          body: z.string().trim().min(1).max(2000).optional(),
          visibility: z.enum(['public', 'followers', 'private']).optional(),
        }),
      ),
    )
    body: { body?: string; visibility?: 'public' | 'followers' | 'private' },
    @CurrentUser() actor: NonNullable<RequestWithContext['user']>,
    @Req() req: RequestWithContext,
  ) {
    if (!UUID_REGEX.test(id)) {
      throw new BadRequestException({ code: ErrorCode.VALIDATION_ERROR, message: 'Invalid post ID' });
    }
    const existing = await this.prisma.client.post.findUnique({ where: { id }, select: { id: true } });
    if (!existing) throw new NotFoundException({ code: ErrorCode.NOT_FOUND, message: 'Post not found' });
    const updated = await this.prisma.client.post.update({
      where: { id },
      data: {
        ...(body.body !== undefined ? { body: body.body } : {}),
        ...(body.visibility !== undefined ? { visibility: body.visibility } : {}),
      },
      select: { id: true, body: true, visibility: true, status: true },
    });
    await this.audit.record({
      actorUserId: actor.userId,
      action: 'admin.post.edited',
      targetType: 'post',
      targetId: id,
      metadata: { fields: Object.keys(body) },
      ipInet: req.ip,
    });
    return { data: updated };
  }

  @Delete(':id')
  @AdminRoles('super_admin', 'moderator')
  async deletePost(
    @Param('id') id: string,
    @CurrentUser() actor: NonNullable<RequestWithContext['user']>,
    @Req() req: RequestWithContext,
  ) {
    if (!UUID_REGEX.test(id)) {
      throw new BadRequestException({ code: ErrorCode.VALIDATION_ERROR, message: 'Invalid post ID' });
    }
    const existing = await this.prisma.client.post.findUnique({ where: { id }, select: { id: true, authorId: true } });
    if (!existing) throw new NotFoundException({ code: ErrorCode.NOT_FOUND, message: 'Post not found' });
    await this.prisma.client.$transaction(async (tx) => {
      await tx.post.update({ where: { id }, data: { status: 'removed', deletedAt: new Date() } });
      await tx.$executeRaw`UPDATE user_profiles SET posts_count = GREATEST(0, posts_count - 1) WHERE user_id = ${existing.authorId}::uuid`;
    });
    await this.audit.record({
      actorUserId: actor.userId,
      action: 'admin.post.deleted',
      targetType: 'post',
      targetId: id,
      metadata: {},
      ipInet: req.ip,
    });
    return { data: { deleted: true, id } };
  }

  @Get(':id')
  async detail(@Param('id') id: string) {
    if (!UUID_REGEX.test(id)) {
      throw new BadRequestException({ code: ErrorCode.VALIDATION_ERROR, message: 'Invalid post ID' });
    }
    const post = await this.prisma.client.post.findUnique({
      where: { id },
      include: {
        author: { select: { id: true, status: true, profile: { select: { handle: true, displayName: true } } } },
        comments: {
          orderBy: { createdAt: 'desc' },
          take: 50,
          select: {
            id: true,
            body: true,
            status: true,
            createdAt: true,
            author: { select: { profile: { select: { handle: true } } } },
          },
        },
      },
    });
    if (!post) {
      throw new NotFoundException({ code: ErrorCode.NOT_FOUND, message: 'Post not found' });
    }
    return { data: post };
  }

  @Patch(':id/moderate')
  @AdminRoles('super_admin', 'moderator')
  async moderatePost(
    @Param('id') id: string,
    @Body(new ZodValidationPipe(moderateContentSchema)) body: ModerateContentInput,
    @CurrentUser() actor: NonNullable<RequestWithContext['user']>,
    @Req() req: RequestWithContext,
  ) {
    if (!UUID_REGEX.test(id)) {
      throw new BadRequestException({ code: ErrorCode.VALIDATION_ERROR, message: 'Invalid post ID' });
    }
    const updated = await this.prisma.client.post.update({
      where: { id },
      data: {
        status: body.status,
        ...(body.status === 'removed' ? { deletedAt: new Date() } : { deletedAt: null }),
      },
      select: { id: true, status: true, deletedAt: true },
    });

    await this.audit.record({
      actorUserId: actor.userId,
      action: `admin.post.${body.status}`,
      targetType: 'post',
      targetId: id,
      metadata: { note: body.note ?? null },
      ipInet: req.ip,
    });

    return { data: updated };
  }
}

@Controller('admin/comments')
@Realms('admin')
@RequireMfa()
@AdminRoles('super_admin', 'moderator')
export class AdminCommentsController {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {}

  @Patch(':id/moderate')
  async moderateComment(
    @Param('id') id: string,
    @Body(new ZodValidationPipe(moderateContentSchema)) body: ModerateContentInput,
    @CurrentUser() actor: NonNullable<RequestWithContext['user']>,
    @Req() req: RequestWithContext,
  ) {
    if (!UUID_REGEX.test(id)) {
      throw new BadRequestException({ code: ErrorCode.VALIDATION_ERROR, message: 'Invalid comment ID' });
    }
    const updated = await this.prisma.client.postComment.update({
      where: { id },
      data: {
        status: body.status,
        ...(body.status === 'removed' ? { deletedAt: new Date() } : { deletedAt: null }),
      },
      select: { id: true, status: true },
    });

    await this.audit.record({
      actorUserId: actor.userId,
      action: `admin.comment.${body.status}`,
      targetType: 'post_comment',
      targetId: id,
      metadata: { note: body.note ?? null },
      ipInet: req.ip,
    });

    return { data: updated };
  }
}

@Module({
  imports: [AuditModule],
  controllers: [
    AdminSettingsController,
    AdminUsersController,
    AdminPostsController,
    AdminCommentsController,
    AdminEcosystemController,
  ],
})
export class AdminModule {}

import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Inject,
  NotFoundException,
  Param,
  Patch,
  Post,
  Put,
  Query,
  Req,
} from '@nestjs/common';
import { z } from 'zod';
import { ErrorCode } from '@zoomle/contracts';
import { AdminRoles, CurrentUser, Realms, RequireMfa } from '../../common/auth.guards.js';
import type { RequestWithContext } from '../../common/correlation.middleware.js';
import { ZodValidationPipe } from '../../common/zod-validation.pipe.js';
import { PrismaService } from '../../infra/infra.module.js';
import { AuditService } from '../audit/audit.module.js';
import { isDemoAutoLoginAllowed } from '../auth/auth.service.js';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const moderateVideoSchema = z.object({
  status: z.enum(['published', 'restricted', 'removed']),
  note: z.string().trim().max(500).optional(),
});

const createCourseAdminSchema = z.object({
  instructorId: z.string().uuid().optional(),
  title: z.string().trim().min(3).max(160),
  description: z.string().trim().max(2000).optional(),
  category: z.string().trim().min(2).max(40).default('general'),
  isPremium: z.boolean().default(false),
});

const createEventAdminSchema = z.object({
  organizerId: z.string().uuid().optional(),
  title: z.string().trim().min(3).max(160),
  description: z.string().trim().max(2000).optional(),
  venue: z.string().trim().min(2).max(200),
  startsAt: z.string().datetime(),
  endsAt: z.string().datetime(),
  timezone: z.string().trim().min(2).max(60).default('Asia/Kathmandu'),
  capacity: z.number().int().min(1).max(100_000).default(100),
});

const updatePlanAdminSchema = z.object({
  isActive: z.boolean().optional(),
  priceInrPaisa: z.number().int().min(0).max(100_000_000).optional(),
  priceNprPaisa: z.number().int().min(0).max(100_000_000).optional(),
});

const updateAiQuotasSchema = z.object({
  freeDailyPrompts: z.number().int().min(0).max(1000),
  premiumDailyPrompts: z.number().int().min(0).max(5000),
  maxOutputTokens: z.number().int().min(64).max(1000),
});

/**
 * Super Admin ecosystem controllers backing every Section 09/13 UAT management screen:
 * content moderation (videos, reels, stories, comments), communities, LMS courses, events,
 * challenges, Zora AI status/stats, separated INR/NPR financial ledger & subscription plans,
 * and platform administration summary. Zero secret keys or TOTP secrets are ever returned.
 */
@Controller('admin')
@Realms('admin')
@RequireMfa()
@AdminRoles('super_admin', 'moderator', 'finance_ops', 'support_agent')
export class AdminEcosystemController {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {}

  @Get('content/summary')
  async contentSummary() {
    const [storiesCount, reelsCount, longVideosCount, channelsCount, commentsCount, videos, channels] =
      await Promise.all([
        this.prisma.client.story.count(),
        this.prisma.client.video.count({ where: { kind: 'reel' } }),
        this.prisma.client.video.count({ where: { kind: 'long' } }),
        this.prisma.client.channel.count(),
        this.prisma.client.postComment.count({ where: { deletedAt: null } }),
        this.prisma.client.video.findMany({
          orderBy: { createdAt: 'desc' },
          take: 40,
          select: {
            id: true,
            title: true,
            kind: true,
            category: true,
            status: true,
            viewsCount: true,
            likesCount: true,
            createdAt: true,
            channel: { select: { name: true, handle: true } },
          },
        }),
        this.prisma.client.channel.findMany({
          orderBy: { createdAt: 'desc' },
          take: 40,
          select: {
            id: true,
            name: true,
            handle: true,
            status: true,
            _count: { select: { videos: true } },
          },
        }),
      ]);
    return {
      data: {
        counts: { storiesCount, reelsCount, longVideosCount, channelsCount, commentsCount },
        videos,
        channels,
      },
    };
  }

  @Patch('videos/:id/moderate')
  @AdminRoles('super_admin', 'moderator')
  async moderateVideo(
    @Param('id') id: string,
    @Body(new ZodValidationPipe(moderateVideoSchema)) body: z.infer<typeof moderateVideoSchema>,
    @CurrentUser() actor: NonNullable<RequestWithContext['user']>,
    @Req() req: RequestWithContext,
  ) {
    if (!UUID_REGEX.test(id)) {
      throw new BadRequestException({ code: ErrorCode.VALIDATION_ERROR, message: 'Invalid video ID' });
    }
    const existing = await this.prisma.client.video.findUnique({ where: { id }, select: { id: true } });
    if (!existing) {
      throw new NotFoundException({ code: ErrorCode.NOT_FOUND, message: 'Video not found' });
    }
    const updated = await this.prisma.client.video.update({
      where: { id },
      data: { status: body.status },
      select: { id: true, title: true, kind: true, status: true },
    });
    await this.audit.record({
      actorUserId: actor.userId,
      action: `admin.video.${body.status}`,
      targetType: 'video',
      targetId: id,
      metadata: { note: body.note ?? null },
      ipInet: req.ip,
    });
    return { data: updated };
  }

  @Delete('videos/:id')
  @AdminRoles('super_admin', 'moderator')
  async deleteVideo(
    @Param('id') id: string,
    @CurrentUser() actor: NonNullable<RequestWithContext['user']>,
    @Req() req: RequestWithContext,
  ) {
    if (!UUID_REGEX.test(id)) {
      throw new BadRequestException({ code: ErrorCode.VALIDATION_ERROR, message: 'Invalid video ID' });
    }
    const existing = await this.prisma.client.video.findUnique({
      where: { id },
      select: { id: true, title: true, mediaAssetId: true },
    });
    if (!existing) throw new NotFoundException({ code: ErrorCode.NOT_FOUND, message: 'Video not found' });
    await this.prisma.client.$transaction(async (tx) => {
      await tx.video.delete({ where: { id } });
      if (existing.mediaAssetId) {
        await tx.outboxEvent.create({
          data: {
            eventType: 'video.media_cleanup',
            aggregateType: 'video',
            aggregateId: id,
            payload: { mediaAssetId: existing.mediaAssetId },
          },
        });
      }
    });
    await this.audit.record({
      actorUserId: actor.userId,
      action: 'admin.video.deleted',
      targetType: 'video',
      targetId: id,
      metadata: { title: existing.title },
      ipInet: req.ip,
    });
    return { data: { deleted: true, id } };
  }

  @Get('stories')
  async listStories() {
    const rows = await this.prisma.client.story.findMany({
      orderBy: { createdAt: 'desc' },
      take: 60,
      select: {
        id: true,
        authorId: true,
        mediaAssetId: true,
        caption: true,
        visibility: true,
        viewsCount: true,
        expiresAt: true,
        createdAt: true,
      },
    });
    const authorIds = Array.from(new Set(rows.map((r) => r.authorId)));
    const profiles = authorIds.length
      ? await this.prisma.client.userProfile.findMany({
          where: { userId: { in: authorIds } },
          select: { userId: true, handle: true, displayName: true },
        })
      : [];
    const pMap = new Map(profiles.map((p) => [p.userId, p]));
    return {
      data: rows.map((s) => ({
        ...s,
        authorHandle: pMap.get(s.authorId)?.handle ?? 'user',
        authorDisplayName: pMap.get(s.authorId)?.displayName ?? 'User',
        mediaUrl: s.mediaAssetId ? `/api/v1/media/${s.mediaAssetId}` : null,
      })),
    };
  }

  @Delete('stories/:id')
  @AdminRoles('super_admin', 'moderator')
  async deleteStory(
    @Param('id') id: string,
    @CurrentUser() actor: NonNullable<RequestWithContext['user']>,
    @Req() req: RequestWithContext,
  ) {
    if (!UUID_REGEX.test(id)) throw new BadRequestException({ code: ErrorCode.VALIDATION_ERROR, message: 'Invalid story ID' });
    const existing = await this.prisma.client.story.findUnique({
      where: { id },
      select: { id: true, mediaAssetId: true },
    });
    if (!existing) throw new NotFoundException({ code: ErrorCode.NOT_FOUND, message: 'Story not found' });
    await this.prisma.client.$transaction(async (tx) => {
      await tx.story.delete({ where: { id } });
      if (existing.mediaAssetId) {
        await tx.outboxEvent.create({
          data: {
            eventType: 'story.media_cleanup',
            aggregateType: 'story',
            aggregateId: id,
            payload: { mediaAssetId: existing.mediaAssetId },
          },
        });
      }
    });
    await this.audit.record({
      actorUserId: actor.userId,
      action: 'admin.story.deleted',
      targetType: 'story',
      targetId: id,
      metadata: {},
      ipInet: req.ip,
    });
    return { data: { deleted: true, id } };
  }

  @Get('messages/overview')
  @AdminRoles('super_admin', 'moderator', 'support_agent')
  async messagesOverview() {
    // Privacy-preserving aggregates (never expose raw DM message bodies in admin overview)
    const [conversationsCount, lockedCount, messagesCount, notificationsCount] = await Promise.all([
      this.prisma.client.conversation.count(),
      this.prisma.client.conversation.count({ where: { isLocked: true } }),
      this.prisma.client.message.count(),
      this.prisma.client.notification.count(),
    ]);
    return { data: { conversationsCount, lockedCount, messagesCount, notificationsCount } };
  }

  @Get('comments')
  async listComments() {
    const rows = await this.prisma.client.postComment.findMany({
      where: { deletedAt: null },
      orderBy: { createdAt: 'desc' },
      take: 50,
      select: {
        id: true,
        postId: true,
        body: true,
        status: true,
        createdAt: true,
        author: { select: { profile: { select: { handle: true } } } },
      },
    });
    return { data: rows };
  }

  @Get('communities')
  async listCommunities(@Query('q') q?: string) {
    const rows = await this.prisma.client.community.findMany({
      where: q?.trim() ? { name: { contains: q.trim(), mode: 'insensitive' } } : undefined,
      orderBy: { membersCount: 'desc' },
      take: 40,
      select: {
        id: true,
        slug: true,
        name: true,
        visibility: true,
        membersCount: true,
        ownerUserId: true,
        createdAt: true,
        _count: { select: { members: true, posts: true } },
      },
    });
    return { data: rows };
  }

  @Patch('communities/:id')
  @AdminRoles('super_admin', 'moderator')
  async updateCommunity(
    @Param('id') id: string,
    @Body(new ZodValidationPipe(z.object({ name: z.string().trim().min(2).max(120).optional(), visibility: z.enum(['public', 'private']).optional(), status: z.enum(['active', 'suspended']).optional() })))
    body: { name?: string; visibility?: 'public' | 'private'; status?: 'active' | 'suspended' },
    @CurrentUser() actor: NonNullable<RequestWithContext['user']>,
    @Req() req: RequestWithContext,
  ) {
    if (!UUID_REGEX.test(id)) throw new BadRequestException({ code: ErrorCode.VALIDATION_ERROR, message: 'Invalid community ID' });
    const updated = await this.prisma.client.community.update({ where: { id }, data: body });
    await this.audit.record({ actorUserId: actor.userId, action: 'admin.community.updated', targetType: 'community', targetId: id, metadata: body, ipInet: req.ip });
    return { data: updated };
  }

  @Delete('communities/:id')
  @AdminRoles('super_admin', 'moderator')
  async deleteCommunity(@Param('id') id: string, @CurrentUser() actor: NonNullable<RequestWithContext['user']>, @Req() req: RequestWithContext) {
    if (!UUID_REGEX.test(id)) throw new BadRequestException({ code: ErrorCode.VALIDATION_ERROR, message: 'Invalid community ID' });
    await this.prisma.client.community.delete({ where: { id } });
    await this.audit.record({ actorUserId: actor.userId, action: 'admin.community.deleted', targetType: 'community', targetId: id, metadata: {}, ipInet: req.ip });
    return { data: { deleted: true, id } };
  }

  @Get('courses')
  async listCourses() {
    const rows = await this.prisma.client.course.findMany({
      orderBy: { createdAt: 'desc' },
      take: 40,
      select: {
        id: true,
        title: true,
        category: true,
        isPremium: true,
        status: true,
        createdAt: true,
        _count: { select: { lessons: true, enrollments: true } },
      },
    });
    return { data: rows };
  }

  @Post('courses')
  @AdminRoles('super_admin', 'moderator')
  async createCourse(
    @Body(new ZodValidationPipe(createCourseAdminSchema)) body: z.infer<typeof createCourseAdminSchema>,
    @CurrentUser() actor: NonNullable<RequestWithContext['user']>,
    @Req() req: RequestWithContext,
  ) {
    const course = await this.prisma.client.course.create({
      data: {
        instructorId: body.instructorId ?? actor.userId,
        title: body.title,
        description: body.description ?? null,
        category: body.category,
        isPremium: body.isPremium,
        status: 'published',
      },
      select: { id: true, title: true, category: true, isPremium: true, status: true, createdAt: true },
    });
    await this.audit.record({
      actorUserId: actor.userId,
      action: 'admin.course.created',
      targetType: 'course',
      targetId: course.id,
      metadata: { title: course.title },
      ipInet: req.ip,
    });
    return { data: course };
  }

  @Patch('courses/:id')
  @AdminRoles('super_admin', 'moderator')
  async updateCourse(
    @Param('id') id: string,
    @Body(new ZodValidationPipe(z.object({ title: z.string().trim().min(3).max(160).optional(), category: z.string().trim().min(2).max(40).optional(), isPremium: z.boolean().optional(), status: z.enum(['draft', 'published', 'archived']).optional() })))
    body: { title?: string; category?: string; isPremium?: boolean; status?: string },
    @CurrentUser() actor: NonNullable<RequestWithContext['user']>,
    @Req() req: RequestWithContext,
  ) {
    if (!UUID_REGEX.test(id)) throw new BadRequestException({ code: ErrorCode.VALIDATION_ERROR, message: 'Invalid course ID' });
    const updated = await this.prisma.client.course.update({ where: { id }, data: body });
    await this.audit.record({ actorUserId: actor.userId, action: 'admin.course.updated', targetType: 'course', targetId: id, metadata: body, ipInet: req.ip });
    return { data: updated };
  }

  @Delete('courses/:id')
  @AdminRoles('super_admin', 'moderator')
  async deleteCourse(@Param('id') id: string, @CurrentUser() actor: NonNullable<RequestWithContext['user']>, @Req() req: RequestWithContext) {
    if (!UUID_REGEX.test(id)) throw new BadRequestException({ code: ErrorCode.VALIDATION_ERROR, message: 'Invalid course ID' });
    await this.prisma.client.course.delete({ where: { id } });
    await this.audit.record({ actorUserId: actor.userId, action: 'admin.course.deleted', targetType: 'course', targetId: id, metadata: {}, ipInet: req.ip });
    return { data: { deleted: true, id } };
  }

  @Get('events')
  async listEvents() {
    const rows = await this.prisma.client.event.findMany({
      orderBy: { startsAt: 'desc' },
      take: 40,
      select: {
        id: true,
        title: true,
        venue: true,
        timezone: true,
        capacity: true,
        registeredCount: true,
        startsAt: true,
        endsAt: true,
        status: true,
        _count: { select: { registrations: true } },
      },
    });
    return { data: rows };
  }

  @Post('events')
  @AdminRoles('super_admin', 'moderator')
  async createEvent(
    @Body(new ZodValidationPipe(createEventAdminSchema)) body: z.infer<typeof createEventAdminSchema>,
    @CurrentUser() actor: NonNullable<RequestWithContext['user']>,
    @Req() req: RequestWithContext,
  ) {
    const startsAt = new Date(body.startsAt);
    const endsAt = new Date(body.endsAt);
    if (endsAt <= startsAt) {
      throw new BadRequestException({ code: ErrorCode.VALIDATION_ERROR, message: 'endsAt must be after startsAt' });
    }
    const ev = await this.prisma.client.event.create({
      data: {
        organizerId: body.organizerId ?? actor.userId,
        title: body.title,
        description: body.description ?? null,
        venue: body.venue,
        startsAt,
        endsAt,
        timezone: body.timezone,
        capacity: body.capacity,
        status: 'published',
      },
      select: {
        id: true,
        title: true,
        venue: true,
        timezone: true,
        startsAt: true,
        endsAt: true,
        capacity: true,
        registeredCount: true,
        status: true,
      },
    });
    await this.audit.record({
      actorUserId: actor.userId,
      action: 'admin.event.created',
      targetType: 'event',
      targetId: ev.id,
      metadata: { title: ev.title },
      ipInet: req.ip,
    });
    return { data: ev };
  }

  @Patch('events/:id')
  @AdminRoles('super_admin', 'moderator')
  async updateEvent(
    @Param('id') id: string,
    @Body(new ZodValidationPipe(z.object({ title: z.string().trim().min(3).max(160).optional(), venue: z.string().trim().min(2).max(200).optional(), capacity: z.number().int().min(1).max(100_000).optional(), status: z.enum(['draft', 'published', 'cancelled']).optional() })))
    body: { title?: string; venue?: string; capacity?: number; status?: string },
    @CurrentUser() actor: NonNullable<RequestWithContext['user']>,
    @Req() req: RequestWithContext,
  ) {
    if (!UUID_REGEX.test(id)) throw new BadRequestException({ code: ErrorCode.VALIDATION_ERROR, message: 'Invalid event ID' });
    const updated = await this.prisma.client.event.update({ where: { id }, data: body });
    await this.audit.record({ actorUserId: actor.userId, action: 'admin.event.updated', targetType: 'event', targetId: id, metadata: body, ipInet: req.ip });
    return { data: updated };
  }

  @Delete('events/:id')
  @AdminRoles('super_admin', 'moderator')
  async deleteEvent(@Param('id') id: string, @CurrentUser() actor: NonNullable<RequestWithContext['user']>, @Req() req: RequestWithContext) {
    if (!UUID_REGEX.test(id)) throw new BadRequestException({ code: ErrorCode.VALIDATION_ERROR, message: 'Invalid event ID' });
    await this.prisma.client.event.delete({ where: { id } });
    await this.audit.record({ actorUserId: actor.userId, action: 'admin.event.deleted', targetType: 'event', targetId: id, metadata: {}, ipInet: req.ip });
    return { data: { deleted: true, id } };
  }

  @Get('challenges/overview')
  async listChallengesOverview() {
    const [rows, totalAttempts] = await Promise.all([
      this.prisma.client.challenge.findMany({
        orderBy: { createdAt: 'desc' },
        take: 40,
        select: {
          id: true,
          kind: true,
          title: true,
          status: true,
          maxAttempts: true,
          createdAt: true,
          _count: { select: { questions: true, attempts: true } },
        },
      }),
      this.prisma.client.challengeAttempt.count(),
    ]);
    return { data: { challenges: rows, totalAttempts } };
  }

  @Patch('challenges/:id')
  @AdminRoles('super_admin', 'moderator')
  async updateChallenge(
    @Param('id') id: string,
    @Body(new ZodValidationPipe(z.object({ title: z.string().trim().min(2).max(160).optional(), status: z.enum(['draft', 'published', 'archived']).optional() })))
    body: { title?: string; status?: string },
    @CurrentUser() actor: NonNullable<RequestWithContext['user']>,
    @Req() req: RequestWithContext,
  ) {
    if (!UUID_REGEX.test(id)) throw new BadRequestException({ code: ErrorCode.VALIDATION_ERROR, message: 'Invalid challenge ID' });
    const updated = await this.prisma.client.challenge.update({ where: { id }, data: body });
    await this.audit.record({ actorUserId: actor.userId, action: 'admin.challenge.updated', targetType: 'challenge', targetId: id, metadata: body, ipInet: req.ip });
    return { data: updated };
  }

  @Delete('challenges/:id')
  @AdminRoles('super_admin', 'moderator')
  async deleteChallenge(@Param('id') id: string, @CurrentUser() actor: NonNullable<RequestWithContext['user']>, @Req() req: RequestWithContext) {
    if (!UUID_REGEX.test(id)) throw new BadRequestException({ code: ErrorCode.VALIDATION_ERROR, message: 'Invalid challenge ID' });
    await this.prisma.client.challenge.delete({ where: { id } });
    await this.audit.record({ actorUserId: actor.userId, action: 'admin.challenge.deleted', targetType: 'challenge', targetId: id, metadata: {}, ipInet: req.ip });
    return { data: { deleted: true, id } };
  }

  @Get('ai/overview')
  async aiOverview() {
    const liveKeyPresent = Boolean(
      (process.env.GEMINI_API_KEY || process.env.OPENAI_API_KEY) && process.env.AI_LIVE_ENABLED === 'true',
    );
    const [conversationsCount, messagesCount, usageCount, quotaSetting] = await Promise.all([
      this.prisma.client.dalleConversation.count(),
      this.prisma.client.dalleMessage.count(),
      this.prisma.client.dalleUsageRecord.count(),
      this.prisma.client.systemSetting.findUnique({ where: { key: 'ai.dalle.quotas' } }),
    ]);
    return {
      data: {
        assistantName: 'Zora AI',
        providerMode: liveKeyPresent ? 'live' : 'unconfigured',
        providerConfigured: liveKeyPresent,
        conversationsCount,
        messagesCount,
        usageCount,
        quotas: quotaSetting?.value ?? { freeDailyPrompts: 15, premiumDailyPrompts: 150, maxOutputTokens: 600 },
      },
    };
  }

  @Put('ai/quotas')
  @AdminRoles('super_admin')
  async updateAiQuotas(
    @Body(new ZodValidationPipe(updateAiQuotasSchema)) body: z.infer<typeof updateAiQuotasSchema>,
    @CurrentUser() actor: NonNullable<RequestWithContext['user']>,
    @Req() req: RequestWithContext,
  ) {
    const updated = await this.prisma.client.systemSetting.upsert({
      where: { key: 'ai.dalle.quotas' },
      create: {
        key: 'ai.dalle.quotas',
        value: body,
        description: 'Daily Zora AI text prompt limits & output token cap',
      },
      update: { value: body },
    });
    await this.audit.record({
      actorUserId: actor.userId,
      action: 'admin.ai.quotas_updated',
      targetType: 'system_setting',
      targetId: 'ai.dalle.quotas',
      metadata: body,
      ipInet: req.ip,
    });
    return { data: updated.value };
  }

  @Get('finance/transactions')
  @AdminRoles('super_admin', 'finance_ops')
  async listTransactions() {
    const [txns, plans, activeSubs] = await Promise.all([
      this.prisma.client.financialTransaction.findMany({
        orderBy: { createdAt: 'desc' },
        take: 40,
        select: {
          id: true,
          orderId: true,
          currency: true,
          amountMinor: true,
          entryType: true,
          providerTxnId: true,
          createdAt: true,
        },
      }),
      this.prisma.client.subscriptionPlan.findMany({
        orderBy: { priceInrPaisa: 'asc' },
        select: {
          id: true,
          code: true,
          name: true,
          billingCycle: true,
          priceInrPaisa: true,
          priceNprPaisa: true,
          isActive: true,
        },
      }),
      this.prisma.client.subscriptionEntitlement.count({
        where: { status: 'active', expiresAt: { gt: new Date() } },
      }),
    ]);
    return {
      data: {
        transactions: txns,
        inrTransactions: txns.filter((t) => t.currency === 'INR'),
        nprTransactions: txns.filter((t) => t.currency === 'NPR'),
        plans,
        activeSubscriptionsCount: activeSubs,
      },
    };
  }

  @Patch('subscription-plans/:id')
  @AdminRoles('super_admin', 'finance_ops')
  async updatePlan(
    @Param('id') id: string,
    @Body(new ZodValidationPipe(updatePlanAdminSchema)) body: z.infer<typeof updatePlanAdminSchema>,
    @CurrentUser() actor: NonNullable<RequestWithContext['user']>,
    @Req() req: RequestWithContext,
  ) {
    if (!UUID_REGEX.test(id)) {
      throw new BadRequestException({ code: ErrorCode.VALIDATION_ERROR, message: 'Invalid plan ID' });
    }
    const updated = await this.prisma.client.subscriptionPlan.update({
      where: { id },
      data: {
        ...(body.isActive !== undefined ? { isActive: body.isActive } : {}),
        ...(body.priceInrPaisa !== undefined ? { priceInrPaisa: body.priceInrPaisa } : {}),
        ...(body.priceNprPaisa !== undefined ? { priceNprPaisa: body.priceNprPaisa } : {}),
      },
    });
    await this.audit.record({
      actorUserId: actor.userId,
      action: 'admin.subscription_plan.updated',
      targetType: 'subscription_plan',
      targetId: id,
      metadata: body,
      ipInet: req.ip,
    });
    return { data: updated };
  }

  @Get('dlq')
  @AdminRoles('super_admin')
  async listDlq(@Query('limit') limitRaw?: string) {
    const take = Math.min(100, Math.max(1, Number(limitRaw) || 40));
    const rows = await this.prisma.client.outboxEvent.findMany({
      where: { OR: [{ status: 'failed' }, { attempts: { gt: 0 } }] },
      orderBy: { createdAt: 'desc' },
      take,
    });
    return { data: rows };
  }

  @Post('dlq/:id/retry')
  @AdminRoles('super_admin')
  async retryDlq(
    @Param('id') id: string,
    @CurrentUser() actor: NonNullable<RequestWithContext['user']>,
    @Req() req: RequestWithContext,
  ) {
    if (!UUID_REGEX.test(id)) {
      throw new BadRequestException({ code: ErrorCode.VALIDATION_ERROR, message: 'Invalid outbox event ID' });
    }
    const existing = await this.prisma.client.outboxEvent.findUnique({ where: { id } });
    if (!existing) {
      throw new NotFoundException({ code: ErrorCode.NOT_FOUND, message: 'Outbox event not found' });
    }
    const updated = await this.prisma.client.outboxEvent.update({
      where: { id },
      data: { status: 'pending', attempts: 0, processedAt: null },
    });
    await this.audit.record({
      actorUserId: actor.userId,
      action: 'admin.dlq.retried',
      targetType: 'outbox_event',
      targetId: id,
      metadata: { eventType: existing.eventType, previousStatus: existing.status, previousAttempts: existing.attempts },
      ipInet: req.ip,
    });
    return { data: updated };
  }

  @Get('payments/ledgers')
  @AdminRoles('super_admin', 'finance_ops')
  async listLedgers(@Query('currency') currency?: string, @Query('limit') limitRaw?: string) {
    const take = Math.min(100, Math.max(1, Number(limitRaw) || 40));
    const filter = currency === 'INR' || currency === 'NPR' ? { currency } : undefined;
    const [rows, inrAgg, nprAgg] = await Promise.all([
      this.prisma.client.financialTransaction.findMany({
        where: filter,
        orderBy: { createdAt: 'desc' },
        take,
      }),
      this.prisma.client.financialTransaction.aggregate({
        where: { currency: 'INR' },
        _sum: { amountMinor: true },
        _count: true,
      }),
      this.prisma.client.financialTransaction.aggregate({
        where: { currency: 'NPR' },
        _sum: { amountMinor: true },
        _count: true,
      }),
    ]);
    return {
      data: rows,
      summary: {
        INR: { totalMinorPaisa: inrAgg._sum.amountMinor ?? 0, count: inrAgg._count },
        NPR: { totalMinorPaisa: nprAgg._sum.amountMinor ?? 0, count: nprAgg._count },
      },
    };
  }

  @Get('platform/summary')
  @AdminRoles('super_admin')
  async platformSummary() {
    const [adminStaff, settings] = await Promise.all([
      this.prisma.client.adminUser.findMany({
        select: {
          userId: true,
          adminRole: true,
          mfaEnabled: true,
          isActive: true,
          user: { select: { email: true, profile: { select: { handle: true, displayName: true } } } },
        },
      }),
      this.prisma.client.systemSetting.findMany({
        orderBy: { key: 'asc' },
        select: { key: true, description: true, updatedAt: true },
      }),
    ]);
    return {
      data: {
        brandName: 'Zoomlefly',
        assistantName: 'Zora AI',
        supportedLocales: ['en', 'hi', 'ne'],
        demoAutoLoginEnabled: isDemoAutoLoginAllowed(process.env),
        adminStaff,
        settings,
      },
    };
  }
}

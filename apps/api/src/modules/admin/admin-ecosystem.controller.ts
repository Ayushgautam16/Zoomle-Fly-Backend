import { Controller, Get, Inject, Query } from '@nestjs/common';
import { AdminRoles, Realms, RequireMfa } from '../../common/auth.guards.js';
import { PrismaService } from '../../infra/infra.module.js';

/**
 * Super Admin ecosystem controllers backing every Section 13 UAT management screen:
 * content summary, communities, LMS courses, events, challenges, Zora AI status/stats,
 * separated INR/NPR financial transactions, and platform administration summary.
 * Zero secret keys or TOTP secrets are ever returned.
 */
@Controller('admin')
@Realms('admin')
@RequireMfa()
@AdminRoles('super_admin', 'moderator', 'finance_ops', 'support_agent')
export class AdminEcosystemController {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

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
          take: 20,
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
          take: 20,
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
        status: true,
        _count: { select: { registrations: true } },
      },
    });
    return { data: rows };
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
        demoAutoLoginEnabled:
          process.env.NODE_ENV !== 'production' &&
          process.env.APP_ENV !== 'production' &&
          process.env.DEMO_AUTO_LOGIN_ENABLED === 'true',
        adminStaff,
        settings,
      },
    };
  }
}

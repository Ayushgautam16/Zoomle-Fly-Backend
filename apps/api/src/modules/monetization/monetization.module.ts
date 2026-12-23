import {
  BadRequestException,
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
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import crypto from 'node:crypto';
import { z } from 'zod';
import { ErrorCode } from '@zoomle/contracts';
import { AdminRoles, CurrentUser, Public, Realms, RequireMfa } from '../../common/auth.guards.js';
import type { RequestWithContext } from '../../common/correlation.middleware.js';
import { ZodValidationPipe } from '../../common/zod-validation.pipe.js';
import { PrismaService } from '../../infra/infra.module.js';

const createOrderSchema = z.object({
  productType: z.enum(['subscription', 'ad_campaign']),
  productRef: z.string().trim().min(1).max(120),
  currency: z.enum(['INR', 'NPR']),
  provider: z.enum(['razorpay', 'cashfree', 'esewa', 'khalti']),
  idempotencyKey: z.string().trim().min(8).max(120),
});

const createCampaignSchema = z.object({
  title: z.string().trim().min(2).max(140),
  description: z.string().trim().min(5).max(1000),
  placement: z.enum(['feed', 'reels', 'banner', 'video']).default('feed'),
  countryCode: z.enum(['NP', 'IN']).default('NP'),
  category: z.string().trim().max(40).default('local'),
  targetUrl: z.string().trim().url().max(300).optional(),
});

const adEventSchema = z.object({
  eventType: z.enum(['impression', 'click']),
  eventKey: z.string().trim().min(8).max(160),
});

const rewardSessionSchema = z.object({
  tierId: z.enum(['basic', 'standard', 'premium_reward']),
});

const REWARD_TIERS = {
  basic: { requiredAds: 2, durationMinutes: 10 },
  standard: { requiredAds: 3, durationMinutes: 20 },
  premium_reward: { requiredAds: 5, durationMinutes: 30 },
} as const;

@Controller()
export class MonetizationController {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  // --- Subscriptions & Plans ---
  @Get('subscriptions/plans')
  @Public()
  async listPlans() {
    const plans = await this.prisma.client.subscriptionPlan.findMany({
      where: { isActive: true },
      orderBy: { priceInrPaisa: 'asc' },
    });
    return { data: plans };
  }

  @Get('subscriptions/me')
  @Realms('customer')
  async mySubscription(@CurrentUser() user: NonNullable<RequestWithContext['user']>) {
    const active = await this.prisma.client.subscriptionEntitlement.findFirst({
      where: { userId: user.userId, status: 'active', expiresAt: { gt: new Date() } },
      orderBy: { expiresAt: 'desc' },
    });
    return { data: active };
  }

  // --- INR / NPR Payment Order Creation (Idempotent, Server-Authoritative) ---
  @Post('payments/orders')
  @Realms('customer')
  async createPaymentOrder(
    @CurrentUser() user: NonNullable<RequestWithContext['user']>,
    @Body(new ZodValidationPipe(createOrderSchema)) body: z.infer<typeof createOrderSchema>,
  ) {
    const isIndia = body.currency === 'INR';
    if (isIndia && !['razorpay', 'cashfree'].includes(body.provider)) {
      throw new BadRequestException({ code: ErrorCode.VALIDATION_ERROR, message: 'INR requires Razorpay or Cashfree' });
    }
    if (!isIndia && !['esewa', 'khalti'].includes(body.provider)) {
      throw new BadRequestException({ code: ErrorCode.VALIDATION_ERROR, message: 'NPR requires eSewa or Khalti' });
    }

    const existing = await this.prisma.client.paymentOrder.findUnique({
      where: { idempotencyKey: body.idempotencyKey },
    });
    if (existing) return { data: existing, deduplicated: true };

    // Authoritative server-side price lookup (never trust client amount)
    let amountMinor = 0;
    if (body.productType === 'subscription') {
      const plan = await this.prisma.client.subscriptionPlan.findUnique({ where: { code: body.productRef } });
      if (!plan) throw new NotFoundException({ code: ErrorCode.NOT_FOUND, message: 'Subscription plan not found' });
      amountMinor = isIndia ? plan.priceInrPaisa : plan.priceNprPaisa;
    }

    const order = await this.prisma.client.paymentOrder.create({
      data: {
        userId: user.userId,
        productType: body.productType,
        productRef: body.productRef,
        provider: body.provider,
        currency: body.currency,
        amountMinor,
        idempotencyKey: body.idempotencyKey,
        status: 'pending',
      },
    });
    return {
      data: order,
      providerReady: false,
      note: 'Merchant KYC & live gateway credentials required before live payment capture.',
    };
  }

  // --- Custom Advertiser Campaigns (Isolated Advertiser Realm) ---
  @Post('advertiser/campaigns')
  @Realms('advertiser')
  async createCampaign(
    @CurrentUser() user: NonNullable<RequestWithContext['user']>,
    @Body(new ZodValidationPipe(createCampaignSchema)) body: z.infer<typeof createCampaignSchema>,
  ) {
    const adv = await this.prisma.client.advertiserAccount.findUnique({ where: { userId: user.userId } });
    if (!adv) throw new ForbiddenException({ code: ErrorCode.FORBIDDEN, message: 'Advertiser account required' });
    const campaign = await this.prisma.client.adCampaign.create({
      data: {
        advertiserId: adv.id,
        title: body.title,
        description: body.description,
        placement: body.placement,
        countryCode: body.countryCode,
        category: body.category,
        targetUrl: body.targetUrl ?? null,
        status: 'submitted',
      },
    });
    return { data: campaign };
  }

  @Get('advertiser/campaigns')
  @Realms('advertiser')
  async listOwnCampaigns(@CurrentUser() user: NonNullable<RequestWithContext['user']>) {
    const adv = await this.prisma.client.advertiserAccount.findUnique({ where: { userId: user.userId } });
    if (!adv) return { data: [] };
    const rows = await this.prisma.client.adCampaign.findMany({
      where: { advertiserId: adv.id },
      orderBy: { createdAt: 'desc' },
    });
    return { data: rows };
  }

  @Post('ads/:campaignId/events')
  @Realms('customer')
  @HttpCode(HttpStatus.OK)
  async trackAdEvent(
    @Param('campaignId') campaignId: string,
    @Body(new ZodValidationPipe(adEventSchema)) body: z.infer<typeof adEventSchema>,
  ) {
    const existing = await this.prisma.client.adEvent.findUnique({ where: { eventKey: body.eventKey } });
    if (existing) return { data: { recorded: false, deduplicated: true } };
    const campaign = await this.prisma.client.adCampaign.findUnique({ where: { id: campaignId } });
    if (!campaign || campaign.status !== 'active') {
      throw new NotFoundException({ code: ErrorCode.NOT_FOUND, message: 'Active campaign not found' });
    }
    await this.prisma.client.$transaction(async (tx) => {
      await tx.adEvent.create({ data: { campaignId, eventType: body.eventType, eventKey: body.eventKey } });
      await tx.adCampaign.update({
        where: { id: campaignId },
        data: body.eventType === 'impression' ? { impressions: { increment: 1 } } : { clicks: { increment: 1 } },
      });
    });
    return { data: { recorded: true, deduplicated: false } };
  }

  // --- Google AdMob Rewarded Ad-Free Reels Sessions ---
  @Post('rewards/sessions')
  @Realms('customer')
  async startRewardSession(
    @CurrentUser() user: NonNullable<RequestWithContext['user']>,
    @Body(new ZodValidationPipe(rewardSessionSchema)) body: z.infer<typeof rewardSessionSchema>,
  ) {
    const tier = REWARD_TIERS[body.tierId];
    const session = await this.prisma.client.admobRewardSession.create({
      data: {
        userId: user.userId,
        tierId: body.tierId,
        requiredAds: tier.requiredAds,
        durationMinutes: tier.durationMinutes,
        status: 'in_progress',
      },
    });
    return {
      data: session,
      ssvCustomData: `${session.id}:${crypto.randomBytes(6).toString('hex')}`,
    };
  }

  @Get('rewards/entitlements/me')
  @Realms('customer')
  async myAdFreeEntitlement(@CurrentUser() user: NonNullable<RequestWithContext['user']>) {
    const active = await this.prisma.client.adFreeReelsEntitlement.findFirst({
      where: { userId: user.userId, expiresAt: { gt: new Date() } },
      orderBy: { expiresAt: 'desc' },
    });
    return { data: active };
  }

  // --- Admin Campaign Approval & Separated INR/NPR Revenue Ledger ---
  @Get('admin/campaigns')
  @Realms('admin')
  @RequireMfa()
  @AdminRoles('super_admin', 'moderator', 'finance_ops')
  async adminListCampaigns(@Query('status') status?: string) {
    const rows = await this.prisma.client.adCampaign.findMany({
      where: status ? { status } : undefined,
      orderBy: { createdAt: 'desc' },
      take: 50,
    });
    return { data: rows };
  }

  @Patch('admin/campaigns/:id/status')
  @Realms('admin')
  @RequireMfa()
  @AdminRoles('super_admin', 'moderator')
  async adminUpdateCampaignStatus(
    @Param('id') id: string,
    @Body(
      new ZodValidationPipe(
        z.object({ status: z.enum(['approved', 'rejected', 'active', 'paused', 'completed']) }),
      ),
    )
    body: { status: string },
  ) {
    const existing = await this.prisma.client.adCampaign.findUnique({ where: { id } });
    if (!existing) throw new ConflictException({ code: ErrorCode.NOT_FOUND, message: 'Campaign not found' });
    const updated = await this.prisma.client.adCampaign.update({
      where: { id },
      data: { status: body.status },
    });
    return { data: updated };
  }

  @Get('admin/finance/summary')
  @Realms('admin')
  @RequireMfa()
  @AdminRoles('super_admin', 'finance_ops')
  async financeSummary() {
    const [inr, npr] = await Promise.all([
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
      data: {
        INR: { totalMinorPaisa: inr._sum.amountMinor ?? 0, count: inr._count },
        NPR: { totalMinorPaisa: npr._sum.amountMinor ?? 0, count: npr._count },
      },
    };
  }
}

@Module({ controllers: [MonetizationController] })
export class MonetizationModule {}

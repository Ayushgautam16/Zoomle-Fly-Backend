import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  Headers,
  HttpCode,
  HttpStatus,
  Inject,
  Module,
  NotFoundException,
  Param,
  Patch,
  Post,
  Put,
  Query,
  Req,
  ServiceUnavailableException,
} from '@nestjs/common';
import type { Prisma } from '@zoomle/database';
import crypto from 'node:crypto';
import { z } from 'zod';
import { ErrorCode } from '@zoomle/contracts';
import {
  assertMinorUnitAmount,
  isGatewayAllowedForCurrency,
  verifyPaymentWebhook,
  type PaymentGateway,
  type SupportedCurrency,
} from '@zoomle/providers';
import { AdminRoles, CurrentUser, Public, Realms, RequireMfa } from '../../common/auth.guards.js';
import type { RequestWithContext } from '../../common/correlation.middleware.js';
import { ZodValidationPipe } from '../../common/zod-validation.pipe.js';
import { PrismaService } from '../../infra/infra.module.js';
import { AuditModule, AuditService } from '../audit/audit.module.js';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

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
  mediaAssetId: z.string().uuid().optional(),
});

const updateCampaignSchema = z.object({
  title: z.string().trim().min(2).max(140).optional(),
  description: z.string().trim().min(5).max(1000).optional(),
  placement: z.enum(['feed', 'reels', 'banner', 'video']).optional(),
  countryCode: z.enum(['NP', 'IN']).optional(),
  category: z.string().trim().max(40).optional(),
  targetUrl: z.string().trim().url().max(300).nullable().optional(),
  status: z.enum(['draft', 'submitted', 'paused']).optional(),
});

const adEventSchema = z.object({
  eventType: z.enum(['impression', 'click']),
  eventKey: z.string().trim().min(8).max(160),
});

const rewardSessionSchema = z.object({
  tierId: z.enum(['basic', 'standard', 'premium_reward']),
});

const admobConfigSchema = z.object({
  globalKillSwitch: z.boolean().default(false),
  homeFeedAdsEnabled: z.boolean().default(true),
  homeFeedPositions: z.array(z.number().int().min(1).max(50)).min(1).max(10).default([5, 10]),
  reelsAdsEnabled: z.boolean().default(true),
  reelsInterstitialSeconds: z.number().int().min(60).max(900).default(210),
  bannersEnabled: z.boolean().default(true),
  rewardedAdsEnabled: z.boolean().default(true),
  bannerScreens: z.array(z.string().max(40)).default(['home', 'explore', 'videos', 'communities']),
  rewardedTiers: z
    .array(
      z.object({
        id: z.enum(['basic', 'standard', 'premium_reward']),
        name: z.string().min(1).max(60),
        requiredAds: z.number().int().min(1).max(20),
        durationMinutes: z.number().int().min(1).max(120),
      }),
    )
    .min(1)
    .max(5),
  dailyAdFreeCapMinutes: z.number().int().min(10).max(360).default(120),
  androidAppId: z.string().max(120).optional(),
  iosAppId: z.string().max(120).optional(),
});

const DEFAULT_ADMOB_CONFIG = {
  globalKillSwitch: false,
  homeFeedAdsEnabled: true,
  homeFeedPositions: [5, 10],
  reelsAdsEnabled: true,
  reelsInterstitialSeconds: 210,
  bannersEnabled: true,
  rewardedAdsEnabled: true,
  bannerScreens: ['home', 'explore', 'videos', 'communities'],
  rewardedTiers: [
    { id: 'basic' as const, name: 'Basic (Pending Approval)', requiredAds: 2, durationMinutes: 10 },
    { id: 'standard' as const, name: 'Standard (Pending Approval)', requiredAds: 3, durationMinutes: 20 },
    { id: 'premium_reward' as const, name: 'Premium Reward (Pending Approval)', requiredAds: 5, durationMinutes: 30 },
  ],
  dailyAdFreeCapMinutes: 120,
};

let googleKeysCache: { keys: Map<string, string>; fetchedAt: number } | null = null;

async function fetchGoogleAdmobVerifierKey(keyId: string): Promise<string | null> {
  // Optional test-only injected public key (never usable in production)
  if (process.env.NODE_ENV !== 'production' && process.env.ADMOB_SSV_TEST_PUBLIC_KEY_PEM && keyId === 'test-key-1') {
    return process.env.ADMOB_SSV_TEST_PUBLIC_KEY_PEM.replace(/\\n/g, '\n');
  }
  const now = Date.now();
  if (!googleKeysCache || now - googleKeysCache.fetchedAt > 3_600_000) {
    const res = await fetch('https://gstatic.com/admob/reward/verifier-keys.json');
    if (!res.ok) return null;
    const json = (await res.json()) as { keys?: Array<{ keyId: number | string; pem: string }> };
    const map = new Map<string, string>();
    for (const k of json.keys ?? []) {
      map.set(String(k.keyId), k.pem);
    }
    googleKeysCache = { keys: map, fetchedAt: now };
  }
  return googleKeysCache.keys.get(keyId) ?? null;
}

@Controller()
export class MonetizationController {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {}

  private async loadAdmobConfig() {
    const row = await this.prisma.client.systemSetting.findUnique({ where: { key: 'admob.config' } });
    return {
      ...DEFAULT_ADMOB_CONFIG,
      ...((row?.value as Record<string, unknown> | null) ?? {}),
    };
  }

  // --- Public Ads Config & Custom Campaign Serving ---
  @Get('ads/config')
  @Public()
  async publicAdsConfig() {
    const cfg = await this.loadAdmobConfig();
    return {
      data: {
        ...cfg,
        liveAdMobEnabled: process.env.ADMOB_LIVE_ENABLED === 'true',
        mode: process.env.ADMOB_LIVE_ENABLED === 'true' ? 'live' : 'test_only',
        rewardRuleStatus: 'pending_written_client_approval',
      },
    };
  }

  @Get('ads/custom/serve')
  @Public()
  async serveCustomAd(@Query('placement') placement = 'feed', @Query('countryCode') countryCode?: string) {
    const rows = await this.prisma.client.adCampaign.findMany({
      where: {
        status: 'active',
        placement,
        ...(countryCode === 'IN' || countryCode === 'NP' ? { countryCode } : {}),
      },
      orderBy: { createdAt: 'desc' },
      take: 10,
      select: {
        id: true,
        title: true,
        description: true,
        placement: true,
        countryCode: true,
        category: true,
        targetUrl: true,
        mediaAssetId: true,
      },
    });
    return {
      data: rows.map((c) => ({
        ...c,
        isSponsored: true,
        mediaUrl: c.mediaAssetId ? `/api/v1/media/${c.mediaAssetId}` : null,
      })),
    };
  }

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

  // --- INR / NPR Payment Order Creation (Idempotent, Server-Authoritative, BUG-005 Fixed) ---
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
    if (existing) {
      if (existing.userId !== user.userId) {
        throw new ForbiddenException({ code: ErrorCode.FORBIDDEN, message: 'Idempotency key belongs to another user' });
      }
      return { data: existing, deduplicated: true };
    }

    // Authoritative server-side price lookup (NEVER trust client amount & NEVER allow 0-priced paid orders)
    let amountMinor = 0;
    if (body.productType === 'subscription') {
      const plan = await this.prisma.client.subscriptionPlan.findUnique({ where: { code: body.productRef } });
      if (!plan) throw new NotFoundException({ code: ErrorCode.NOT_FOUND, message: 'Subscription plan not found' });
      amountMinor = isIndia ? plan.priceInrPaisa : plan.priceNprPaisa;
    } else {
      const pkgSetting = await this.prisma.client.systemSetting.findUnique({ where: { key: 'ads.packages' } });
      const packages = (pkgSetting?.value ?? {}) as Record<string, { priceInrPaisa?: number; priceNprPaisa?: number }>;
      const pkg = packages[body.productRef];
      if (!pkg) {
        throw new BadRequestException({
          code: ErrorCode.VALIDATION_ERROR,
          message: 'Approved ad campaign package pricing is required before creating a payment order.',
        });
      }
      amountMinor = isIndia ? Number(pkg.priceInrPaisa ?? 0) : Number(pkg.priceNprPaisa ?? 0);
    }

    if (!Number.isFinite(amountMinor) || amountMinor <= 0) {
      throw new BadRequestException({
        code: ErrorCode.VALIDATION_ERROR,
        message: 'Payable amount must be greater than zero from server-side catalog.',
      });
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

  @Get('payments/orders/me')
  @Realms('customer')
  async myOrders(@CurrentUser() user: NonNullable<RequestWithContext['user']>) {
    const rows = await this.prisma.client.paymentOrder.findMany({
      where: { userId: user.userId },
      orderBy: { createdAt: 'desc' },
      take: 40,
    });
    return { data: rows };
  }

  @Post('payments/webhooks/:gateway')
  @Public()
  @HttpCode(HttpStatus.OK)
  async paymentWebhook(
    @Param('gateway') gatewayRaw: string,
    @Headers('x-webhook-signature') sigHeader: string | undefined,
    @Headers('x-razorpay-signature') rzpSig: string | undefined,
    @Req() req: RequestWithContext & { rawBody?: Buffer },
    @Body() body: Record<string, unknown>,
  ) {
    const allowed: PaymentGateway[] = ['razorpay', 'cashfree', 'esewa', 'khalti'];
    if (!allowed.includes(gatewayRaw as PaymentGateway)) {
      throw new BadRequestException({ code: ErrorCode.VALIDATION_ERROR, message: 'Unsupported payment gateway' });
    }
    const gateway = gatewayRaw as PaymentGateway;
    const rawBody: string | Buffer = req.rawBody ?? JSON.stringify(body ?? {});
    const providedSig = sigHeader ?? rzpSig;
    const check = verifyPaymentWebhook(gateway, rawBody, providedSig);
    if (!check.configured) {
      throw new ServiceUnavailableException({
        code: ErrorCode.SERVICE_UNAVAILABLE,
        message: `${gateway} webhook credentials are not configured in this environment.`,
      });
    }
    if (!check.valid) {
      throw new ForbiddenException({
        code: ErrorCode.FORBIDDEN,
        message: 'Invalid webhook signature',
      });
    }

    const webhookSchema = z.object({
      orderId: z.string().uuid(),
      providerTxnId: z.string().trim().min(4).max(160),
      currency: z.enum(['INR', 'NPR']),
      amountMinor: z.number().int().positive(),
      event: z.enum(['payment.captured', 'payment.failed', 'payment.refunded']),
    });
    const parsed = webhookSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException({
        code: ErrorCode.VALIDATION_ERROR,
        message: 'Malformed webhook event payload',
      });
    }
    const evt = parsed.data;
    assertMinorUnitAmount(evt.amountMinor, 'amountMinor');
    if (!isGatewayAllowedForCurrency(gateway, evt.currency as SupportedCurrency)) {
      throw new BadRequestException({
        code: ErrorCode.VALIDATION_ERROR,
        message: 'Gateway does not match transaction currency',
      });
    }

    const result = await this.prisma.client.$transaction(async (tx) => {
      const order = await tx.paymentOrder.findUnique({ where: { id: evt.orderId } });
      if (!order) throw new NotFoundException({ code: ErrorCode.NOT_FOUND, message: 'Order not found' });
      if (order.currency !== evt.currency || order.amountMinor !== evt.amountMinor || order.provider !== gateway) {
        throw new BadRequestException({
          code: ErrorCode.VALIDATION_ERROR,
          message: 'Webhook amount, currency, or provider mismatch',
        });
      }

      const existingTxn = await tx.financialTransaction.findUnique({
        where: { providerTxnId: evt.providerTxnId },
      });
      if (existingTxn) {
        return { deduplicated: true, orderId: order.id, status: order.status };
      }

      if (evt.event === 'payment.failed') {
        await tx.paymentOrder.update({ where: { id: order.id }, data: { status: 'failed' } });
        return { deduplicated: false, orderId: order.id, status: 'failed' };
      }

      const entryType = evt.event === 'payment.refunded' ? 'refund' : 'credit';
      const nextStatus = evt.event === 'payment.refunded' ? 'refunded' : 'paid';

      await tx.financialTransaction.create({
        data: {
          orderId: order.id,
          currency: order.currency,
          amountMinor: order.amountMinor,
          entryType,
          providerTxnId: evt.providerTxnId,
        },
      });
      await tx.paymentOrder.update({ where: { id: order.id }, data: { status: nextStatus } });

      if (evt.event === 'payment.captured' && order.productType === 'subscription') {
        const plan = await tx.subscriptionPlan.findUnique({ where: { code: order.productRef } });
        const durationDays = plan?.billingCycle === 'yearly' ? 365 : 30;
        const activeSub = await tx.subscriptionEntitlement.findFirst({
          where: { userId: order.userId, status: 'active', expiresAt: { gt: new Date() } },
          orderBy: { expiresAt: 'desc' },
        });
        const baseMs = activeSub ? activeSub.expiresAt.getTime() : Date.now();
        await tx.subscriptionEntitlement.create({
          data: {
            userId: order.userId,
            planCode: order.productRef,
            provider: gateway,
            providerPurchaseId: evt.providerTxnId,
            status: 'active',
            expiresAt: new Date(baseMs + durationDays * 86_400_000),
          },
        });
      }

      return { deduplicated: false, orderId: order.id, status: nextStatus };
    });

    return { data: result };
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
        mediaAssetId: body.mediaAssetId ?? null,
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

  @Patch('advertiser/campaigns/:id')
  @Realms('advertiser')
  async updateOwnCampaign(
    @CurrentUser() user: NonNullable<RequestWithContext['user']>,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(updateCampaignSchema)) body: z.infer<typeof updateCampaignSchema>,
  ) {
    if (!UUID_REGEX.test(id)) throw new BadRequestException({ code: ErrorCode.VALIDATION_ERROR, message: 'Invalid campaign ID' });
    const adv = await this.prisma.client.advertiserAccount.findUnique({ where: { userId: user.userId } });
    if (!adv) throw new ForbiddenException({ code: ErrorCode.FORBIDDEN, message: 'Advertiser account required' });
    const existing = await this.prisma.client.adCampaign.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException({ code: ErrorCode.NOT_FOUND, message: 'Campaign not found' });
    if (existing.advertiserId !== adv.id) {
      throw new ForbiddenException({ code: ErrorCode.FORBIDDEN, message: 'Cross-advertiser access denied' });
    }
    // Material edits require re-approval by admin
    const needsReapproval = body.title !== undefined || body.description !== undefined || body.targetUrl !== undefined;
    const updated = await this.prisma.client.adCampaign.update({
      where: { id },
      data: {
        ...(body.title !== undefined ? { title: body.title } : {}),
        ...(body.description !== undefined ? { description: body.description } : {}),
        ...(body.placement !== undefined ? { placement: body.placement } : {}),
        ...(body.countryCode !== undefined ? { countryCode: body.countryCode } : {}),
        ...(body.category !== undefined ? { category: body.category } : {}),
        ...(body.targetUrl !== undefined ? { targetUrl: body.targetUrl } : {}),
        ...(body.status !== undefined ? { status: body.status } : needsReapproval && existing.status === 'active' ? { status: 'submitted' } : {}),
      },
    });
    return { data: updated };
  }

  @Post('advertiser/campaigns/:id/pause')
  @Realms('advertiser')
  @HttpCode(HttpStatus.OK)
  async pauseOwnCampaign(
    @CurrentUser() user: NonNullable<RequestWithContext['user']>,
    @Param('id') id: string,
  ) {
    if (!UUID_REGEX.test(id)) throw new BadRequestException({ code: ErrorCode.VALIDATION_ERROR, message: 'Invalid campaign ID' });
    const adv = await this.prisma.client.advertiserAccount.findUnique({ where: { userId: user.userId } });
    if (!adv) throw new ForbiddenException({ code: ErrorCode.FORBIDDEN, message: 'Advertiser account required' });
    const existing = await this.prisma.client.adCampaign.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException({ code: ErrorCode.NOT_FOUND, message: 'Campaign not found' });
    if (existing.advertiserId !== adv.id) throw new ForbiddenException({ code: ErrorCode.FORBIDDEN, message: 'Cross-advertiser access denied' });
    const updated = await this.prisma.client.adCampaign.update({ where: { id }, data: { status: 'paused' } });
    return { data: updated };
  }

  @Post('advertiser/campaigns/:id/submit')
  @Realms('advertiser')
  @HttpCode(HttpStatus.OK)
  async submitOwnCampaign(
    @CurrentUser() user: NonNullable<RequestWithContext['user']>,
    @Param('id') id: string,
  ) {
    if (!UUID_REGEX.test(id)) throw new BadRequestException({ code: ErrorCode.VALIDATION_ERROR, message: 'Invalid campaign ID' });
    const adv = await this.prisma.client.advertiserAccount.findUnique({ where: { userId: user.userId } });
    if (!adv) throw new ForbiddenException({ code: ErrorCode.FORBIDDEN, message: 'Advertiser account required' });
    const existing = await this.prisma.client.adCampaign.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException({ code: ErrorCode.NOT_FOUND, message: 'Campaign not found' });
    if (existing.advertiserId !== adv.id) throw new ForbiddenException({ code: ErrorCode.FORBIDDEN, message: 'Cross-advertiser access denied' });
    const updated = await this.prisma.client.adCampaign.update({ where: { id }, data: { status: 'submitted' } });
    return { data: updated };
  }

  @Delete('advertiser/campaigns/:id')
  @Realms('advertiser')
  @HttpCode(HttpStatus.OK)
  async deleteOwnCampaign(
    @CurrentUser() user: NonNullable<RequestWithContext['user']>,
    @Param('id') id: string,
  ) {
    if (!UUID_REGEX.test(id)) throw new BadRequestException({ code: ErrorCode.VALIDATION_ERROR, message: 'Invalid campaign ID' });
    const adv = await this.prisma.client.advertiserAccount.findUnique({ where: { userId: user.userId } });
    if (!adv) throw new ForbiddenException({ code: ErrorCode.FORBIDDEN, message: 'Advertiser account required' });
    const existing = await this.prisma.client.adCampaign.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException({ code: ErrorCode.NOT_FOUND, message: 'Campaign not found' });
    if (existing.advertiserId !== adv.id) throw new ForbiddenException({ code: ErrorCode.FORBIDDEN, message: 'Cross-advertiser access denied' });
    await this.prisma.client.adCampaign.delete({ where: { id } });
    return { data: { deleted: true, id } };
  }

  @Get('advertiser/campaigns/:id/analytics')
  @Realms('advertiser')
  async ownCampaignAnalytics(
    @CurrentUser() user: NonNullable<RequestWithContext['user']>,
    @Param('id') id: string,
  ) {
    if (!UUID_REGEX.test(id)) throw new BadRequestException({ code: ErrorCode.VALIDATION_ERROR, message: 'Invalid campaign ID' });
    const adv = await this.prisma.client.advertiserAccount.findUnique({ where: { userId: user.userId } });
    if (!adv) throw new ForbiddenException({ code: ErrorCode.FORBIDDEN, message: 'Advertiser account required' });
    const campaign = await this.prisma.client.adCampaign.findUnique({ where: { id } });
    if (!campaign) throw new NotFoundException({ code: ErrorCode.NOT_FOUND, message: 'Campaign not found' });
    if (campaign.advertiserId !== adv.id) {
      throw new ForbiddenException({ code: ErrorCode.FORBIDDEN, message: 'Cross-advertiser access denied' });
    }
    const ctr = campaign.impressions > 0 ? +((campaign.clicks / campaign.impressions) * 100).toFixed(2) : 0;
    return {
      data: {
        campaignId: campaign.id,
        title: campaign.title,
        status: campaign.status,
        impressions: campaign.impressions,
        clicks: campaign.clicks,
        ctrPercent: ctr,
      },
    };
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

  // --- Google AdMob Rewarded Ad-Free Reels Sessions + ECDSA SSV Callback (BUG-006 Fixed) ---
  @Post('rewards/sessions')
  @Realms('customer')
  async startRewardSession(
    @CurrentUser() user: NonNullable<RequestWithContext['user']>,
    @Body(new ZodValidationPipe(rewardSessionSchema)) body: z.infer<typeof rewardSessionSchema>,
  ) {
    const cfg = await this.loadAdmobConfig();
    const tiers = cfg.rewardedTiers as Array<{ id: string; requiredAds: number; durationMinutes: number }>;
    const tier = tiers.find((t) => t.id === body.tierId) ?? DEFAULT_ADMOB_CONFIG.rewardedTiers[0]!;
    const session = await this.prisma.client.admobRewardSession.create({
      data: {
        userId: user.userId,
        tierId: tier.id,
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
    const [active, sessions] = await Promise.all([
      this.prisma.client.adFreeReelsEntitlement.findFirst({
        where: { userId: user.userId, expiresAt: { gt: new Date() } },
        orderBy: { expiresAt: 'desc' },
      }),
      this.prisma.client.admobRewardSession.findMany({
        where: { userId: user.userId },
        orderBy: { createdAt: 'desc' },
        take: 10,
      }),
    ]);
    return { data: active, recentSessions: sessions };
  }

  @Get('admob/ssv/callback')
  @Public()
  async admobSsvCallback(
    @Req() req: RequestWithContext,
    @Query('signature') signature?: string,
    @Query('key_id') keyId?: string,
    @Query('transaction_id') transactionId?: string,
    @Query('custom_data') customData?: string,
  ) {
    if (!signature || !keyId || !transactionId || !customData) {
      throw new BadRequestException({ code: ErrorCode.VALIDATION_ERROR, message: 'Missing required SSV callback parameters' });
    }
    const rawUrl = req.originalUrl ?? '';
    const qIdx = rawUrl.indexOf('?');
    const rawQuery = qIdx >= 0 ? rawUrl.slice(qIdx + 1) : '';
    const sigIdx = rawQuery.indexOf('&signature=');
    const sigStart = rawQuery.startsWith('signature=') ? 0 : sigIdx;
    if (sigStart < 0) {
      throw new BadRequestException({ code: ErrorCode.VALIDATION_ERROR, message: 'Malformed SSV query string' });
    }
    const messageToVerify = rawQuery.slice(0, sigStart);

    const pem = await fetchGoogleAdmobVerifierKey(keyId);
    if (!pem) {
      throw new ForbiddenException({ code: ErrorCode.FORBIDDEN, message: 'Unknown AdMob verifier key ID' });
    }
    const verifier = crypto.createVerify('SHA256');
    verifier.update(messageToVerify, 'utf8');
    verifier.end();
    const sigBuf = Buffer.from(signature, 'base64url');
    const valid = verifier.verify(pem, sigBuf);
    if (!valid) {
      throw new ForbiddenException({ code: ErrorCode.FORBIDDEN, message: 'Invalid AdMob SSV signature' });
    }

    const sessionId = customData.split(':')[0] ?? '';
    if (!UUID_REGEX.test(sessionId)) {
      throw new BadRequestException({ code: ErrorCode.VALIDATION_ERROR, message: 'Invalid reward session reference' });
    }

    const result = await this.prisma.client.$transaction(async (tx) => {
      const dup = await tx.admobRewardTransaction.findUnique({ where: { providerTransactionId: transactionId } });
      if (dup) return { deduplicated: true, granted: false };

      const session = await tx.admobRewardSession.findUnique({ where: { id: sessionId } });
      if (!session) throw new NotFoundException({ code: ErrorCode.NOT_FOUND, message: 'Reward session not found' });

      await tx.admobRewardTransaction.create({
        data: { sessionId: session.id, userId: session.userId, providerTransactionId: transactionId },
      });

      const updated = await tx.admobRewardSession.update({
        where: { id: session.id },
        data: {
          completedAds: { increment: 1 },
          status: session.completedAds + 1 >= session.requiredAds ? 'completed' : 'in_progress',
        },
      });

      let entitlement = null;
      if (updated.completedAds >= updated.requiredAds && session.status !== 'completed') {
        const currentActive = await tx.adFreeReelsEntitlement.findFirst({
          where: { userId: session.userId, expiresAt: { gt: new Date() } },
          orderBy: { expiresAt: 'desc' },
        });
        const baseTime = currentActive ? currentActive.expiresAt.getTime() : Date.now();
        entitlement = await tx.adFreeReelsEntitlement.create({
          data: {
            userId: session.userId,
            source: `admob_reward:${session.tierId}`,
            expiresAt: new Date(baseTime + session.durationMinutes * 60_000),
          },
        });
      }

      return { deduplicated: false, granted: Boolean(entitlement), completedAds: updated.completedAds, entitlement };
    });

    return { data: result };
  }

  // --- Super Admin Overview, Advertisers, Campaigns, All 18 AdMob Controls & Finance ---
  @Get('admin/dashboard/overview')
  @Realms('admin')
  @RequireMfa()
  @AdminRoles('super_admin', 'moderator', 'finance_ops', 'support_agent')
  async adminOverview() {
    const [
      usersCount,
      postsCount,
      openReports,
      pendingCampaigns,
      communitiesCount,
      coursesCount,
      eventsCount,
      challengesCount,
      activeAdFreeCount,
      inr,
      npr,
    ] = await Promise.all([
      this.prisma.client.user.count(),
      this.prisma.client.post.count({ where: { deletedAt: null } }),
      this.prisma.client.abuseReport.count({ where: { status: 'open' } }),
      this.prisma.client.adCampaign.count({ where: { status: 'submitted' } }),
      this.prisma.client.community.count(),
      this.prisma.client.course.count(),
      this.prisma.client.event.count(),
      this.prisma.client.challenge.count(),
      this.prisma.client.adFreeReelsEntitlement.count({ where: { expiresAt: { gt: new Date() } } }),
      this.prisma.client.financialTransaction.aggregate({ where: { currency: 'INR' }, _sum: { amountMinor: true }, _count: true }),
      this.prisma.client.financialTransaction.aggregate({ where: { currency: 'NPR' }, _sum: { amountMinor: true }, _count: true }),
    ]);
    return {
      data: {
        usersCount,
        postsCount,
        openReports,
        pendingCampaigns,
        communitiesCount,
        coursesCount,
        eventsCount,
        challengesCount,
        activeAdFreeCount,
        finance: {
          INR: { totalMinorPaisa: inr._sum.amountMinor ?? 0, count: inr._count },
          NPR: { totalMinorPaisa: npr._sum.amountMinor ?? 0, count: npr._count },
        },
      },
    };
  }

  @Get('admin/advertisers')
  @Realms('admin')
  @RequireMfa()
  @AdminRoles('super_admin', 'moderator', 'finance_ops')
  async adminListAdvertisers() {
    const rows = await this.prisma.client.advertiserAccount.findMany({
      orderBy: { createdAt: 'desc' },
      take: 50,
    });
    return { data: rows };
  }

  @Patch('admin/advertisers/:id/status')
  @Realms('admin')
  @RequireMfa()
  @AdminRoles('super_admin', 'moderator')
  async adminUpdateAdvertiserStatus(
    @Param('id') id: string,
    @Body(new ZodValidationPipe(z.object({ approvalStatus: z.enum(['approved', 'rejected', 'suspended']) })))
    body: { approvalStatus: string },
    @CurrentUser() actor: NonNullable<RequestWithContext['user']>,
    @Req() req: RequestWithContext,
  ) {
    if (!UUID_REGEX.test(id)) throw new BadRequestException({ code: ErrorCode.VALIDATION_ERROR, message: 'Invalid advertiser ID' });
    const existing = await this.prisma.client.advertiserAccount.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException({ code: ErrorCode.NOT_FOUND, message: 'Advertiser not found' });
    const updated = await this.prisma.client.advertiserAccount.update({
      where: { id },
      data: { approvalStatus: body.approvalStatus, approvedBy: actor.userId },
    });
    await this.audit.record({
      actorUserId: actor.userId,
      action: `admin.advertiser.${body.approvalStatus}`,
      targetType: 'advertiser_account',
      targetId: id,
      metadata: { approvalStatus: body.approvalStatus },
      ipInet: req.ip,
    });
    return { data: updated };
  }

  @Get('admin/admob/config')
  @Realms('admin')
  @RequireMfa()
  @AdminRoles('super_admin', 'finance_ops')
  async adminGetAdmobConfig() {
    return { data: await this.loadAdmobConfig() };
  }

  @Put('admin/admob/config')
  @Realms('admin')
  @RequireMfa()
  @AdminRoles('super_admin')
  async adminPutAdmobConfig(
    @Body(new ZodValidationPipe(admobConfigSchema)) body: z.infer<typeof admobConfigSchema>,
    @CurrentUser() actor: NonNullable<RequestWithContext['user']>,
    @Req() req: RequestWithContext,
  ) {
    const updated = await this.prisma.client.systemSetting.upsert({
      where: { key: 'admob.config' },
      create: {
        key: 'admob.config',
        value: body as unknown as Prisma.InputJsonValue,
        description: 'All 18 contractual Google AdMob controls',
        updatedBy: actor.userId,
      },
      update: {
        value: body as unknown as Prisma.InputJsonValue,
        updatedBy: actor.userId,
      },
    });
    await this.audit.record({
      actorUserId: actor.userId,
      action: 'admin.admob.config_updated',
      targetType: 'system_setting',
      targetId: 'admob.config',
      metadata: { globalKillSwitch: body.globalKillSwitch, reelsInterstitialSeconds: body.reelsInterstitialSeconds },
      ipInet: req.ip,
    });
    return { data: updated.value };
  }

  @Get('admin/admob/reporting')
  @Realms('admin')
  @RequireMfa()
  @AdminRoles('super_admin', 'finance_ops')
  async adminAdmobReporting(@Query('from') from?: string, @Query('to') to?: string) {
    const [sessionsTotal, completedSessions, txnsTotal, activePasses, customAgg] = await Promise.all([
      this.prisma.client.admobRewardSession.count(),
      this.prisma.client.admobRewardSession.count({ where: { status: 'completed' } }),
      this.prisma.client.admobRewardTransaction.count(),
      this.prisma.client.adFreeReelsEntitlement.findMany({
        where: { expiresAt: { gt: new Date() } },
        orderBy: { expiresAt: 'desc' },
        take: 50,
      }),
      this.prisma.client.adCampaign.aggregate({ _sum: { impressions: true, clicks: true } }),
    ]);
    return {
      data: {
        dataSource: 'local_db_uat_no_live_admob_reporting_api',
        dateRange: { from: from ?? null, to: to ?? null },
        platforms: {
          android: { impressions: 0, clicks: 0, estimatedRevenueUsd: 0, status: 'pending_admob_reporting_oauth' },
          ios: { impressions: 0, clicks: 0, estimatedRevenueUsd: 0, status: 'pending_admob_reporting_oauth' },
        },
        customCampaignTotals: {
          impressions: customAgg._sum.impressions ?? 0,
          clicks: customAgg._sum.clicks ?? 0,
        },
        rewarded: {
          sessionsTotal,
          completedSessions,
          verifiedTransactions: txnsTotal,
          activeAdFreeUsersCount: activePasses.length,
          activeAdFreePasses: activePasses,
        },
      },
    };
  }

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
    @CurrentUser() actor: NonNullable<RequestWithContext['user']>,
    @Req() req: RequestWithContext,
  ) {
    if (!UUID_REGEX.test(id)) throw new BadRequestException({ code: ErrorCode.VALIDATION_ERROR, message: 'Invalid campaign ID' });
    const existing = await this.prisma.client.adCampaign.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException({ code: ErrorCode.NOT_FOUND, message: 'Campaign not found' });
    const updated = await this.prisma.client.adCampaign.update({
      where: { id },
      data: { status: body.status },
    });
    await this.audit.record({
      actorUserId: actor.userId,
      action: `admin.campaign.${body.status}`,
      targetType: 'ad_campaign',
      targetId: id,
      metadata: { from: existing.status, to: body.status },
      ipInet: req.ip,
    });
    return { data: updated };
  }

  @Patch('admin/campaigns/:id')
  @Realms('admin')
  @RequireMfa()
  @AdminRoles('super_admin', 'moderator')
  async adminEditCampaign(
    @Param('id') id: string,
    @Body(new ZodValidationPipe(updateCampaignSchema.extend({ status: z.enum(['draft', 'submitted', 'approved', 'active', 'paused', 'rejected', 'completed']).optional() })))
    body: z.infer<typeof updateCampaignSchema> & { status?: string },
    @CurrentUser() actor: NonNullable<RequestWithContext['user']>,
    @Req() req: RequestWithContext,
  ) {
    if (!UUID_REGEX.test(id)) throw new BadRequestException({ code: ErrorCode.VALIDATION_ERROR, message: 'Invalid campaign ID' });
    const existing = await this.prisma.client.adCampaign.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException({ code: ErrorCode.NOT_FOUND, message: 'Campaign not found' });
    const updated = await this.prisma.client.adCampaign.update({
      where: { id },
      data: {
        ...(body.title !== undefined ? { title: body.title } : {}),
        ...(body.description !== undefined ? { description: body.description } : {}),
        ...(body.placement !== undefined ? { placement: body.placement } : {}),
        ...(body.countryCode !== undefined ? { countryCode: body.countryCode } : {}),
        ...(body.category !== undefined ? { category: body.category } : {}),
        ...(body.targetUrl !== undefined ? { targetUrl: body.targetUrl } : {}),
        ...(body.status !== undefined ? { status: body.status } : {}),
      },
    });
    await this.audit.record({
      actorUserId: actor.userId,
      action: 'admin.campaign.updated',
      targetType: 'ad_campaign',
      targetId: id,
      metadata: { fields: Object.keys(body) },
      ipInet: req.ip,
    });
    return { data: updated };
  }

  @Delete('admin/campaigns/:id')
  @Realms('admin')
  @RequireMfa()
  @AdminRoles('super_admin', 'moderator')
  async adminDeleteCampaign(
    @Param('id') id: string,
    @CurrentUser() actor: NonNullable<RequestWithContext['user']>,
    @Req() req: RequestWithContext,
  ) {
    if (!UUID_REGEX.test(id)) throw new BadRequestException({ code: ErrorCode.VALIDATION_ERROR, message: 'Invalid campaign ID' });
    const existing = await this.prisma.client.adCampaign.findUnique({ where: { id }, select: { id: true, title: true } });
    if (!existing) throw new NotFoundException({ code: ErrorCode.NOT_FOUND, message: 'Campaign not found' });
    await this.prisma.client.adCampaign.delete({ where: { id } });
    await this.audit.record({
      actorUserId: actor.userId,
      action: 'admin.campaign.deleted',
      targetType: 'ad_campaign',
      targetId: id,
      metadata: { title: existing.title },
      ipInet: req.ip,
    });
    return { data: { deleted: true, id } };
  }

  @Get('admin/finance/summary')
  @Realms('admin')
  @RequireMfa()
  @AdminRoles('super_admin', 'finance_ops')
  async financeSummary() {
    const [inr, npr, orders] = await Promise.all([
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
      this.prisma.client.paymentOrder.findMany({ orderBy: { createdAt: 'desc' }, take: 30 }),
    ]);
    return {
      data: {
        INR: { totalMinorPaisa: inr._sum.amountMinor ?? 0, count: inr._count },
        NPR: { totalMinorPaisa: npr._sum.amountMinor ?? 0, count: npr._count },
        recentOrders: orders,
      },
    };
  }
}

@Module({ imports: [AuditModule], controllers: [MonetizationController] })
export class MonetizationModule {}

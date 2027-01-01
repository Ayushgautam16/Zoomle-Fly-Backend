import 'reflect-metadata';
import crypto from 'node:crypto';
import { type INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AppModule } from '../../src/app.module.js';
import { correlationIdMiddleware } from '../../src/common/correlation.middleware.js';
import { GlobalExceptionFilter } from '../../src/common/global-exception.filter.js';
import { PrismaService } from '../../src/infra/infra.module.js';

function ensureLocalTestEnv() {
  process.env.NODE_ENV ??= 'test';
  process.env.APP_ENV ??= 'local';
  process.env.DATABASE_URL ??= 'postgresql://zoomle:zoomle_local_pass@127.0.0.1:5439/zoomle_dev?schema=public';
  process.env.REDIS_URL ??= 'redis://127.0.0.1:6379';
  process.env.OBJECT_STORAGE_ACCESS_KEY ??= 'zoomle_s3_test_key';
  process.env.OBJECT_STORAGE_SECRET_KEY ??= 'zoomle_s3_test_secret';
  delete process.env.SUPABASE_URL;
  delete process.env.SUPABASE_SERVICE_ROLE_KEY;
  for (const k of [
    'AUTH_CUSTOMER_ACCESS_SECRET',
    'AUTH_CUSTOMER_REFRESH_SECRET',
    'AUTH_ADMIN_ACCESS_SECRET',
    'AUTH_ADMIN_REFRESH_SECRET',
    'AUTH_ADVERTISER_ACCESS_SECRET',
    'AUTH_ADVERTISER_REFRESH_SECRET',
    'DATA_ENCRYPTION_KEY',
  ]) {
    process.env[k] ??= crypto.randomBytes(32).toString('hex');
  }
}

const TINY_PNG_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

describe('Zoomlefly V3.0 — Payments Webhook Idempotency, Media Lifecycle, Story Outbox & Notifications', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const runId = Date.now().toString(36);
  let token = '';
  let userId = '';

  beforeAll(async () => {
    ensureLocalTestEnv();
    const modRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = modRef.createNestApplication({ rawBody: true });
    app.setGlobalPrefix('api/v1');
    app.use(cookieParser());
    app.use(correlationIdMiddleware);
    app.useGlobalFilters(new GlobalExceptionFilter({ error: () => {} } as never));
    await app.init();

    prisma = modRef.get(PrismaService);

    const reg = await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({
        email: `v3_${runId}@example.com`,
        handle: `v3_${runId}`,
        displayName: 'V3 Test User',
        password: 'Password123',
        language: 'en',
      })
      .expect(201);
    token = reg.body.data.accessToken as string;
    userId = reg.body.data.user.id as string;
  });

  afterAll(async () => {
    delete process.env.RAZORPAY_WEBHOOK_SECRET;
    if (app) await app.close();
  });

  it('E2E-16 & E2E-17: webhook fails closed without secret, rejects bad HMAC, activates sub once, deduplicates repeat', async () => {
    // Ensure a paid INR monthly subscription plan exists locally
    const planCode = `v3_plan_${runId}`;
    await prisma.client.subscriptionPlan.upsert({
      where: { code: planCode },
      create: {
        code: planCode,
        name: 'V3 Test Monthly',
        billingCycle: 'monthly',
        priceInrPaisa: 19900,
        priceNprPaisa: 24000,
        isActive: true,
      },
      update: {},
    });

    const orderRes = await request(app.getHttpServer())
      .post('/api/v1/payments/orders')
      .set('Authorization', `Bearer ${token}`)
      .send({
        productType: 'subscription',
        productRef: planCode,
        currency: 'INR',
        provider: 'razorpay',
        idempotencyKey: `v3_idem_${runId}`,
      })
      .expect(201);

    const orderId = orderRes.body.data.id as string;
    const payload = {
      orderId,
      providerTxnId: `pay_v3_${runId}`,
      currency: 'INR',
      amountMinor: 19900,
      event: 'payment.captured',
    };

    // 1. Missing secret -> 503 fail closed
    delete process.env.RAZORPAY_WEBHOOK_SECRET;
    await request(app.getHttpServer())
      .post('/api/v1/payments/webhooks/razorpay')
      .send(payload)
      .expect(503);

    // 2. Bad signature -> 403
    const secret = 'rzp_whsec_local_v3_test_key_999';
    process.env.RAZORPAY_WEBHOOK_SECRET = secret;
    await request(app.getHttpServer())
      .post('/api/v1/payments/webhooks/razorpay')
      .set('X-Webhook-Signature', '0'.repeat(64))
      .send(payload)
      .expect(403);

    // 3. Valid HMAC -> 200 & activates entitlement + immutable ledger
    const raw = JSON.stringify(payload);
    const sig = crypto.createHmac('sha256', secret).update(raw).digest('hex');
    const ok1 = await request(app.getHttpServer())
      .post('/api/v1/payments/webhooks/razorpay')
      .set('Content-Type', 'application/json')
      .set('X-Webhook-Signature', sig)
      .send(raw)
      .expect(200);
    expect(ok1.body.data.deduplicated).toBe(false);
    expect(ok1.body.data.status).toBe('paid');

    // 4. Duplicate webhook -> 200 deduplicated=true, STILL exactly 1 ledger row & 1 entitlement
    const ok2 = await request(app.getHttpServer())
      .post('/api/v1/payments/webhooks/razorpay')
      .set('Content-Type', 'application/json')
      .set('X-Webhook-Signature', sig)
      .send(raw)
      .expect(200);
    expect(ok2.body.data.deduplicated).toBe(true);

    const [txns, subs] = await Promise.all([
      prisma.client.financialTransaction.count({ where: { orderId } }),
      prisma.client.subscriptionEntitlement.count({ where: { userId, planCode } }),
    ]);
    expect(txns).toBe(1);
    expect(subs).toBe(1);
  });

  it('Media upload, Story delete emits outbox cleanup event, and referenced media deletion is blocked', async () => {
    const up = await request(app.getHttpServer())
      .post('/api/v1/media/upload')
      .set('Authorization', `Bearer ${token}`)
      .send({
        filename: 'tiny.png',
        contentType: 'image/png',
        dataBase64: TINY_PNG_BASE64,
        visibility: 'public',
      })
      .expect(201);
    const mediaId = up.body.data.id as string;

    const story = await request(app.getHttpServer())
      .post('/api/v1/stories')
      .set('Authorization', `Bearer ${token}`)
      .send({ mediaAssetId: mediaId, caption: 'V3 outbox test', visibility: 'public' })
      .expect(201);
    const storyId = story.body.data.id as string;

    // While attached to active story -> DELETE /media/:id MUST reject (400 CONFLICT)
    await request(app.getHttpServer())
      .delete(`/api/v1/media/${mediaId}`)
      .set('Authorization', `Bearer ${token}`)
      .expect(400);

    // Delete story -> emits story.media_cleanup outbox event
    await request(app.getHttpServer())
      .delete(`/api/v1/stories/${storyId}`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);

    const outbox = await prisma.client.outboxEvent.findFirst({
      where: { aggregateType: 'story', aggregateId: storyId, eventType: 'story.media_cleanup' },
    });
    expect(outbox).toBeTruthy();

    // Now unreferenced -> DELETE /media/:id succeeds
    await request(app.getHttpServer())
      .delete(`/api/v1/media/${mediaId}`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
  });

  it('Notifications unread-count & delete work end-to-end', async () => {
    const n = await prisma.client.notification.create({
      data: {
        recipientId: userId,
        actorId: userId,
        type: 'like',
        entityType: 'post',
        entityId: crypto.randomUUID(),
      },
    });
    const cnt = await request(app.getHttpServer())
      .get('/api/v1/notifications/unread-count')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(cnt.body.data.unreadCount).toBeGreaterThanOrEqual(1);

    await request(app.getHttpServer())
      .delete(`/api/v1/notifications/${n.id}`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
  });
});

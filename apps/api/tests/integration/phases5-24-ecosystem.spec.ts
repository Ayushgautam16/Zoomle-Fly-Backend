import 'reflect-metadata';
import crypto from 'node:crypto';
import { type INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { getConfig } from '@zoomle/config';
import { computeTotpCode, encryptSecret, generateTotpSecret, hashPassword } from '@zoomle/security';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AppModule } from '../../src/app.module.js';
import { correlationIdMiddleware } from '../../src/common/correlation.middleware.js';
import { GlobalExceptionFilter } from '../../src/common/global-exception.filter.js';
import { PrismaService } from '../../src/infra/infra.module.js';

function ensureTestEnv() {
  process.env.NODE_ENV ??= 'test';
  process.env.DATABASE_URL ??= 'postgresql://zoomle:zoomle_local_pass@localhost:5439/zoomle_dev?schema=public';
  process.env.REDIS_URL ??= 'redis://localhost:6379';
  process.env.OBJECT_STORAGE_ACCESS_KEY ??= 'zoomle_s3_test_key';
  process.env.OBJECT_STORAGE_SECRET_KEY ??= 'zoomle_s3_test_secret';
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

describe('Phases 5-17 Complete Ecosystem Integration', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const runId = Date.now().toString(36);
  let u1Token = '';
  let u1Id = '';
  let u2Token = '';
  let u2Id = '';
  let adminCookies: string[] = [];
  let adminCsrf = '';
  let advCookies: string[] = [];
  let advCsrf = '';

  beforeAll(async () => {
    ensureTestEnv();
    const modRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = modRef.createNestApplication();
    const config = getConfig();
    app.setGlobalPrefix('api/v1');
    app.use(cookieParser());
    app.use(correlationIdMiddleware);
    app.useGlobalFilters(new GlobalExceptionFilter({ error: () => {} } as never));
    app.enableCors({ origin: config.corsOriginList, credentials: true });
    await app.init();
    prisma = modRef.get(PrismaService);

    const r1 = await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({ email: `eco1_${runId}@example.com`, handle: `eco1_${runId}`, displayName: 'Eco One', password: 'Password123' })
      .expect(201);
    u1Token = r1.body.data.accessToken;
    u1Id = r1.body.data.user.id;

    const r2 = await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({ email: `eco2_${runId}@example.com`, handle: `eco2_${runId}`, displayName: 'Eco Two', password: 'Password123' })
      .expect(201);
    u2Token = r2.body.data.accessToken;
    u2Id = r2.body.data.user.id;

    // Seed Admin + verify MFA
    const totpSecret = generateTotpSecret();
    await prisma.client.user.create({
      data: {
        email: `ecoadm_${runId}@example.com`,
        passwordHash: await hashPassword('AdminPass!2026'),
        role: 'admin_staff',
        profile: { create: { handle: `ecoadm_${runId}`, displayName: 'Eco Admin' } },
        adminUser: {
          create: {
            adminRole: 'super_admin',
            totpSecretEnc: encryptSecret(totpSecret, config.DATA_ENCRYPTION_KEY),
            mfaEnabled: true,
            isActive: true,
          },
        },
      },
    });
    const admLogin = await request(app.getHttpServer())
      .post('/api/v1/admin/auth/login')
      .send({ identifier: `ecoadm_${runId}@example.com`, password: 'AdminPass!2026' })
      .expect(200);
    const admInitCookies = admLogin.headers['set-cookie'] as unknown as string[];
    adminCsrf = admLogin.body.data.csrfToken;
    const mfaRes = await request(app.getHttpServer())
      .post('/api/v1/admin/auth/mfa/verify')
      .set('Cookie', admInitCookies)
      .set('X-CSRF-Token', adminCsrf)
      .send({ code: computeTotpCode(totpSecret) })
      .expect(200);
    adminCookies = [
      ...(mfaRes.headers['set-cookie'] as unknown as string[]),
      ...admInitCookies.filter((c) => !c.startsWith('zf_adm_at=')),
    ];

    // Advertiser registration
    const advReg = await request(app.getHttpServer())
      .post('/api/v1/advertiser/auth/register')
      .send({
        email: `ecoadv_${runId}@example.com`,
        password: 'AdvPassword!2026',
        handle: `ecoadv_${runId}`,
        displayName: 'Pokhara Roasters',
        businessName: 'Pokhara Coffee Pvt Ltd',
        countryCode: 'NP',
      })
      .expect(201);
    advCookies = advReg.headers['set-cookie'] as unknown as string[];
    advCsrf = advReg.body.data.csrfToken;
  });

  afterAll(async () => {
    if (app) await app.close();
  });

  it('runs Stories, Channels, Reels/Videos, Watch History & 1-to-1 Messaging with Lock', async () => {
    const story = await request(app.getHttpServer())
      .post('/api/v1/stories')
      .set('Authorization', `Bearer ${u1Token}`)
      .send({ caption: 'Morning hike story' })
      .expect(201);
    await request(app.getHttpServer())
      .post(`/api/v1/stories/${story.body.data.id}/view`)
      .set('Authorization', `Bearer ${u2Token}`)
      .expect(200);

    const ch = await request(app.getHttpServer())
      .post('/api/v1/channels')
      .set('Authorization', `Bearer ${u1Token}`)
      .send({ handle: `ch_${runId}`, name: 'Travel Nepal' })
      .expect(201);
    const vid = await request(app.getHttpServer())
      .post('/api/v1/videos')
      .set('Authorization', `Bearer ${u1Token}`)
      .send({ channelId: ch.body.data.id, kind: 'reel', title: 'Lakeside Sunrise' })
      .expect(201);
    await request(app.getHttpServer())
      .post(`/api/v1/videos/${vid.body.data.id}/progress`)
      .set('Authorization', `Bearer ${u2Token}`)
      .send({ progressSeconds: 25 })
      .expect(200);
    const reels = await request(app.getHttpServer())
      .get('/api/v1/reels')
      .set('Authorization', `Bearer ${u2Token}`)
      .expect(200);
    expect(reels.body.adConfig.adMobEnabled).toBe(false);

    // 1-to-1 messaging + idempotency + lock PIN
    const conv = await request(app.getHttpServer())
      .post('/api/v1/messages/conversations')
      .set('Authorization', `Bearer ${u1Token}`)
      .send({ peerUserId: u2Id })
      .expect(201);
    const convId = conv.body.data.id;
    const msg1 = await request(app.getHttpServer())
      .post(`/api/v1/messages/conversations/${convId}`)
      .set('Authorization', `Bearer ${u1Token}`)
      .send({ body: 'Hello Bob!', clientMsgId: `m_${runId}` })
      .expect(201);
    const msgDup = await request(app.getHttpServer())
      .post(`/api/v1/messages/conversations/${convId}`)
      .set('Authorization', `Bearer ${u1Token}`)
      .send({ body: 'Hello Bob!', clientMsgId: `m_${runId}` })
      .expect(201);
    expect(msgDup.body.data.id).toBe(msg1.body.data.id);
    expect(msgDup.body.deduplicated).toBe(true);

    const lockRes = await request(app.getHttpServer())
      .post(`/api/v1/messages/conversations/${convId}/lock`)
      .set('Authorization', `Bearer ${u1Token}`)
      .send({ pin: '2468' })
      .expect(200);
    expect(lockRes.body.data.locked).toBe(true);

    // BUG-001 regression: locked conversation MUST refuse GET/POST without valid unlock token
    await request(app.getHttpServer())
      .get(`/api/v1/messages/conversations/${convId}`)
      .set('Authorization', `Bearer ${u1Token}`)
      .expect(403);
    await request(app.getHttpServer())
      .post(`/api/v1/messages/conversations/${convId}/lock`)
      .set('Authorization', `Bearer ${u1Token}`)
      .send({ pin: '9999' })
      .expect(403);

    await request(app.getHttpServer())
      .post(`/api/v1/messages/conversations/${convId}/unlock`)
      .set('Authorization', `Bearer ${u1Token}`)
      .send({ pin: '0000' })
      .expect(403);
    const unlockOk = await request(app.getHttpServer())
      .post(`/api/v1/messages/conversations/${convId}/unlock`)
      .set('Authorization', `Bearer ${u1Token}`)
      .send({ pin: '2468' })
      .expect(200);
    expect(unlockOk.body.data.unlockToken).toBeTruthy();

    // Valid unlock token allows owner read; other user cannot reuse u1's unlock token
    const unlockedList = await request(app.getHttpServer())
      .get(`/api/v1/messages/conversations/${convId}`)
      .set('Authorization', `Bearer ${u1Token}`)
      .set('x-chat-unlock-token', unlockOk.body.data.unlockToken)
      .expect(200);
    expect(unlockedList.body.data.length).toBeGreaterThanOrEqual(1);
    await request(app.getHttpServer())
      .get(`/api/v1/messages/conversations/${convId}`)
      .set('Authorization', `Bearer ${u2Token}`)
      .set('x-chat-unlock-token', unlockOk.body.data.unlockToken)
      .expect(403);
  });

  it('runs Communities, LMS, Events atomic capacity, Section 14A Quiz, Dalle AI 503 honesty, Ads & Finance', async () => {
    // Communities
    const comm = await request(app.getHttpServer())
      .post('/api/v1/communities')
      .set('Authorization', `Bearer ${u1Token}`)
      .send({ slug: `nepal-${runId}`, name: 'Nepal Devs', visibility: 'public' })
      .expect(201);
    await request(app.getHttpServer())
      .post(`/api/v1/communities/${comm.body.data.id}/join`)
      .set('Authorization', `Bearer ${u2Token}`)
      .expect(200);

    // LMS
    const course = await request(app.getHttpServer())
      .post('/api/v1/courses')
      .set('Authorization', `Bearer ${u1Token}`)
      .send({ title: 'Mobile Photography Basics' })
      .expect(201);
    const lesson = await request(app.getHttpServer())
      .post(`/api/v1/courses/${course.body.data.id}/lessons`)
      .set('Authorization', `Bearer ${u1Token}`)
      .send({ title: 'Rule of Thirds', contentType: 'text', body: 'Compose cleanly.' })
      .expect(201);
    await request(app.getHttpServer())
      .post(`/api/v1/courses/${course.body.data.id}/enroll`)
      .set('Authorization', `Bearer ${u2Token}`)
      .expect(200);
    const prog = await request(app.getHttpServer())
      .post(`/api/v1/courses/${course.body.data.id}/lessons/${lesson.body.data.id}/complete`)
      .set('Authorization', `Bearer ${u2Token}`)
      .expect(200);
    expect(prog.body.data.progressPct).toBe(100);

    // Events atomic capacity = 1 (u1 gets seat, u2 rejected with 409)
    const ev = await request(app.getHttpServer())
      .post('/api/v1/events')
      .set('Authorization', `Bearer ${u1Token}`)
      .send({
        title: 'Pokhara Meetup',
        venue: 'Lakeside',
        startsAt: new Date(Date.now() + 86_400_000).toISOString(),
        endsAt: new Date(Date.now() + 90_000_000).toISOString(),
        capacity: 1,
      })
      .expect(201);
    await request(app.getHttpServer())
      .post(`/api/v1/events/${ev.body.data.id}/register`)
      .set('Authorization', `Bearer ${u1Token}`)
      .expect(200);
    await request(app.getHttpServer())
      .post(`/api/v1/events/${ev.body.data.id}/register`)
      .set('Authorization', `Bearer ${u2Token}`)
      .expect(409);

    // Section 14A Quiz — answer key hidden before submit
    const ch = await request(app.getHttpServer())
      .post('/api/v1/admin/challenges')
      .set('Cookie', adminCookies)
      .set('X-CSRF-Token', adminCsrf)
      .send({
        kind: 'quiz',
        title: 'Nepal Trivia',
        maxAttempts: 1,
        questions: [{ prompt: 'Capital of Nepal?', options: ['Pokhara', 'Kathmandu'], correctOption: 'Kathmandu', points: 10 }],
      })
      .expect(201);
    const detail = await request(app.getHttpServer())
      .get(`/api/v1/challenges/${ch.body.data.id}`)
      .set('Authorization', `Bearer ${u1Token}`)
      .expect(200);
    expect(detail.body.data.questions[0].correctOption).toBeUndefined();
    const attempt = await request(app.getHttpServer())
      .post(`/api/v1/challenges/${ch.body.data.id}/submit`)
      .set('Authorization', `Bearer ${u1Token}`)
      .send({ answers: { [detail.body.data.questions[0].id]: 'Kathmandu' } })
      .expect(200);
    expect(attempt.body.data.score).toBe(10);

    // Dalle AI fails honestly with 503 when no provider key is set
    await request(app.getHttpServer())
      .post('/api/v1/ai/dalle/ask')
      .set('Authorization', `Bearer ${u1Token}`)
      .send({ prompt: 'Hello Dalle' })
      .expect(503);

    // Advertiser campaign -> Admin approve -> Deduplicated impression tracking
    const camp = await request(app.getHttpServer())
      .post('/api/v1/advertiser/campaigns')
      .set('Cookie', advCookies)
      .set('X-CSRF-Token', advCsrf)
      .send({ title: 'Roasters Promo', description: 'Fresh Pokhara beans', placement: 'feed', countryCode: 'NP' })
      .expect(201);
    await request(app.getHttpServer())
      .patch(`/api/v1/admin/campaigns/${camp.body.data.id}/status`)
      .set('Cookie', adminCookies)
      .set('X-CSRF-Token', adminCsrf)
      .send({ status: 'active' })
      .expect(200);
    const ev1 = await request(app.getHttpServer())
      .post(`/api/v1/ads/${camp.body.data.id}/events`)
      .set('Authorization', `Bearer ${u1Token}`)
      .send({ eventType: 'impression', eventKey: `imp_${runId}_1` })
      .expect(200);
    const evDup = await request(app.getHttpServer())
      .post(`/api/v1/ads/${camp.body.data.id}/events`)
      .set('Authorization', `Bearer ${u1Token}`)
      .send({ eventType: 'impression', eventKey: `imp_${runId}_1` })
      .expect(200);
    expect(ev1.body.data.recorded).toBe(true);
    expect(evDup.body.data.deduplicated).toBe(true);

    // Reward session created + ECDSA SSV verification + replay protection + entitlement activation (BUG-006)
    const { publicKey, privateKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
    process.env.ADMOB_SSV_TEST_PUBLIC_KEY_PEM = publicKey.export({ type: 'spki', format: 'pem' }).toString();

    const rs = await request(app.getHttpServer())
      .post('/api/v1/rewards/sessions')
      .set('Authorization', `Bearer ${u1Token}`)
      .send({ tierId: 'basic' })
      .expect(201);
    expect(rs.body.data.requiredAds).toBe(2);
    const customData = rs.body.ssvCustomData as string;

    const signSsv = (txnId: string) => {
      const qs = `ad_network=5450213213286189855&custom_data=${encodeURIComponent(customData)}&reward_amount=1&reward_item=ad_free&transaction_id=${txnId}`;
      const sig = crypto.createSign('SHA256').update(qs, 'utf8').sign(privateKey).toString('base64url');
      return `${qs}&signature=${encodeURIComponent(sig)}&key_id=test-key-1`;
    };

    // Tampered signature MUST fail with 403
    await request(app.getHttpServer())
      .get(`/api/v1/admob/ssv/callback?ad_network=5450213213286189855&custom_data=${encodeURIComponent(customData)}&transaction_id=tampered_${runId}&signature=ZmFrZQ&key_id=test-key-1`)
      .expect(403);

    // Ad 1 verified
    const ssv1 = await request(app.getHttpServer())
      .get(`/api/v1/admob/ssv/callback?${signSsv(`txn1_${runId}`)}`)
      .expect(200);
    expect(ssv1.body.data.granted).toBe(false);
    // Replay rejected as deduplicated
    const ssvDup = await request(app.getHttpServer())
      .get(`/api/v1/admob/ssv/callback?${signSsv(`txn1_${runId}`)}`)
      .expect(200);
    expect(ssvDup.body.data.deduplicated).toBe(true);
    // Ad 2 completes basic tier -> activates ad_free_reels_entitlements
    const ssv2 = await request(app.getHttpServer())
      .get(`/api/v1/admob/ssv/callback?${signSsv(`txn2_${runId}`)}`)
      .expect(200);
    expect(ssv2.body.data.granted).toBe(true);

    // BUG-005 regression: unpriced ad_campaign order MUST be rejected (never amountMinor=0)
    await request(app.getHttpServer())
      .post('/api/v1/payments/orders')
      .set('Authorization', `Bearer ${u1Token}`)
      .send({
        productType: 'ad_campaign',
        productRef: 'nonexistent_pkg',
        currency: 'NPR',
        provider: 'esewa',
        idempotencyKey: `idem_zero_${runId}`,
      })
      .expect(400);

    // Admin Overview & AdMob Controls + Dalle status/quota
    await request(app.getHttpServer()).get('/api/v1/admin/dashboard/overview').set('Cookie', adminCookies).expect(200);
    await request(app.getHttpServer()).get('/api/v1/admin/admob/reporting').set('Cookie', adminCookies).expect(200);
    await request(app.getHttpServer()).get('/api/v1/ai/dalle/status').set('Authorization', `Bearer ${u1Token}`).expect(200);
    await request(app.getHttpServer()).get('/api/v1/ai/dalle/quota').set('Authorization', `Bearer ${u1Token}`).expect(200);

    // Separated INR / NPR finance summary
    const fin = await request(app.getHttpServer())
      .get('/api/v1/admin/finance/summary')
      .set('Cookie', adminCookies)
      .expect(200);
    expect(fin.body.data.INR).toBeDefined();
    expect(fin.body.data.NPR).toBeDefined();
    expect(u1Id).toBeTruthy();
  });
});

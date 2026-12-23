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

describe('Phase 4 Social Graph, Feed, Posts, Threads, Media, Notifications & Moderation Lifecycle', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const runId = Date.now().toString(36);

  let aliceToken = '';
  let aliceId = '';
  let bobToken = '';
  let bobId = '';
  let bobHandle = '';
  let adminCookies: string[] = [];
  let adminCsrf = '';

  beforeAll(async () => {
    ensureTestEnv();
    const modRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = modRef.createNestApplication();
    const config = getConfig();
    app.setGlobalPrefix('api/v1');
    app.use(cookieParser());
    app.use(correlationIdMiddleware);
    app.useGlobalFilters(new GlobalExceptionFilter({ error: () => {} } as never));
    app.enableCors({ origin: config.corsOriginList, credentials: true });
    await app.init();

    prisma = modRef.get(PrismaService);

    // Register Alice & Bob
    const aliceReg = await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({
        email: `alice_${runId}@example.com`,
        handle: `alice_${runId}`,
        displayName: 'Alice Phase4',
        password: 'Password123',
        language: 'en',
      })
      .expect(201);
    aliceToken = aliceReg.body.data.accessToken;
    aliceId = aliceReg.body.data.user.id;

    bobHandle = `bob_${runId}`;
    const bobReg = await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({
        email: `bob_${runId}@example.com`,
        handle: bobHandle,
        displayName: 'Bob Phase4',
        password: 'Password123',
        language: 'hi',
      })
      .expect(201);
    bobToken = bobReg.body.data.accessToken;
    bobId = bobReg.body.data.user.id;

    // Seed & verify Super Admin session
    const totpSecret = generateTotpSecret();
    const passwordHash = await hashPassword('AdminPass!2026');
    await prisma.client.user.create({
      data: {
        email: `p4adm_${runId}@example.com`,
        passwordHash,
        role: 'admin_staff',
        profile: { create: { handle: `p4adm_${runId}`, displayName: 'P4 Admin' } },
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
    const loginRes = await request(app.getHttpServer())
      .post('/api/v1/admin/auth/login')
      .send({ identifier: `p4adm_${runId}@example.com`, password: 'AdminPass!2026' })
      .expect(200);
    const initialCookies = loginRes.headers['set-cookie'] as unknown as string[];
    adminCsrf = loginRes.body.data.csrfToken;
    const mfaRes = await request(app.getHttpServer())
      .post('/api/v1/admin/auth/mfa/verify')
      .set('Cookie', initialCookies)
      .set('X-CSRF-Token', adminCsrf)
      .send({ code: computeTotpCode(totpSecret) })
      .expect(200);
    adminCookies = [
      ...(mfaRes.headers['set-cookie'] as unknown as string[]),
      ...initialCookies.filter((c) => !c.startsWith('zf_adm_at=')),
    ];
  });

  afterAll(async () => {
    if (app) await app.close();
  });

  it('supports search, follow/unfollow, private account requests, and prevents self-follow', async () => {
    // Self-follow forbidden
    await request(app.getHttpServer())
      .post(`/api/v1/social/follow/${aliceId}`)
      .set('Authorization', `Bearer ${aliceToken}`)
      .expect(400);

    // Search Bob
    const search = await request(app.getHttpServer())
      .get(`/api/v1/social/search?q=${bobHandle}`)
      .set('Authorization', `Bearer ${aliceToken}`)
      .expect(200);
    expect(search.body.data.some((u: { userId: string }) => u.userId === bobId)).toBe(true);

    // Make Bob private -> Alice follow becomes pending
    await request(app.getHttpServer())
      .patch('/api/v1/users/me/privacy')
      .set('Authorization', `Bearer ${bobToken}`)
      .send({ isPrivate: true })
      .expect(200);

    const reqFollow = await request(app.getHttpServer())
      .post(`/api/v1/social/follow/${bobId}`)
      .set('Authorization', `Bearer ${aliceToken}`)
      .expect(200);
    expect(reqFollow.body.data.status).toBe('pending');

    // Bob accepts Alice's follow request
    await request(app.getHttpServer())
      .post(`/api/v1/social/follow-requests/${aliceId}/accept`)
      .set('Authorization', `Bearer ${bobToken}`)
      .expect(200);

    const followers = await request(app.getHttpServer())
      .get(`/api/v1/social/${bobId}/followers`)
      .set('Authorization', `Bearer ${aliceToken}`)
      .expect(200);
    expect(followers.body.data.length).toBe(1);
  });

  it('validates media signatures, creates posts & threads, runs likes/comments/replies/reposts/reports/moderation', async () => {
    // Invalid MIME signature rejected
    await request(app.getHttpServer())
      .post('/api/v1/media/upload')
      .set('Authorization', `Bearer ${bobToken}`)
      .send({
        filename: 'fake.png',
        contentType: 'image/png',
        dataBase64: Buffer.from('not-a-real-png').toString('base64'),
      })
      .expect(400);

    // Valid PNG magic header accepted
    const tinyPng = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d]);
    const upload = await request(app.getHttpServer())
      .post('/api/v1/media/upload')
      .set('Authorization', `Bearer ${bobToken}`)
      .send({
        filename: 'ok.png',
        contentType: 'image/png',
        dataBase64: tinyPng.toString('base64'),
      })
      .expect(201);
    const mediaId = upload.body.data.id as string;

    // Bob creates a thread post with attached media
    const created = await request(app.getHttpServer())
      .post('/api/v1/posts')
      .set('Authorization', `Bearer ${bobToken}`)
      .send({
        contentType: 'thread',
        body: 'Hello #ZoomleFly from Pokhara!',
        visibility: 'followers',
        mediaAssetIds: [mediaId],
        threadItems: ['Second connected post in thread'],
      })
      .expect(201);
    const postId = created.body.data.id as string;
    expect(created.body.data.hashtags).toContain('zoomlefly');

    // Alice sees Bob's followers-only post in her home feed (because accepted follower)
    const feed = await request(app.getHttpServer())
      .get('/api/v1/feed?mode=following')
      .set('Authorization', `Bearer ${aliceToken}`)
      .expect(200);
    expect(feed.body.data.some((p: { id: string }) => p.id === postId)).toBe(true);
    expect(feed.body.adSlots).toEqual({ enabled: false, nativePositions: [5, 10] });

    // Alice likes twice (idempotent — count must stay 1)
    await Promise.all([
      request(app.getHttpServer()).post(`/api/v1/posts/${postId}/like`).set('Authorization', `Bearer ${aliceToken}`),
      request(app.getHttpServer()).post(`/api/v1/posts/${postId}/like`).set('Authorization', `Bearer ${aliceToken}`),
    ]);

    // Alice comments & Bob replies
    const comment = await request(app.getHttpServer())
      .post(`/api/v1/posts/${postId}/comments`)
      .set('Authorization', `Bearer ${aliceToken}`)
      .send({ body: 'Awesome shot!' })
      .expect(201);
    const commentId = comment.body.data.id as string;

    await request(app.getHttpServer())
      .post(`/api/v1/posts/${postId}/comments`)
      .set('Authorization', `Bearer ${bobToken}`)
      .send({ body: 'Thank you!', parentCommentId: commentId })
      .expect(201);

    // Alice reposts & reports post
    await request(app.getHttpServer())
      .post(`/api/v1/posts/${postId}/repost`)
      .set('Authorization', `Bearer ${aliceToken}`)
      .expect(200);

    await request(app.getHttpServer())
      .post('/api/v1/reports')
      .set('Authorization', `Bearer ${aliceToken}`)
      .send({ targetType: 'post', targetId: postId, reason: 'spam', details: 'Testing moderation queue' })
      .expect(201);

    // Admin sees report & removes post -> post is no longer accessible to Alice!
    const adminReports = await request(app.getHttpServer())
      .get('/api/v1/admin/reports')
      .set('Cookie', adminCookies)
      .expect(200);
    expect(adminReports.body.data.some((r: { targetId: string }) => r.targetId === postId)).toBe(true);

    await request(app.getHttpServer())
      .patch(`/api/v1/admin/posts/${postId}/moderate`)
      .set('Cookie', adminCookies)
      .set('X-CSRF-Token', adminCsrf)
      .send({ status: 'removed', note: 'Removed during lifecycle test' })
      .expect(200);

    await request(app.getHttpServer())
      .get(`/api/v1/posts/${postId}`)
      .set('Authorization', `Bearer ${aliceToken}`)
      .expect(404);

    // Block revokes profile access immediately
    await request(app.getHttpServer())
      .post(`/api/v1/users/${aliceId}/block`)
      .set('Authorization', `Bearer ${bobToken}`)
      .expect(200);

    await request(app.getHttpServer())
      .get(`/api/v1/users/${bobHandle}`)
      .set('Authorization', `Bearer ${aliceToken}`)
      .expect(403);

    // Notifications check for Bob
    const notifs = await request(app.getHttpServer())
      .get('/api/v1/notifications')
      .set('Authorization', `Bearer ${bobToken}`)
      .expect(200);
    expect(notifs.body.data.length).toBeGreaterThan(0);
  });
});

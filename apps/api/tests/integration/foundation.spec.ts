import 'reflect-metadata';
import crypto from 'node:crypto';
import { type INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { getConfig } from '@zoomle/config';
import { encryptSecret, generateTotpSecret, computeTotpCode, hashPassword } from '@zoomle/security';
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

describe('Phase 2 Foundation Integration (Health, Auth Realms, Refresh Reuse, MFA & Audit)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const runId = Date.now().toString(36);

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
  });

  afterAll(async () => {
    if (app) {
      await app.close();
    }
  });

  it('reports live and ready against PostgreSQL and Redis', async () => {
    const live = await request(app.getHttpServer()).get('/api/v1/health/live').expect(200);
    expect(live.body.status).toBe('ok');

    const ready = await request(app.getHttpServer()).get('/api/v1/health/ready').expect(200);
    expect(ready.body.dependencies).toEqual({ postgres: 'up', redis: 'up' });
  });

  it('registers customer, rotates refresh token, and revokes family on refresh reuse', async () => {
    const email = `cust_${runId}@example.com`;
    const handle = `cust_${runId}`;
    const reg = await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({
        email,
        handle,
        displayName: 'Anisha Test',
        password: 'Password123',
        language: 'ne',
      })
      .expect(201);

    const access1 = reg.body.data.accessToken as string;
    const refresh1 = reg.body.data.refreshToken as string;
    expect(access1).toBeTruthy();

    // Rotate once -> succeeds
    const rot = await request(app.getHttpServer())
      .post('/api/v1/auth/refresh')
      .send({ refreshToken: refresh1 })
      .expect(200);

    const refresh2 = rot.body.data.refreshToken as string;
    expect(refresh2).not.toBe(refresh1);

    // Reuse old refresh1 -> 401 TOKEN_REUSE_DETECTED & revokes refresh2 too!
    const reuse = await request(app.getHttpServer())
      .post('/api/v1/auth/refresh')
      .send({ refreshToken: refresh1 })
      .expect(401);
    expect(reuse.body.error.code).toBe('TOKEN_REUSE_DETECTED');

    await request(app.getHttpServer())
      .post('/api/v1/auth/refresh')
      .send({ refreshToken: refresh2 })
      .expect(401);

    // Cross-realm guard check: customer Bearer token MUST fail on Super Admin endpoint
    await request(app.getHttpServer())
      .get('/api/v1/admin/audit-logs')
      .set('Authorization', `Bearer ${access1}`)
      .expect(401);
  });

  it('enforces Admin MFA, CSRF on cookie mutations, and records audit logs', async () => {
    const config = getConfig();
    const adminEmail = `admin_${runId}@example.com`;
    const totpSecret = generateTotpSecret();
    const passwordHash = await hashPassword('AdminPass!2026');

    await prisma.client.user.create({
      data: {
        email: adminEmail,
        passwordHash,
        role: 'admin_staff',
        profile: {
          create: { handle: `adm_${runId}`, displayName: 'Super Admin Test' },
        },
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
      .send({ identifier: adminEmail, password: 'AdminPass!2026' })
      .expect(200);

    const cookies = loginRes.headers['set-cookie'] as unknown as string[];
    const csrfToken = loginRes.body.data.csrfToken as string;

    // Before MFA verification -> 403 MFA_REQUIRED
    const preMfa = await request(app.getHttpServer())
      .get('/api/v1/admin/audit-logs')
      .set('Cookie', cookies)
      .expect(403);
    expect(preMfa.body.error.code).toBe('MFA_REQUIRED');

    // Verify MFA without CSRF -> 403 CSRF_INVALID
    const code = computeTotpCode(totpSecret);
    await request(app.getHttpServer())
      .post('/api/v1/admin/auth/mfa/verify')
      .set('Cookie', cookies)
      .send({ code })
      .expect(403);

    // Verify MFA with CSRF -> 200 and refreshed cookie grants access
    const mfaRes = await request(app.getHttpServer())
      .post('/api/v1/admin/auth/mfa/verify')
      .set('Cookie', cookies)
      .set('X-CSRF-Token', csrfToken)
      .send({ code })
      .expect(200);

    const verifiedCookies = [
      ...(mfaRes.headers['set-cookie'] as unknown as string[]),
      ...cookies.filter((c) => !c.startsWith('zf_adm_at=')),
    ];

    const auditRes = await request(app.getHttpServer())
      .get('/api/v1/admin/audit-logs')
      .set('Cookie', verifiedCookies)
      .expect(200);
    expect(Array.isArray(auditRes.body.data)).toBe(true);
    expect(auditRes.body.data.length).toBeGreaterThan(0);
  });
});

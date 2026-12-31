import 'reflect-metadata';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import cookieParser from 'cookie-parser';
import { AppModule } from '../../src/app.module.js';
import { GlobalExceptionFilter } from '../../src/common/global-exception.filter.js';

describe('UAT Demo Session & Security Isolation Regression', () => {
  let app: INestApplication;
  const origDemoFlag = process.env.DEMO_AUTO_LOGIN_ENABLED;
  const origAppEnv = process.env.APP_ENV;
  const origNodeEnv = process.env.NODE_ENV;

  beforeAll(async () => {
    process.env.APP_ENV = 'local';
    process.env.DEMO_AUTO_LOGIN_ENABLED = 'true';
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    app.use(cookieParser());
    app.setGlobalPrefix('api/v1');
    app.useGlobalFilters(new GlobalExceptionFilter());
    await app.init();
  });

  afterAll(async () => {
    process.env.DEMO_AUTO_LOGIN_ENABLED = origDemoFlag;
    process.env.APP_ENV = origAppEnv;
    process.env.NODE_ENV = origNodeEnv;
    await app.close();
  });

  it('allows approved customer personas when UAT demo flag is on, and refuses privileged roles', async () => {
    const personasRes = await request(app.getHttpServer()).get('/api/v1/auth/demo-personas').expect(200);
    expect(Array.isArray(personasRes.body.data)).toBe(true);
    expect(personasRes.body.data.length).toBeGreaterThanOrEqual(8);

    const aarav = await request(app.getHttpServer())
      .post('/api/v1/auth/demo-session')
      .send({ personaKey: 'aarav' })
      .expect(200);
    expect(aarav.body.data.user.role).toBe('standard_user');
    const custToken = aarav.body.data.accessToken as string;

    // Customer token must NEVER access Super Admin endpoints
    await request(app.getHttpServer())
      .get('/api/v1/admin/dashboard/overview')
      .set('Authorization', `Bearer ${custToken}`)
      .expect(401);

    await request(app.getHttpServer())
      .get('/api/v1/admin/ai/overview')
      .set('Authorization', `Bearer ${custToken}`)
      .expect(401);

    // Demo session must strictly refuse privileged/unknown personas
    for (const bad of ['super_admin', 'admin', 'moderator', 'advertiser', 'root']) {
      await request(app.getHttpServer())
        .post('/api/v1/auth/demo-session')
        .send({ personaKey: bad })
        .expect(403);
    }
  });

  it('fails closed when DEMO_AUTO_LOGIN_ENABLED is false or APP_ENV is production', async () => {
    process.env.DEMO_AUTO_LOGIN_ENABLED = 'false';
    await request(app.getHttpServer()).post('/api/v1/auth/demo-session').send({ personaKey: 'aarav' }).expect(403);
    await request(app.getHttpServer()).get('/api/v1/auth/demo-personas').expect(403);

    process.env.DEMO_AUTO_LOGIN_ENABLED = 'true';
    process.env.APP_ENV = 'staging';
    process.env.NODE_ENV = 'production';
    process.env.STAGING_DEMO_ISOLATION_CONFIRMED = 'true';
    const stagingRes = await request(app.getHttpServer())
      .post('/api/v1/auth/demo-session')
      .send({ personaKey: 'aarav' })
      .expect(200);
    expect(stagingRes.body.data.user.role).toBe('standard_user');

    process.env.APP_ENV = 'production';
    process.env.NODE_ENV = 'production';
    await request(app.getHttpServer()).post('/api/v1/auth/demo-session').send({ personaKey: 'aarav' }).expect(403);

    // Restore for subsequent tests
    process.env.APP_ENV = 'local';
    process.env.NODE_ENV = 'test';
    process.env.DEMO_AUTO_LOGIN_ENABLED = 'true';
  });
});

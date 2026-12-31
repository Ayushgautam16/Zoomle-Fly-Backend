import 'reflect-metadata';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import cookieParser from 'cookie-parser';
import { AppModule } from '../../src/app.module.js';
import { PrismaService } from '../../src/infra/infra.module.js';

describe('V1.4 New Endpoints & Authorization Isolation', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const suffix = `v14_${Date.now()}`;
  let userAId = '';
  let userAToken = '';
  let userBId = '';
  let userBToken = '';

  beforeAll(async () => {
    const mod = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = mod.createNestApplication();
    app.use(cookieParser());
    app.setGlobalPrefix('api/v1');
    await app.init();
    prisma = app.get(PrismaService);

    const a = await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({
        email: `${suffix}_a@zoomlefly.test`,
        handle: `${suffix}_a`,
        displayName: 'V14 User A',
        password: 'StrongPassword!123',
        preferredLanguage: 'en',
      })
      .expect(201);
    userAId = a.body.data.user.id;
    userAToken = a.body.data.accessToken;

    const b = await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({
        email: `${suffix}_b@zoomlefly.test`,
        handle: `${suffix}_b`,
        displayName: 'V14 User B',
        password: 'StrongPassword!123',
        preferredLanguage: 'en',
      })
      .expect(201);
    userBId = b.body.data.user.id;
    userBToken = b.body.data.accessToken;
  });

  afterAll(async () => {
    await prisma.client.user.deleteMany({
      where: { id: { in: [userAId, userBId].filter(Boolean) } },
    });
    await app.close();
  });

  it('exercises communities detail/update/moderate, stories views, events attendees, messaging read/delete, search, AI conv, achievements, leaderboard & watch history clear', async () => {
    // 1. Private Community create -> detail -> join pending -> cross-user PATCH 403 -> owner approve -> owner PATCH 200
    const comm = await request(app.getHttpServer())
      .post('/api/v1/communities')
      .set('Authorization', `Bearer ${userAToken}`)
      .send({ slug: `${suffix.replace(/_/g, '-')}-club`, name: 'V14 Club', visibility: 'private', rules: 'Be kind' })
      .expect(201);
    const cid = comm.body.data.id;

    await request(app.getHttpServer())
      .get(`/api/v1/communities/${cid}`)
      .set('Authorization', `Bearer ${userAToken}`)
      .expect(200);

    await request(app.getHttpServer())
      .patch(`/api/v1/communities/${cid}`)
      .set('Authorization', `Bearer ${userBToken}`)
      .send({ name: 'Hijacked' })
      .expect(403);

    await request(app.getHttpServer())
      .post(`/api/v1/communities/${cid}/join`)
      .set('Authorization', `Bearer ${userBToken}`)
      .expect(200);

    await request(app.getHttpServer())
      .post(`/api/v1/communities/${cid}/members/${userBId}/moderate`)
      .set('Authorization', `Bearer ${userAToken}`)
      .send({ action: 'approve' })
      .expect(200);

    await request(app.getHttpServer())
      .patch(`/api/v1/communities/${cid}`)
      .set('Authorization', `Bearer ${userAToken}`)
      .send({ name: 'V14 Club Updated' })
      .expect(200);

    // 2. Stories view tracking + owner-only viewers list (403 for non-owner)
    const st = await request(app.getHttpServer())
      .post('/api/v1/stories')
      .set('Authorization', `Bearer ${userAToken}`)
      .send({ caption: 'V14 story test', visibility: 'public' })
      .expect(201);
    const sid = st.body.data.id;

    await request(app.getHttpServer())
      .post(`/api/v1/stories/${sid}/view`)
      .set('Authorization', `Bearer ${userBToken}`)
      .expect(200);

    await request(app.getHttpServer())
      .get(`/api/v1/stories/${sid}/views`)
      .set('Authorization', `Bearer ${userBToken}`)
      .expect(403);

    const viewers = await request(app.getHttpServer())
      .get(`/api/v1/stories/${sid}/views`)
      .set('Authorization', `Bearer ${userAToken}`)
      .expect(200);
    expect(viewers.body.data.length).toBe(1);

    // 3. Events organizer-only attendees list
    const ev = await request(app.getHttpServer())
      .post('/api/v1/events')
      .set('Authorization', `Bearer ${userAToken}`)
      .send({
        title: `V14 Meetup ${suffix}`,
        venue: 'Kathmandu Hall',
        startsAt: new Date(Date.now() + 86400_000).toISOString(),
        endsAt: new Date(Date.now() + 90000_000).toISOString(),
        capacity: 10,
      })
      .expect(201);
    const eid = ev.body.data.id;

    await request(app.getHttpServer())
      .post(`/api/v1/events/${eid}/register`)
      .set('Authorization', `Bearer ${userBToken}`)
      .expect(200);

    await request(app.getHttpServer())
      .get(`/api/v1/events/${eid}/attendees`)
      .set('Authorization', `Bearer ${userBToken}`)
      .expect(403);

    const att = await request(app.getHttpServer())
      .get(`/api/v1/events/${eid}/attendees`)
      .set('Authorization', `Bearer ${userAToken}`)
      .expect(200);
    expect(att.body.data.length).toBe(1);

    // 4. Messaging markRead & sender-only delete
    const conv = await request(app.getHttpServer())
      .post('/api/v1/messages/conversations')
      .set('Authorization', `Bearer ${userAToken}`)
      .send({ peerUserId: userBId })
      .expect(201);
    const convId = conv.body.data.id;

    const msg = await request(app.getHttpServer())
      .post(`/api/v1/messages/conversations/${convId}`)
      .set('Authorization', `Bearer ${userAToken}`)
      .send({ body: 'Delete me cleanly' })
      .expect(201);
    const msgId = msg.body.data.id;

    const mr = await request(app.getHttpServer())
      .post(`/api/v1/messages/conversations/${convId}/read`)
      .set('Authorization', `Bearer ${userBToken}`)
      .expect(200);
    expect(mr.body.data.markedRead).toBe(1);

    await request(app.getHttpServer())
      .delete(`/api/v1/messages/${msgId}`)
      .set('Authorization', `Bearer ${userBToken}`)
      .expect(403);

    await request(app.getHttpServer())
      .delete(`/api/v1/messages/${msgId}`)
      .set('Authorization', `Bearer ${userAToken}`)
      .expect(200);

    // 5. Unified search, leaderboard, achievements, clear watch history, explicit AI conversation create & delete
    const sr = await request(app.getHttpServer())
      .get(`/api/v1/search?q=${encodeURIComponent(suffix)}`)
      .set('Authorization', `Bearer ${userAToken}`)
      .expect(200);
    expect(sr.body.data.events.length).toBeGreaterThanOrEqual(1);

    await request(app.getHttpServer())
      .get('/api/v1/challenges/leaderboard')
      .set('Authorization', `Bearer ${userAToken}`)
      .expect(200);

    await request(app.getHttpServer())
      .get('/api/v1/courses/achievements/me')
      .set('Authorization', `Bearer ${userAToken}`)
      .expect(200);

    await request(app.getHttpServer())
      .delete('/api/v1/videos/history/me')
      .set('Authorization', `Bearer ${userAToken}`)
      .expect(200);

    const aiConv = await request(app.getHttpServer())
      .post('/api/v1/ai/dalle/conversations')
      .set('Authorization', `Bearer ${userAToken}`)
      .send({ title: 'V14 Zora Thread' })
      .expect(201);

    await request(app.getHttpServer())
      .delete(`/api/v1/ai/dalle/conversations/${aiConv.body.data.id}`)
      .set('Authorization', `Bearer ${userBToken}`)
      .expect(404);

    await request(app.getHttpServer())
      .delete(`/api/v1/ai/dalle/conversations/${aiConv.body.data.id}`)
      .set('Authorization', `Bearer ${userAToken}`)
      .expect(200);

    // Cleanup records
    await prisma.client.event.delete({ where: { id: eid } });
    await prisma.client.community.delete({ where: { id: cid } });
  });
});

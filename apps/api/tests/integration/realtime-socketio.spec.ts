import 'reflect-metadata';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';
import { type INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AppModule } from '../../src/app.module.js';
import { correlationIdMiddleware } from '../../src/common/correlation.middleware.js';
import { GlobalExceptionFilter } from '../../src/common/global-exception.filter.js';
import { PrismaService } from '../../src/infra/infra.module.js';

const require = createRequire(import.meta.url);
const { io } = require('/Users/ayush/Documents/Zoomlefly/Zoomle-Fly-Mobile/node_modules/socket.io-client') as {
  io: (url: string, opts: Record<string, unknown>) => {
    connected: boolean;
    on: (ev: string, fn: (...args: unknown[]) => void) => void;
    once: (ev: string, fn: (...args: unknown[]) => void) => void;
    emit: (ev: string, payload: unknown, ack?: (res: Record<string, unknown>) => void) => void;
    disconnect: () => void;
    connect: () => void;
    close: () => void;
  };
};

function ensureLocalEnv() {
  process.env.NODE_ENV ??= 'test';
  process.env.APP_ENV ??= 'local';
  process.env.CORS_ORIGINS ??= 'http://localhost:3000';
  process.env.DATABASE_URL ??= 'postgresql://zoomle:zoomle_local_pass@127.0.0.1:5439/zoomle_dev?schema=public';
  process.env.REDIS_URL ??= 'redis://127.0.0.1:6379';
  process.env.OBJECT_STORAGE_ACCESS_KEY ??= 'local_test_key';
  process.env.OBJECT_STORAGE_SECRET_KEY ??= 'local_test_secret';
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

function waitConnectOrDisconnect(socket: ReturnType<typeof io>, timeoutMs = 4000): Promise<'connect' | 'disconnect'> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('WS timeout waiting for connect/disconnect')), timeoutMs);
    socket.once('connect', () => {
      clearTimeout(timer);
      resolve('connect');
    });
    socket.once('disconnect', () => {
      clearTimeout(timer);
      resolve('disconnect');
    });
    socket.once('connect_error', () => {
      clearTimeout(timer);
      resolve('disconnect');
    });
  });
}

describe('E2E-10 — Real Socket.IO Multi-Client Realtime, Session Revocation, Origin & Dedupe', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let wsBase = '';
  const runId = Date.now().toString(36);
  let userAId = '';
  let userBId = '';
  let tokenA = '';
  let tokenB = '';
  let convId = '';

  beforeAll(async () => {
    ensureLocalEnv();
    const mod = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = mod.createNestApplication();
    app.setGlobalPrefix('api/v1');
    app.use(cookieParser());
    app.use(correlationIdMiddleware);
    app.useGlobalFilters(new GlobalExceptionFilter({ error: () => {} } as never));
    await app.listen(0, '127.0.0.1');
    const addr = app.getHttpServer().address() as { port: number };
    wsBase = `http://127.0.0.1:${addr.port}/messaging`;
    prisma = mod.get(PrismaService);

    const regA = await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({ email: `wsa_${runId}@example.com`, handle: `wsa_${runId}`, displayName: 'WS User A', password: 'Password123', language: 'en' })
      .expect(201);
    const regB = await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({ email: `wsb_${runId}@example.com`, handle: `wsb_${runId}`, displayName: 'WS User B', password: 'Password123', language: 'en' })
      .expect(201);

    userAId = regA.body.data.user.id;
    tokenA = regA.body.data.accessToken;
    userBId = regB.body.data.user.id;
    tokenB = regB.body.data.accessToken;

    const conv = await request(app.getHttpServer())
      .post('/api/v1/messages/conversations')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ peerUserId: userBId })
      .expect(201);
    convId = conv.body.data.id;
  });

  afterAll(async () => {
    if (prisma) {
      if (convId) await prisma.client.conversation.deleteMany({ where: { id: convId } });
      await prisma.client.user.deleteMany({ where: { id: { in: [userAId, userBId].filter(Boolean) } } });
    }
    if (app) await app.close();
  });

  it('rejects unauthorized origin and revoked session JWT, delivers realtime message, typing, mark_read & deduplicates reconnect replay', async () => {
    // 1. Unauthorized Origin rejected immediately (disconnect or connect_error)
    const badOrigin = io(wsBase, {
      auth: { token: tokenA },
      extraHeaders: { origin: 'https://evil.invalid.example' },
      transports: ['websocket'],
      reconnection: false,
    });
    const badDisconnected = new Promise<boolean>((res) => {
      const t = setTimeout(() => res(!badOrigin.connected), 2500);
      badOrigin.once('disconnect', () => { clearTimeout(t); res(true); });
      badOrigin.once('connect_error', () => { clearTimeout(t); res(true); });
    });
    expect(await badDisconnected).toBe(true);
    expect(badOrigin.connected).toBe(false);
    badOrigin.close();

    // 2. Connect both authorized clients (allow async handleConnection DB session check to complete)
    const sockA = io(wsBase, { auth: { token: tokenA }, transports: ['websocket'], reconnection: false });
    const sockB = io(wsBase, { auth: { token: tokenB }, transports: ['websocket'], reconnection: false });
    expect(await waitConnectOrDisconnect(sockA)).toBe('connect');
    expect(await waitConnectOrDisconnect(sockB)).toBe('connect');
    await new Promise((r) => setTimeout(r, 200));

    const joinA = await new Promise<Record<string, unknown>>((res) =>
      sockA.emit('join_conversation', { conversationId: convId }, (ack) => res(ack)),
    );
    const joinB = await new Promise<Record<string, unknown>>((res) =>
      sockB.emit('join_conversation', { conversationId: convId }, (ack) => res(ack)),
    );
    expect(joinA.ok).toBe(true);
    expect(joinB.ok).toBe(true);

    // 3. Typing indicator A -> B
    const typingPromise = new Promise<Record<string, unknown>>((res) =>
      sockB.once('typing_status', (p) => res(p as Record<string, unknown>)),
    );
    sockA.emit('typing', { conversationId: convId, isTyping: true });
    const typingEvt = await typingPromise;
    expect(typingEvt).toMatchObject({ conversationId: convId, userId: userAId, isTyping: true });

    // 4. Real-time message delivery A -> B
    const clientMsgId = `cm_${runId}_1`;
    const msgPromise = new Promise<Record<string, unknown>>((res) =>
      sockB.once('message_created', (m) => res(m as Record<string, unknown>)),
    );
    const sendAck = await new Promise<Record<string, unknown>>((res) =>
      sockA.emit('send_message', { conversationId: convId, body: 'Namaste realtime!', clientMsgId }, (ack) => res(ack)),
    );
    expect(sendAck.ok).toBe(true);
    expect(sendAck.deduplicated).toBe(false);
    const received = await msgPromise;
    expect(received.body).toBe('Namaste realtime!');

    // 5. Read receipt B -> A & DB readAt persisted
    const readPromise = new Promise<Record<string, unknown>>((res) =>
      sockA.once('messages_read', (p) => res(p as Record<string, unknown>)),
    );
    const readAck = await new Promise<Record<string, unknown>>((res) =>
      sockB.emit('mark_read', { conversationId: convId }, (ack) => res(ack)),
    );
    expect(readAck).toMatchObject({ ok: true, updated: 1 });
    expect(await readPromise).toMatchObject({ conversationId: convId, readBy: userBId, count: 1 });

    // 6. Disconnect + reconnect + replay exact clientMsgId -> deduplicated, STILL 1 row in DB
    sockB.disconnect();
    const reSockB = io(wsBase, { auth: { token: tokenB }, transports: ['websocket'], reconnection: false });
    expect(await waitConnectOrDisconnect(reSockB)).toBe('connect');

    const replayAck = await new Promise<Record<string, unknown>>((res) =>
      sockA.emit('send_message', { conversationId: convId, body: 'Namaste realtime!', clientMsgId }, (ack) => res(ack)),
    );
    expect(replayAck.ok).toBe(true);
    expect(replayAck.deduplicated).toBe(true);
    expect(await prisma.client.message.count({ where: { conversationId: convId } })).toBe(1);

    // 7. Revoke user B session -> new WS connection MUST be disconnected
    await request(app.getHttpServer())
      .post('/api/v1/auth/logout')
      .set('Authorization', `Bearer ${tokenB}`)
      .expect(204);
    const revokedSock = io(wsBase, { auth: { token: tokenB }, transports: ['websocket'], reconnection: false });
    const revDisconnected = new Promise<boolean>((res) => {
      const t = setTimeout(() => res(!revokedSock.connected), 2500);
      revokedSock.once('disconnect', () => { clearTimeout(t); res(true); });
      revokedSock.once('connect_error', () => { clearTimeout(t); res(true); });
    });
    expect(await revDisconnected).toBe(true);
    expect(revokedSock.connected).toBe(false);

    sockA.close();
    reSockB.close();
    revokedSock.close();
  }, 15000);
});

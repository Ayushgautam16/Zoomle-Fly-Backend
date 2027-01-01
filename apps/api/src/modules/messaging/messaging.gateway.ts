import { Inject, Logger } from '@nestjs/common';
import {
  ConnectedSocket,
  MessageBody,
  OnGatewayConnection,
  OnGatewayDisconnect,
  SubscribeMessage,
  WebSocketGateway,
  WebSocketServer,
} from '@nestjs/websockets';
import crypto from 'node:crypto';
import type { Server, Socket } from 'socket.io';
import { constantTimeEquals, verifyAccessToken, type AccessTokenPayload } from '@zoomle/security';
import { AppConfigService, PrismaService } from '../../infra/infra.module.js';

interface AuthedSocket extends Socket {
  data: { user?: AccessTokenPayload };
}

function verifyUnlockToken(
  secret: string,
  token: string | undefined,
  expected: { userId: string; conversationId: string; sessionId: string },
): boolean {
  if (!token) return false;
  const parts = token.split('.');
  if (parts.length !== 2) return false;
  const [data, sig] = parts as [string, string];
  const key = crypto.createHash('sha256').update(`zoomle-chat-lock:${secret}`).digest();
  const expectedSig = crypto.createHmac('sha256', key).update(data).digest('base64url');
  if (!constantTimeEquals(sig, expectedSig)) return false;
  try {
    const parsed = JSON.parse(Buffer.from(data, 'base64url').toString('utf8')) as {
      userId?: string;
      conversationId?: string;
      sessionId?: string;
      exp?: number;
    };
    return (
      parsed.userId === expected.userId &&
      parsed.conversationId === expected.conversationId &&
      parsed.sessionId === expected.sessionId &&
      typeof parsed.exp === 'number' &&
      parsed.exp >= Date.now()
    );
  } catch {
    return false;
  }
}

@WebSocketGateway({
  namespace: '/messaging',
  cors: { origin: true, credentials: true },
})
export class MessagingGateway implements OnGatewayConnection, OnGatewayDisconnect {
  @WebSocketServer()
  server!: Server;

  private readonly logger = new Logger(MessagingGateway.name);

  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(AppConfigService) private readonly appConfig: AppConfigService,
  ) {}

  async handleConnection(client: AuthedSocket) {
    try {
      const origin = client.handshake.headers.origin;
      if (origin && !this.appConfig.config.corsOriginList.includes(origin)) {
        this.logger.warn(`WS rejected unauthorized origin=${origin}`);
        client.disconnect(true);
        return;
      }
      const authToken =
        (client.handshake.auth?.token as string | undefined) ??
        (client.handshake.headers.authorization?.startsWith('Bearer ')
          ? client.handshake.headers.authorization.slice(7).trim()
          : undefined);
      if (!authToken) {
        client.disconnect(true);
        return;
      }
      const decoded = verifyAccessToken(authToken, 'customer', this.appConfig.jwtSecrets);
      const [user, session] = await Promise.all([
        this.prisma.client.user.findUnique({
          where: { id: decoded.sub },
          select: { id: true, status: true },
        }),
        this.prisma.client.userSession.findUnique({
          where: { id: decoded.sid },
          select: { id: true, userId: true, revokedAt: true, expiresAt: true },
        }),
      ]);
      if (
        !user ||
        user.status !== 'active' ||
        !session ||
        session.userId !== user.id ||
        session.revokedAt !== null ||
        session.expiresAt <= new Date()
      ) {
        client.disconnect(true);
        return;
      }
      client.data.user = decoded;
      await client.join(`user:${decoded.sub}`);
    } catch {
      client.disconnect(true);
    }
  }

  handleDisconnect(client: AuthedSocket) {
    if (client.data.user) {
      this.logger.debug(`WS disconnected user=${client.data.user.sub}`);
    }
  }

  @SubscribeMessage('join_conversation')
  async onJoin(
    @ConnectedSocket() client: AuthedSocket,
    @MessageBody() payload: { conversationId?: string; unlockToken?: string },
  ) {
    const user = client.data.user;
    if (!user || !payload?.conversationId) return { ok: false, error: 'UNAUTHORIZED' };
    const conv = await this.prisma.client.conversation.findUnique({
      where: { id: payload.conversationId },
    });
    if (!conv || (conv.userAId !== user.sub && conv.userBId !== user.sub)) {
      return { ok: false, error: 'FORBIDDEN' };
    }
    if (conv.isLocked) {
      const ok = verifyUnlockToken(this.appConfig.config.AUTH_CUSTOMER_ACCESS_SECRET, payload.unlockToken, {
        userId: user.sub,
        conversationId: conv.id,
        sessionId: user.sid,
      });
      if (!ok) return { ok: false, error: 'CHAT_LOCKED' };
    }
    await client.join(`conv:${conv.id}`);
    return { ok: true, conversationId: conv.id };
  }

  @SubscribeMessage('send_message')
  async onSendMessage(
    @ConnectedSocket() client: AuthedSocket,
    @MessageBody() payload: { conversationId?: string; body?: string; clientMsgId?: string; unlockToken?: string },
  ) {
    const user = client.data.user;
    const text = payload?.body?.trim();
    if (!user || !payload?.conversationId || !text || text.length > 2000) {
      return { ok: false, error: 'VALIDATION_ERROR' };
    }
    const conv = await this.prisma.client.conversation.findUnique({
      where: { id: payload.conversationId },
    });
    if (!conv || (conv.userAId !== user.sub && conv.userBId !== user.sub)) {
      return { ok: false, error: 'FORBIDDEN' };
    }
    if (conv.isLocked) {
      const ok = verifyUnlockToken(this.appConfig.config.AUTH_CUSTOMER_ACCESS_SECRET, payload.unlockToken, {
        userId: user.sub,
        conversationId: conv.id,
        sessionId: user.sid,
      });
      if (!ok) return { ok: false, error: 'CHAT_LOCKED' };
    }
    const peerId = conv.userAId === user.sub ? conv.userBId : conv.userAId;
    const blocked = await this.prisma.client.userBlock.findFirst({
      where: {
        OR: [
          { blockerUserId: user.sub, blockedUserId: peerId },
          { blockerUserId: peerId, blockedUserId: user.sub },
        ],
      },
    });
    if (blocked) return { ok: false, error: 'BLOCKED' };

    if (payload.clientMsgId) {
      const existing = await this.prisma.client.message.findFirst({
        where: { conversationId: conv.id, senderId: user.sub, clientMsgId: payload.clientMsgId },
      });
      if (existing) return { ok: true, deduplicated: true, message: existing };
    }

    const msg = await this.prisma.client.$transaction(async (tx) => {
      const created = await tx.message.create({
        data: {
          conversationId: conv.id,
          senderId: user.sub,
          clientMsgId: payload.clientMsgId ?? null,
          body: text,
        },
      });
      await tx.conversation.update({
        where: { id: conv.id },
        data: { lastMessageAt: new Date() },
      });
      return created;
    });

    // Broadcast only to authorized joined room members; locked peer receives metadata only via user room
    this.server.to(`conv:${conv.id}`).emit('message_created', msg);
    this.server.to(`user:${peerId}`).emit('conversation_updated', {
      conversationId: conv.id,
      lastMessageAt: msg.createdAt,
      locked: conv.isLocked,
    });
    return { ok: true, deduplicated: false, message: msg };
  }

  @SubscribeMessage('typing')
  async onTyping(
    @ConnectedSocket() client: AuthedSocket,
    @MessageBody() payload: { conversationId?: string; isTyping?: boolean },
  ) {
    const user = client.data.user;
    if (!user || !payload?.conversationId) return { ok: false };
    if (!client.rooms.has(`conv:${payload.conversationId}`)) return { ok: false };
    client.to(`conv:${payload.conversationId}`).emit('typing_status', {
      conversationId: payload.conversationId,
      userId: user.sub,
      isTyping: Boolean(payload.isTyping),
    });
    return { ok: true };
  }

  @SubscribeMessage('mark_read')
  async onMarkRead(
    @ConnectedSocket() client: AuthedSocket,
    @MessageBody() payload: { conversationId?: string },
  ) {
    const user = client.data.user;
    if (!user || !payload?.conversationId) return { ok: false };
    if (!client.rooms.has(`conv:${payload.conversationId}`)) return { ok: false };
    const now = new Date();
    const res = await this.prisma.client.message.updateMany({
      where: {
        conversationId: payload.conversationId,
        senderId: { not: user.sub },
        readAt: null,
      },
      data: { readAt: now },
    });
    if (res.count > 0) {
      this.server.to(`conv:${payload.conversationId}`).emit('messages_read', {
        conversationId: payload.conversationId,
        readBy: user.sub,
        readAt: now.toISOString(),
        count: res.count,
      });
    }
    return { ok: true, updated: res.count };
  }
}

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
  Post,
  Query,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import crypto from 'node:crypto';
import { z } from 'zod';
import { ErrorCode } from '@zoomle/contracts';
import { constantTimeEquals, hashPassword, verifyPassword } from '@zoomle/security';
import { CurrentUser, Realms } from '../../common/auth.guards.js';
import type { RequestWithContext } from '../../common/correlation.middleware.js';
import { ZodValidationPipe } from '../../common/zod-validation.pipe.js';
import { AppConfigService, PrismaService } from '../../infra/infra.module.js';

const openConversationSchema = z.object({
  peerUserId: z.string().uuid(),
});

const sendMessageSchema = z.object({
  body: z.string().trim().min(1).max(2000),
  clientMsgId: z.string().trim().max(100).optional(),
  mediaAssetId: z.string().uuid().optional(),
});

const lockPinSchema = z.object({
  pin: z.string().regex(/^\d{4,8}$/, 'PIN must be 4-8 digits'),
  currentPin: z.string().regex(/^\d{4,8}$/, 'Current PIN must be 4-8 digits').optional(),
});

const unlockPinSchema = z.object({
  pin: z.string().regex(/^\d{4,8}$/, 'PIN must be 4-8 digits'),
});

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const UNLOCK_TTL_SECONDS = 900; // 15 minutes

function signUnlockToken(
  secret: string,
  payload: { userId: string; conversationId: string; sessionId: string; exp: number },
): string {
  const key = crypto.createHash('sha256').update(`zoomle-chat-lock:${secret}`).digest();
  const data = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', key).update(data).digest('base64url');
  return `${data}.${sig}`;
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
    if (
      parsed.userId !== expected.userId ||
      parsed.conversationId !== expected.conversationId ||
      parsed.sessionId !== expected.sessionId ||
      typeof parsed.exp !== 'number' ||
      parsed.exp < Date.now()
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

@Controller('messages')
@Realms('customer')
export class MessagingController {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(AppConfigService) private readonly appConfig: AppConfigService,
  ) {}

  @Post('conversations')
  async openOrCreate(
    @CurrentUser() user: NonNullable<RequestWithContext['user']>,
    @Body(new ZodValidationPipe(openConversationSchema)) body: z.infer<typeof openConversationSchema>,
  ) {
    if (body.peerUserId === user.userId) {
      throw new BadRequestException({ code: ErrorCode.VALIDATION_ERROR, message: 'Cannot message yourself' });
    }
    const block = await this.prisma.client.userBlock.findFirst({
      where: {
        OR: [
          { blockerUserId: user.userId, blockedUserId: body.peerUserId },
          { blockerUserId: body.peerUserId, blockedUserId: user.userId },
        ],
      },
    });
    if (block) {
      throw new ForbiddenException({ code: ErrorCode.FORBIDDEN, message: 'Messaging blocked' });
    }
    const peer = await this.prisma.client.user.findUnique({
      where: { id: body.peerUserId },
      select: { id: true, status: true, profile: { select: { handle: true, displayName: true } } },
    });
    if (!peer || peer.status !== 'active') {
      throw new NotFoundException({ code: ErrorCode.NOT_FOUND, message: 'Recipient not found' });
    }
    const [userAId, userBId] = [user.userId, body.peerUserId].sort() as [string, string];
    const conv = await this.prisma.client.conversation.upsert({
      where: { userAId_userBId: { userAId, userBId } },
      create: { userAId, userBId },
      update: {},
    });
    return {
      data: {
        id: conv.id,
        userAId: conv.userAId,
        userBId: conv.userBId,
        isLocked: conv.isLocked,
        lastMessageAt: conv.lastMessageAt,
        peer: { userId: peer.id, handle: peer.profile?.handle ?? null, displayName: peer.profile?.displayName ?? null },
      },
    };
  }

  @Get('conversations')
  async list(@CurrentUser() user: NonNullable<RequestWithContext['user']>) {
    const rows = await this.prisma.client.conversation.findMany({
      where: { OR: [{ userAId: user.userId }, { userBId: user.userId }] },
      orderBy: { lastMessageAt: 'desc' },
      take: 40,
      select: { id: true, userAId: true, userBId: true, isLocked: true, lastMessageAt: true },
    });
    const peerIds = rows.map((r) => (r.userAId === user.userId ? r.userBId : r.userAId));
    const peers = peerIds.length
      ? await this.prisma.client.userProfile.findMany({
          where: { userId: { in: peerIds } },
          select: { userId: true, handle: true, displayName: true, avatarAssetId: true },
        })
      : [];
    const peerMap = new Map(peers.map((p) => [p.userId, p]));
    return {
      data: rows.map((r) => {
        const peerId = r.userAId === user.userId ? r.userBId : r.userAId;
        const peer = peerMap.get(peerId);
        return {
          ...r,
          peer: peer
            ? {
                userId: peer.userId,
                handle: peer.handle,
                displayName: peer.displayName,
                avatarUrl: peer.avatarAssetId ? `/api/v1/media/${peer.avatarAssetId}` : null,
              }
            : { userId: peerId, handle: null, displayName: null, avatarUrl: null },
        };
      }),
    };
  }

  @Get('conversations/:id')
  async listMessages(
    @CurrentUser() user: NonNullable<RequestWithContext['user']>,
    @Param('id') conversationId: string,
    @Query('q') q?: string,
    @Headers('x-chat-unlock-token') unlockToken?: string,
  ) {
    const conv = await this.assertMember(user.userId, conversationId);
    // CRITICAL BUG-001 FIX: never disclose messages of a locked conversation without a valid HMAC unlock proof
    if (conv.isLocked) {
      const ok = verifyUnlockToken(this.appConfig.config.AUTH_CUSTOMER_ACCESS_SECRET, unlockToken, {
        userId: user.userId,
        conversationId: conv.id,
        sessionId: user.sessionId,
      });
      if (!ok) {
        throw new ForbiddenException({
          code: 'CHAT_LOCKED',
          message: 'Conversation is locked. Verify PIN to unlock messages.',
        });
      }
    }
    const messages = await this.prisma.client.message.findMany({
      where: {
        conversationId: conv.id,
        ...(q?.trim() ? { body: { contains: q.trim(), mode: 'insensitive' } } : {}),
      },
      orderBy: { createdAt: 'asc' },
      take: 100,
    });
    return { data: messages, isLocked: conv.isLocked };
  }

  @Post('conversations/:id')
  async sendMessage(
    @CurrentUser() user: NonNullable<RequestWithContext['user']>,
    @Param('id') conversationId: string,
    @Body(new ZodValidationPipe(sendMessageSchema)) body: z.infer<typeof sendMessageSchema>,
    @Headers('x-chat-unlock-token') unlockToken?: string,
  ) {
    const conv = await this.assertMember(user.userId, conversationId);
    if (conv.isLocked) {
      const ok = verifyUnlockToken(this.appConfig.config.AUTH_CUSTOMER_ACCESS_SECRET, unlockToken, {
        userId: user.userId,
        conversationId: conv.id,
        sessionId: user.sessionId,
      });
      if (!ok) {
        throw new ForbiddenException({
          code: 'CHAT_LOCKED',
          message: 'Conversation is locked. Unlock before sending messages.',
        });
      }
    }

    const peerId = conv.userAId === user.userId ? conv.userBId : conv.userAId;
    const block = await this.prisma.client.userBlock.findFirst({
      where: {
        OR: [
          { blockerUserId: user.userId, blockedUserId: peerId },
          { blockerUserId: peerId, blockedUserId: user.userId },
        ],
      },
    });
    if (block) {
      throw new ForbiddenException({ code: ErrorCode.FORBIDDEN, message: 'Messaging blocked' });
    }

    if (body.mediaAssetId) {
      const asset = await this.prisma.client.mediaAsset.findFirst({
        where: { id: body.mediaAssetId, ownerUserId: user.userId, status: 'ready' },
        select: { id: true },
      });
      if (!asset) {
        throw new ForbiddenException({ code: ErrorCode.FORBIDDEN, message: 'Invalid or unauthorized media attachment' });
      }
    }

    if (body.clientMsgId) {
      const existing = await this.prisma.client.message.findFirst({
        where: { conversationId: conv.id, senderId: user.userId, clientMsgId: body.clientMsgId },
      });
      if (existing) return { data: existing, deduplicated: true };
    }

    const msg = await this.prisma.client.$transaction(async (tx) => {
      const created = await tx.message.create({
        data: {
          conversationId: conv.id,
          senderId: user.userId,
          clientMsgId: body.clientMsgId ?? null,
          body: body.body,
          mediaAssetId: body.mediaAssetId ?? null,
        },
      });
      await tx.conversation.update({
        where: { id: conv.id },
        data: { lastMessageAt: new Date() },
      });
      return created;
    });
    return { data: msg };
  }

  @Post('conversations/:id/read')
  @HttpCode(HttpStatus.OK)
  async markRead(
    @CurrentUser() user: NonNullable<RequestWithContext['user']>,
    @Param('id') conversationId: string,
  ) {
    const conv = await this.assertMember(user.userId, conversationId);
    const updated = await this.prisma.client.message.updateMany({
      where: {
        conversationId: conv.id,
        senderId: { not: user.userId },
        readAt: null,
      },
      data: { readAt: new Date() },
    });
    return { data: { conversationId: conv.id, markedRead: updated.count } };
  }

  @Delete(':messageId')
  @HttpCode(HttpStatus.OK)
  async deleteMessage(
    @CurrentUser() user: NonNullable<RequestWithContext['user']>,
    @Param('messageId') messageId: string,
    @Headers('x-chat-unlock-token') unlockToken?: string,
  ) {
    if (!UUID_REGEX.test(messageId)) {
      throw new BadRequestException({ code: ErrorCode.VALIDATION_ERROR, message: 'Invalid message ID' });
    }
    const msg = await this.prisma.client.message.findUnique({ where: { id: messageId } });
    if (!msg) throw new NotFoundException({ code: ErrorCode.NOT_FOUND, message: 'Message not found' });
    const conv = await this.assertMember(user.userId, msg.conversationId);
    if (conv.isLocked) {
      const ok = verifyUnlockToken(this.appConfig.config.AUTH_CUSTOMER_ACCESS_SECRET, unlockToken, {
        userId: user.userId,
        conversationId: conv.id,
        sessionId: user.sessionId,
      });
      if (!ok) {
        throw new ForbiddenException({ code: 'CHAT_LOCKED', message: 'Unlock conversation before deleting message' });
      }
    }
    if (msg.senderId !== user.userId) {
      throw new ForbiddenException({ code: ErrorCode.FORBIDDEN, message: 'Only message sender can delete message' });
    }
    await this.prisma.client.message.delete({ where: { id: messageId } });
    return { data: { deleted: true, id: messageId } };
  }

  @Post('conversations/:id/lock')
  @Throttle({ default: { ttl: 60_000, limit: 10 } })
  @HttpCode(HttpStatus.OK)
  async enableLock(
    @CurrentUser() user: NonNullable<RequestWithContext['user']>,
    @Param('id') conversationId: string,
    @Body(new ZodValidationPipe(lockPinSchema)) body: z.infer<typeof lockPinSchema>,
  ) {
    const conv = await this.assertMember(user.userId, conversationId);
    // Require current PIN before rotating an existing lock PIN
    if (conv.isLocked && conv.lockPinHash) {
      if (!body.currentPin || !(await verifyPassword(conv.lockPinHash, body.currentPin))) {
        throw new ForbiddenException({
          code: ErrorCode.FORBIDDEN,
          message: 'Current lock PIN is required to change the lock PIN',
        });
      }
    }
    const pinHash = await hashPassword(body.pin);
    await this.prisma.client.conversation.update({
      where: { id: conversationId },
      data: { isLocked: true, lockPinHash: pinHash },
    });
    return { data: { locked: true } };
  }

  @Delete('conversations/:id/lock')
  @Throttle({ default: { ttl: 60_000, limit: 10 } })
  @HttpCode(HttpStatus.OK)
  async removeLock(
    @CurrentUser() user: NonNullable<RequestWithContext['user']>,
    @Param('id') conversationId: string,
    @Body(new ZodValidationPipe(unlockPinSchema)) body: z.infer<typeof unlockPinSchema>,
  ) {
    const conv = await this.assertMember(user.userId, conversationId);
    if (!conv.isLocked || !conv.lockPinHash) {
      return { data: { locked: false } };
    }
    if (!(await verifyPassword(conv.lockPinHash, body.pin))) {
      throw new ForbiddenException({ code: ErrorCode.FORBIDDEN, message: 'Invalid lock PIN' });
    }
    await this.prisma.client.conversation.update({
      where: { id: conversationId },
      data: { isLocked: false, lockPinHash: null },
    });
    return { data: { locked: false } };
  }

  @Post('conversations/:id/unlock')
  @Throttle({ default: { ttl: 60_000, limit: 10 } })
  @HttpCode(HttpStatus.OK)
  async verifyUnlock(
    @CurrentUser() user: NonNullable<RequestWithContext['user']>,
    @Param('id') conversationId: string,
    @Body(new ZodValidationPipe(unlockPinSchema)) body: z.infer<typeof unlockPinSchema>,
  ) {
    const conv = await this.assertMember(user.userId, conversationId);
    if (!conv.lockPinHash || !(await verifyPassword(conv.lockPinHash, body.pin))) {
      throw new ForbiddenException({ code: ErrorCode.FORBIDDEN, message: 'Invalid lock PIN' });
    }
    const unlockToken = signUnlockToken(this.appConfig.config.AUTH_CUSTOMER_ACCESS_SECRET, {
      userId: user.userId,
      conversationId: conv.id,
      sessionId: user.sessionId,
      exp: Date.now() + UNLOCK_TTL_SECONDS * 1000,
    });
    return {
      data: {
        unlocked: true,
        unlockToken,
        expiresInSeconds: UNLOCK_TTL_SECONDS,
      },
    };
  }

  private async assertMember(userId: string, conversationId: string) {
    if (!UUID_REGEX.test(conversationId)) {
      throw new BadRequestException({ code: ErrorCode.VALIDATION_ERROR, message: 'Invalid conversation ID' });
    }
    const conv = await this.prisma.client.conversation.findUnique({ where: { id: conversationId } });
    if (!conv) throw new NotFoundException({ code: ErrorCode.NOT_FOUND, message: 'Conversation not found' });
    if (conv.userAId !== userId && conv.userBId !== userId) {
      throw new ForbiddenException({ code: ErrorCode.FORBIDDEN, message: 'Not a conversation participant' });
    }
    return conv;
  }
}

import { MessagingGateway } from './messaging.gateway.js';

@Module({ controllers: [MessagingController], providers: [MessagingGateway] })
export class MessagingModule {}

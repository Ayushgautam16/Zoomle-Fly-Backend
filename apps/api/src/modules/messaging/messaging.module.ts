import {
  BadRequestException,
  Body,
  Controller,
  ForbiddenException,
  Get,
  HttpCode,
  HttpStatus,
  Inject,
  Module,
  NotFoundException,
  Param,
  Post,
  Query,
} from '@nestjs/common';
import { z } from 'zod';
import { ErrorCode } from '@zoomle/contracts';
import { hashPassword, verifyPassword } from '@zoomle/security';
import { CurrentUser, Realms } from '../../common/auth.guards.js';
import type { RequestWithContext } from '../../common/correlation.middleware.js';
import { ZodValidationPipe } from '../../common/zod-validation.pipe.js';
import { PrismaService } from '../../infra/infra.module.js';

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
});

@Controller('messages')
@Realms('customer')
export class MessagingController {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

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
    const [userAId, userBId] = [user.userId, body.peerUserId].sort() as [string, string];
    const conv = await this.prisma.client.conversation.upsert({
      where: { userAId_userBId: { userAId, userBId } },
      create: { userAId, userBId },
      update: {},
    });
    return { data: { id: conv.id, userAId: conv.userAId, userBId: conv.userBId, isLocked: conv.isLocked } };
  }

  @Get('conversations')
  async list(@CurrentUser() user: NonNullable<RequestWithContext['user']>) {
    const rows = await this.prisma.client.conversation.findMany({
      where: { OR: [{ userAId: user.userId }, { userBId: user.userId }] },
      orderBy: { lastMessageAt: 'desc' },
      take: 40,
      select: { id: true, userAId: true, userBId: true, isLocked: true, lastMessageAt: true },
    });
    return { data: rows };
  }

  @Get('conversations/:id')
  async listMessages(
    @CurrentUser() user: NonNullable<RequestWithContext['user']>,
    @Param('id') conversationId: string,
    @Query('q') q?: string,
  ) {
    const conv = await this.assertMember(user.userId, conversationId);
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
  ) {
    const conv = await this.assertMember(user.userId, conversationId);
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

  @Post('conversations/:id/lock')
  @HttpCode(HttpStatus.OK)
  async enableLock(
    @CurrentUser() user: NonNullable<RequestWithContext['user']>,
    @Param('id') conversationId: string,
    @Body(new ZodValidationPipe(lockPinSchema)) body: z.infer<typeof lockPinSchema>,
  ) {
    await this.assertMember(user.userId, conversationId);
    const pinHash = await hashPassword(body.pin);
    await this.prisma.client.conversation.update({
      where: { id: conversationId },
      data: { isLocked: true, lockPinHash: pinHash },
    });
    return { data: { locked: true } };
  }

  @Post('conversations/:id/unlock')
  @HttpCode(HttpStatus.OK)
  async verifyUnlock(
    @CurrentUser() user: NonNullable<RequestWithContext['user']>,
    @Param('id') conversationId: string,
    @Body(new ZodValidationPipe(lockPinSchema)) body: z.infer<typeof lockPinSchema>,
  ) {
    const conv = await this.assertMember(user.userId, conversationId);
    if (!conv.lockPinHash || !(await verifyPassword(conv.lockPinHash, body.pin))) {
      throw new ForbiddenException({ code: ErrorCode.FORBIDDEN, message: 'Invalid lock PIN' });
    }
    return { data: { unlocked: true } };
  }

  private async assertMember(userId: string, conversationId: string) {
    const conv = await this.prisma.client.conversation.findUnique({ where: { id: conversationId } });
    if (!conv) throw new NotFoundException({ code: ErrorCode.NOT_FOUND, message: 'Conversation not found' });
    if (conv.userAId !== userId && conv.userBId !== userId) {
      throw new ForbiddenException({ code: ErrorCode.FORBIDDEN, message: 'Not a conversation participant' });
    }
    return conv;
  }
}

@Module({ controllers: [MessagingController] })
export class MessagingModule {}

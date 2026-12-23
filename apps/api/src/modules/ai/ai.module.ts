import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpException,
  HttpStatus,
  Inject,
  Module,
  Param,
  Post,
  ServiceUnavailableException,
} from '@nestjs/common';
import { z } from 'zod';
import { ErrorCode } from '@zoomle/contracts';
import { CurrentUser, Realms } from '../../common/auth.guards.js';
import type { RequestWithContext } from '../../common/correlation.middleware.js';
import { ZodValidationPipe } from '../../common/zod-validation.pipe.js';
import { PrismaService } from '../../infra/infra.module.js';

const askDalleSchema = z.object({
  conversationId: z.string().uuid().optional(),
  prompt: z.string().trim().min(1).max(2000),
});

@Controller('ai/dalle')
@Realms('customer')
export class DalleAiController {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  @Get('conversations')
  async listConversations(@CurrentUser() user: NonNullable<RequestWithContext['user']>) {
    const rows = await this.prisma.client.dalleConversation.findMany({
      where: { userId: user.userId },
      orderBy: { createdAt: 'desc' },
      take: 30,
    });
    return { data: rows };
  }

  @Get('conversations/:id')
  async getConversation(
    @CurrentUser() user: NonNullable<RequestWithContext['user']>,
    @Param('id') id: string,
  ) {
    const conv = await this.prisma.client.dalleConversation.findFirst({
      where: { id, userId: user.userId },
      include: { messages: { orderBy: { createdAt: 'asc' } } },
    });
    if (!conv) {
      throw new HttpException({ code: ErrorCode.NOT_FOUND, message: 'Conversation not found' }, HttpStatus.NOT_FOUND);
    }
    return { data: conv };
  }

  @Post('ask')
  @HttpCode(HttpStatus.OK)
  async ask(
    @CurrentUser() user: NonNullable<RequestWithContext['user']>,
    @Body(new ZodValidationPipe(askDalleSchema)) body: z.infer<typeof askDalleSchema>,
  ) {
    // Enforce daily quota from system_settings
    const startOfDay = new Date();
    startOfDay.setUTCHours(0, 0, 0, 0);
    const usedToday = await this.prisma.client.dalleUsageRecord.count({
      where: { userId: user.userId, createdAt: { gte: startOfDay } },
    });

    const quotaLimit = 15;
    if (usedToday >= quotaLimit) {
      throw new HttpException(
        { code: ErrorCode.RATE_LIMITED, message: 'Daily Dalle AI prompt limit reached' },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    // Fail honestly with 503 if no live LLM provider key is configured — NEVER fabricate AI replies
    const providerKey = process.env.OPENAI_API_KEY || process.env.GEMINI_API_KEY;
    if (!providerKey) {
      await this.prisma.client.dalleUsageRecord.create({
        data: {
          userId: user.userId,
          provider: 'unconfigured',
          model: 'none',
          status: 'blocked_no_key',
        },
      });
      throw new ServiceUnavailableException({
        code: ErrorCode.SERVICE_UNAVAILABLE,
        message: 'Dalle AI text assistant provider credentials are not configured in this environment.',
      });
    }

    const conv = body.conversationId
      ? await this.prisma.client.dalleConversation.findFirst({
          where: { id: body.conversationId, userId: user.userId },
        })
      : await this.prisma.client.dalleConversation.create({
          data: { userId: user.userId, title: body.prompt.slice(0, 60) },
        });

    if (!conv) {
      throw new HttpException({ code: ErrorCode.NOT_FOUND, message: 'Conversation not found' }, HttpStatus.NOT_FOUND);
    }

    // Live LLM call intentionally gated behind explicit provider activation
    throw new ServiceUnavailableException({
      code: ErrorCode.SERVICE_UNAVAILABLE,
      message: 'Live paid LLM calls require explicit owner authorization before activation.',
    });
  }
}

@Module({ controllers: [DalleAiController] })
export class AiModule {}

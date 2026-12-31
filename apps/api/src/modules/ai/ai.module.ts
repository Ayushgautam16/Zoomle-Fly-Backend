import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpException,
  HttpStatus,
  Inject,
  Module,
  NotFoundException,
  Param,
  Post,
  Res,
  ServiceUnavailableException,
} from '@nestjs/common';
import type { Response } from 'express';
import { z } from 'zod';
import { ErrorCode } from '@zoomle/contracts';
import { CurrentUser, Realms } from '../../common/auth.guards.js';
import type { RequestWithContext } from '../../common/correlation.middleware.js';
import { ZodValidationPipe } from '../../common/zod-validation.pipe.js';
import { PrismaService } from '../../infra/infra.module.js';

const askDalleSchema = z.object({
  conversationId: z.string().uuid().optional(),
  prompt: z.string().trim().min(1).max(2000),
  language: z.enum(['en', 'hi', 'ne']).default('en'),
});

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function resolveAiProviderConfig() {
  const liveEnabled = process.env.AI_LIVE_ENABLED === 'true';
  const geminiKey = process.env.GEMINI_API_KEY?.trim();
  const openaiKey = process.env.OPENAI_API_KEY?.trim();
  if (geminiKey) {
    return {
      configured: true,
      liveEnabled,
      provider: 'gemini' as const,
      model: process.env.GEMINI_MODEL?.trim() || 'unverified-model-unset',
      apiKey: geminiKey,
    };
  }
  if (openaiKey) {
    return {
      configured: true,
      liveEnabled,
      provider: 'openai' as const,
      model: process.env.OPENAI_MODEL?.trim() || 'unverified-model-unset',
      apiKey: openaiKey,
    };
  }
  return {
    configured: false,
    liveEnabled: false,
    provider: 'unconfigured' as const,
    model: 'none',
    apiKey: '',
  };
}

@Controller('ai/dalle')
@Realms('customer')
export class DalleAiController {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  private async getQuotaForUser(userId: string) {
    const [setting, activeSub] = await Promise.all([
      this.prisma.client.systemSetting.findUnique({ where: { key: 'ai.dalle.quotas' } }),
      this.prisma.client.subscriptionEntitlement.findFirst({
        where: { userId, status: 'active', expiresAt: { gt: new Date() } },
      }),
    ]);
    const val = (setting?.value ?? {}) as {
      freeDailyPrompts?: number;
      premiumDailyPrompts?: number;
      maxOutputTokens?: number;
    };
    const isPremium = Boolean(activeSub);
    const dailyLimit = isPremium
      ? Math.max(0, Number(val.premiumDailyPrompts ?? 150))
      : Math.max(0, Number(val.freeDailyPrompts ?? 15));
    const maxOutputTokens = Math.min(1000, Math.max(64, Number(val.maxOutputTokens ?? 600)));

    const startOfDay = new Date();
    startOfDay.setUTCHours(0, 0, 0, 0);
    const usedToday = await this.prisma.client.dalleUsageRecord.count({
      where: {
        userId,
        status: 'completed',
        createdAt: { gte: startOfDay },
      },
    });
    return { isPremium, dailyLimit, usedToday, remaining: Math.max(0, dailyLimit - usedToday), maxOutputTokens };
  }

  @Get('status')
  async status() {
    const cfg = resolveAiProviderConfig();
    return {
      data: {
        configured: cfg.configured,
        liveEnabled: cfg.liveEnabled,
        provider: cfg.provider,
        model: cfg.model,
        mode: cfg.configured && cfg.liveEnabled ? 'live' : 'unconfigured',
        disclaimer: cfg.configured && cfg.liveEnabled
          ? 'Live AI text assistant enabled.'
          : 'Live AI provider credentials are not activated in this environment. No fabricated AI answers are returned.',
      },
    };
  }

  @Get('quota')
  async quota(@CurrentUser() user: NonNullable<RequestWithContext['user']>) {
    const q = await this.getQuotaForUser(user.userId);
    return { data: q };
  }

  @Post('conversations')
  async createConversation(
    @CurrentUser() user: NonNullable<RequestWithContext['user']>,
    @Body(new ZodValidationPipe(z.object({ title: z.string().trim().min(1).max(80).default('New Zora Chat') })))
    body: { title: string },
  ) {
    const conv = await this.prisma.client.dalleConversation.create({
      data: { userId: user.userId, title: body.title },
    });
    return { data: conv };
  }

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
    if (!UUID_REGEX.test(id)) {
      throw new NotFoundException({ code: ErrorCode.NOT_FOUND, message: 'Conversation not found' });
    }
    const conv = await this.prisma.client.dalleConversation.findFirst({
      where: { id, userId: user.userId },
      include: { messages: { orderBy: { createdAt: 'asc' } } },
    });
    if (!conv) {
      throw new HttpException({ code: ErrorCode.NOT_FOUND, message: 'Conversation not found' }, HttpStatus.NOT_FOUND);
    }
    return { data: conv };
  }

  @Delete('conversations/:id')
  @HttpCode(HttpStatus.OK)
  async deleteConversation(
    @CurrentUser() user: NonNullable<RequestWithContext['user']>,
    @Param('id') id: string,
  ) {
    if (!UUID_REGEX.test(id)) {
      throw new NotFoundException({ code: ErrorCode.NOT_FOUND, message: 'Conversation not found' });
    }
    const existing = await this.prisma.client.dalleConversation.findFirst({
      where: { id, userId: user.userId },
    });
    if (!existing) {
      throw new NotFoundException({ code: ErrorCode.NOT_FOUND, message: 'Conversation not found' });
    }
    await this.prisma.client.dalleConversation.delete({ where: { id } });
    return { data: { deleted: true, id } };
  }

  @Post('ask')
  @HttpCode(HttpStatus.OK)
  async ask(
    @CurrentUser() user: NonNullable<RequestWithContext['user']>,
    @Body(new ZodValidationPipe(askDalleSchema)) body: z.infer<typeof askDalleSchema>,
    @Res({ passthrough: true }) res: Response,
  ) {
    const quota = await this.getQuotaForUser(user.userId);
    if (quota.usedToday >= quota.dailyLimit) {
      throw new HttpException(
        { code: ErrorCode.RATE_LIMITED, message: 'Daily Zora AI prompt limit reached' },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    const cfg = resolveAiProviderConfig();
    if (!cfg.configured || !cfg.liveEnabled || cfg.model === 'unverified-model-unset') {
      throw new ServiceUnavailableException({
        code: ErrorCode.SERVICE_UNAVAILABLE,
        message: !cfg.configured
          ? 'Zora AI text assistant provider credentials are not configured in this environment.'
          : 'Live paid LLM calls require explicit owner authorization (AI_LIVE_ENABLED=true and verified model ID).',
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
      throw new NotFoundException({ code: ErrorCode.NOT_FOUND, message: 'Conversation not found' });
    }

    const priorMessages = await this.prisma.client.dalleMessage.findMany({
      where: { conversationId: conv.id },
      orderBy: { createdAt: 'desc' },
      take: 16,
      select: { role: true, content: true },
    });
    const history = priorMessages.reverse();

    const systemPrompt = `You are Zora AI, the helpful text-only assistant inside Zoomlefly (social, video, learning, events, and quizzes app for India and Nepal). Respond concisely in ${body.language === 'hi' ? 'Hindi' : body.language === 'ne' ? 'Nepali' : 'English'}. Never claim to generate images or audio.`;

    let replyText = '';
    let inputTokens = 0;
    let outputTokens = 0;

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 15_000);
    // Node.js 16+/26 fires req 'close' once body is read; res 'close' with !writableEnded is the true client disconnect.
    const onClose = () => {
      if (!res.writableEnded) controller.abort();
    };
    res.on('close', onClose);
    try {
      if (cfg.provider === 'gemini') {
        const contents = [
          ...history.map((m) => ({
            role: m.role === 'assistant' ? 'model' : 'user',
            parts: [{ text: m.content }],
          })),
          { role: 'user', parts: [{ text: body.prompt }] },
        ];
        const res = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(cfg.model)}:generateContent`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'x-goog-api-key': cfg.apiKey },
            body: JSON.stringify({
              systemInstruction: { parts: [{ text: systemPrompt }] },
              contents,
              generationConfig: { maxOutputTokens: quota.maxOutputTokens },
            }),
            signal: controller.signal,
          },
        );
        if (!res.ok) {
          throw new Error(`Gemini HTTP ${res.status}`);
        }
        const json = (await res.json()) as {
          candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
          usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number };
        };
        replyText = json.candidates?.[0]?.content?.parts?.[0]?.text?.trim() ?? '';
        inputTokens = json.usageMetadata?.promptTokenCount ?? 0;
        outputTokens = json.usageMetadata?.candidatesTokenCount ?? 0;
      } else {
        const messages = [
          { role: 'system', content: systemPrompt },
          ...history.map((m) => ({ role: m.role === 'assistant' ? 'assistant' : 'user', content: m.content })),
          { role: 'user', content: body.prompt },
        ];
        const res = await fetch('https://api.openai.com/v1/chat/completions', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${cfg.apiKey}` },
          body: JSON.stringify({
            model: cfg.model,
            messages,
            max_tokens: quota.maxOutputTokens,
          }),
          signal: controller.signal,
        });
        if (!res.ok) {
          throw new Error(`OpenAI HTTP ${res.status}`);
        }
        const json = (await res.json()) as {
          choices?: Array<{ message?: { content?: string } }>;
          usage?: { prompt_tokens?: number; completion_tokens?: number };
        };
        replyText = json.choices?.[0]?.message?.content?.trim() ?? '';
        inputTokens = json.usage?.prompt_tokens ?? 0;
        outputTokens = json.usage?.completion_tokens ?? 0;
      }
    } catch {
      await this.prisma.client.dalleUsageRecord.create({
        data: { userId: user.userId, provider: cfg.provider, model: cfg.model, status: 'provider_error' },
      });
      throw new ServiceUnavailableException({
        code: ErrorCode.SERVICE_UNAVAILABLE,
        message: 'AI provider request failed or timed out. Please retry.',
      });
    } finally {
      res.off('close', onClose);
      clearTimeout(timeout);
    }

    const [, assistantMsg] = await this.prisma.client.$transaction([
      this.prisma.client.dalleMessage.create({ data: { conversationId: conv.id, role: 'user', content: body.prompt } }),
      this.prisma.client.dalleMessage.create({ data: { conversationId: conv.id, role: 'assistant', content: replyText } }),
      this.prisma.client.dalleUsageRecord.create({
        data: {
          userId: user.userId,
          provider: cfg.provider,
          model: cfg.model,
          inputTokens,
          outputTokens,
          status: 'completed',
        },
      }),
    ]);

    return {
      data: {
        conversationId: conv.id,
        message: assistantMsg,
        provider: cfg.provider,
        remainingToday: Math.max(0, quota.remaining - 1),
      },
    };
  }
}

@Module({ controllers: [DalleAiController] })
export class AiModule {}

import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Inject,
  Module,
  NotFoundException,
  Param,
  Post,
} from '@nestjs/common';
import { z } from 'zod';
import type { Prisma } from '@zoomle/database';
import { ErrorCode } from '@zoomle/contracts';
import { AdminRoles, CurrentUser, Realms, RequireMfa } from '../../common/auth.guards.js';
import type { RequestWithContext } from '../../common/correlation.middleware.js';
import { ZodValidationPipe } from '../../common/zod-validation.pipe.js';
import { PrismaService } from '../../infra/infra.module.js';

const createChallengeSchema = z.object({
  kind: z.enum(['quiz', 'puzzle', 'task']).default('quiz'),
  title: z.string().trim().min(2).max(160),
  description: z.string().trim().max(1000).optional(),
  maxAttempts: z.number().int().min(1).max(10).default(1),
  questions: z
    .array(
      z.object({
        prompt: z.string().trim().min(1).max(1000),
        options: z.array(z.string().trim().min(1).max(200)).min(2).max(6),
        correctOption: z.string().trim().min(1).max(200),
        points: z.number().int().min(1).max(100).default(10),
      }),
    )
    .min(1)
    .max(30),
});

const submitAttemptSchema = z.object({
  answers: z.record(z.string().uuid(), z.string().max(200)),
});

@Controller('challenges')
@Realms('customer')
export class ChallengesController {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  @Get()
  async list() {
    const rows = await this.prisma.client.challenge.findMany({
      where: { status: 'published' },
      orderBy: { createdAt: 'desc' },
      take: 40,
      select: { id: true, kind: true, title: true, description: true, maxAttempts: true, createdAt: true },
    });
    return { data: rows };
  }

  @Get('leaderboard')
  async leaderboard() {
    const grouped = await this.prisma.client.challengeAttempt.groupBy({
      by: ['userId'],
      _sum: { score: true },
      _count: { id: true },
      orderBy: { _sum: { score: 'desc' } },
      take: 25,
    });
    const userIds = grouped.map((g) => g.userId);
    const profiles = userIds.length
      ? await this.prisma.client.userProfile.findMany({
          where: { userId: { in: userIds } },
          select: { userId: true, handle: true, displayName: true, avatarAssetId: true },
        })
      : [];
    const pMap = new Map(profiles.map((p) => [p.userId, p]));
    return {
      data: grouped.map((g, idx) => {
        const p = pMap.get(g.userId);
        return {
          rank: idx + 1,
          userId: g.userId,
          handle: p?.handle ?? 'member',
          displayName: p?.displayName ?? 'Zoomlefly Member',
          avatarUrl: p?.avatarAssetId ? `/api/v1/media/${p.avatarAssetId}` : null,
          totalScore: g._sum.score ?? 0,
          attemptsCount: g._count.id,
        };
      }),
    };
  }

  @Get(':id')
  async detail(@Param('id') id: string) {
    const ch = await this.prisma.client.challenge.findUnique({
      where: { id },
      include: {
        questions: {
          orderBy: { sortOrder: 'asc' },
          // NEVER expose correctOption before submission!
          select: { id: true, prompt: true, options: true, points: true, sortOrder: true },
        },
      },
    });
    if (!ch || ch.status !== 'published') {
      throw new NotFoundException({ code: ErrorCode.NOT_FOUND, message: 'Challenge not found' });
    }
    return { data: ch };
  }

  @Post(':id/submit')
  @HttpCode(HttpStatus.OK)
  async submit(
    @CurrentUser() user: NonNullable<RequestWithContext['user']>,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(submitAttemptSchema)) body: z.infer<typeof submitAttemptSchema>,
  ) {
    const ch = await this.prisma.client.challenge.findUnique({
      where: { id },
      include: { questions: true },
    });
    if (!ch || ch.status !== 'published') {
      throw new NotFoundException({ code: ErrorCode.NOT_FOUND, message: 'Challenge not found' });
    }

    const attemptsCount = await this.prisma.client.challengeAttempt.count({
      where: { challengeId: id, userId: user.userId },
    });
    if (attemptsCount >= ch.maxAttempts) {
      throw new ConflictException({ code: ErrorCode.CONFLICT, message: 'Maximum challenge attempts reached' });
    }

    let score = 0;
    let maxScore = 0;
    for (const q of ch.questions) {
      maxScore += q.points;
      if (body.answers[q.id] === q.correctOption) {
        score += q.points;
      }
    }

    const attempt = await this.prisma.client.challengeAttempt.create({
      data: {
        challengeId: id,
        userId: user.userId,
        answers: body.answers as Prisma.InputJsonValue,
        score,
        maxScore,
      },
    });
    return { data: attempt };
  }

  @Get('history/me')
  async myHistory(@CurrentUser() user: NonNullable<RequestWithContext['user']>) {
    const rows = await this.prisma.client.challengeAttempt.findMany({
      where: { userId: user.userId },
      orderBy: { submittedAt: 'desc' },
      take: 40,
      include: { challenge: { select: { title: true, kind: true } } },
    });
    return { data: rows };
  }
}

@Controller('admin/challenges')
@Realms('admin')
@RequireMfa()
@AdminRoles('super_admin', 'moderator')
export class AdminChallengesController {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  @Post()
  async create(@Body(new ZodValidationPipe(createChallengeSchema)) body: z.infer<typeof createChallengeSchema>) {
    for (const q of body.questions) {
      if (!q.options.includes(q.correctOption)) {
        throw new BadRequestException({
          code: ErrorCode.VALIDATION_ERROR,
          message: 'correctOption must match one of the provided options',
        });
      }
    }
    const ch = await this.prisma.client.challenge.create({
      data: {
        kind: body.kind,
        title: body.title,
        description: body.description ?? null,
        maxAttempts: body.maxAttempts,
        questions: {
          create: body.questions.map((q, idx) => ({
            prompt: q.prompt,
            options: q.options as Prisma.InputJsonValue,
            correctOption: q.correctOption,
            points: q.points,
            sortOrder: idx,
          })),
        },
      },
      include: { questions: true },
    });
    return { data: ch };
  }
}

@Module({ controllers: [ChallengesController, AdminChallengesController] })
export class ChallengesModule {}

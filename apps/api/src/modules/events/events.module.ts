import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Delete,
  ForbiddenException,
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
import { ErrorCode } from '@zoomle/contracts';
import { CurrentUser, Realms } from '../../common/auth.guards.js';
import type { RequestWithContext } from '../../common/correlation.middleware.js';
import { ZodValidationPipe } from '../../common/zod-validation.pipe.js';
import { PrismaService } from '../../infra/infra.module.js';

const createEventSchema = z.object({
  title: z.string().trim().min(2).max(160),
  description: z.string().trim().max(2000).optional(),
  venue: z.string().trim().min(2).max(200),
  startsAt: z.string().datetime(),
  endsAt: z.string().datetime(),
  timezone: z.string().trim().max(60).default('Asia/Kathmandu'),
  capacity: z.number().int().min(1).max(100000),
});

@Controller('events')
@Realms('customer')
export class EventsController {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  @Post()
  async create(
    @CurrentUser() user: NonNullable<RequestWithContext['user']>,
    @Body(new ZodValidationPipe(createEventSchema)) body: z.infer<typeof createEventSchema>,
  ) {
    const startsAt = new Date(body.startsAt);
    const endsAt = new Date(body.endsAt);
    if (endsAt <= startsAt) {
      throw new BadRequestException({ code: ErrorCode.VALIDATION_ERROR, message: 'endsAt must be after startsAt' });
    }
    const event = await this.prisma.client.event.create({
      data: {
        organizerId: user.userId,
        title: body.title,
        description: body.description ?? null,
        venue: body.venue,
        startsAt,
        endsAt,
        timezone: body.timezone,
        capacity: body.capacity,
      },
    });
    return { data: event };
  }

  @Get()
  async list() {
    const rows = await this.prisma.client.event.findMany({
      where: { status: 'published' },
      orderBy: { startsAt: 'asc' },
      take: 40,
    });
    return { data: rows };
  }

  @Post(':id/register')
  @HttpCode(HttpStatus.OK)
  async register(@CurrentUser() user: NonNullable<RequestWithContext['user']>, @Param('id') id: string) {
    const result = await this.prisma.client.$transaction(async (tx) => {
      const existing = await tx.eventRegistration.findUnique({
        where: { eventId_userId: { eventId: id, userId: user.userId } },
      });
      if (existing) return { alreadyRegistered: true };

      // Atomic capacity check prevents overbooking race conditions
      const updatedCount = await tx.$executeRaw`
        UPDATE events
        SET registered_count = registered_count + 1
        WHERE id = ${id}::uuid AND status = 'published' AND registered_count < capacity
      `;
      if (updatedCount !== 1) {
        const exists = await tx.event.findUnique({ where: { id }, select: { id: true } });
        if (!exists) throw new NotFoundException({ code: ErrorCode.NOT_FOUND, message: 'Event not found' });
        throw new ConflictException({ code: ErrorCode.CONFLICT, message: 'Event is at full capacity' });
      }
      await tx.eventRegistration.create({ data: { eventId: id, userId: user.userId } });
      return { alreadyRegistered: false };
    });
    return { data: { registered: true, eventId: id, ...result } };
  }

  @Delete(':id/register')
  async cancel(@CurrentUser() user: NonNullable<RequestWithContext['user']>, @Param('id') id: string) {
    await this.prisma.client.$transaction(async (tx) => {
      const del = await tx.eventRegistration.deleteMany({ where: { eventId: id, userId: user.userId } });
      if (del.count === 1) {
        await tx.$executeRaw`UPDATE events SET registered_count = GREATEST(0, registered_count - 1) WHERE id = ${id}::uuid`;
      }
    });
    return { data: { registered: false, eventId: id } };
  }

  @Get(':id/attendees')
  async attendees(@CurrentUser() user: NonNullable<RequestWithContext['user']>, @Param('id') id: string) {
    const event = await this.prisma.client.event.findUnique({ where: { id }, select: { id: true, organizerId: true } });
    if (!event) throw new NotFoundException({ code: ErrorCode.NOT_FOUND, message: 'Event not found' });
    if (event.organizerId !== user.userId) {
      throw new ForbiddenException({ code: ErrorCode.FORBIDDEN, message: 'Only event organizer can view attendees' });
    }
    const regs = await this.prisma.client.eventRegistration.findMany({
      where: { eventId: id },
      orderBy: { registeredAt: 'desc' },
      take: 100,
      select: { userId: true, registeredAt: true },
    });
    const userIds = regs.map((r) => r.userId);
    const profiles = userIds.length
      ? await this.prisma.client.userProfile.findMany({
          where: { userId: { in: userIds } },
          select: { userId: true, handle: true, displayName: true },
        })
      : [];
    const pMap = new Map(profiles.map((p) => [p.userId, p]));
    return {
      data: regs.map((r) => {
        const p = pMap.get(r.userId);
        return {
          userId: r.userId,
          handle: p?.handle ?? 'member',
          displayName: p?.displayName ?? 'Zoomlefly Member',
          registeredAt: r.registeredAt,
        };
      }),
    };
  }
}

@Module({ controllers: [EventsController] })
export class EventsModule {}

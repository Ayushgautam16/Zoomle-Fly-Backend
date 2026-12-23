import { Body, Controller, Get, Inject, Module, Param, Put, Query, Req } from '@nestjs/common';
import type { Prisma } from '@zoomle/database';
import {
  cursorQuerySchema,
  updateSystemSettingSchema,
  type CursorQueryInput,
  type UpdateSystemSettingInput,
} from '@zoomle/contracts';
import { AdminRoles, CurrentUser, Realms, RequireMfa } from '../../common/auth.guards.js';
import type { RequestWithContext } from '../../common/correlation.middleware.js';
import { ZodValidationPipe } from '../../common/zod-validation.pipe.js';
import { PrismaService } from '../../infra/infra.module.js';
import { AuditModule, AuditService } from '../audit/audit.module.js';

@Controller('admin/system-settings')
@Realms('admin')
@RequireMfa()
@AdminRoles('super_admin')
export class AdminSettingsController {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {}

  @Get()
  async list() {
    const items = await this.prisma.client.systemSetting.findMany({
      orderBy: { key: 'asc' },
    });
    return { data: items };
  }

  @Put(':key')
  async upsert(
    @Param('key') key: string,
    @Body(new ZodValidationPipe(updateSystemSettingSchema)) body: UpdateSystemSettingInput,
    @CurrentUser() user: NonNullable<RequestWithContext['user']>,
    @Req() req: RequestWithContext,
  ) {
    const updated = await this.prisma.client.systemSetting.upsert({
      where: { key },
      create: {
        key,
        value: body.value as Prisma.InputJsonValue,
        description: body.description,
        updatedBy: user.userId,
      },
      update: {
        value: body.value as Prisma.InputJsonValue,
        ...(body.description !== undefined ? { description: body.description } : {}),
        updatedBy: user.userId,
      },
    });

    await this.audit.record({
      actorUserId: user.userId,
      action: 'admin.system_setting.updated',
      targetType: 'system_setting',
      targetId: key,
      metadata: { key },
      ipInet: req.ip,
    });

    return { data: updated };
  }
}

@Controller('admin/users')
@Realms('admin')
@RequireMfa()
@AdminRoles('super_admin', 'moderator', 'support_agent')
export class AdminUsersController {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  @Get()
  async list(@Query(new ZodValidationPipe(cursorQuerySchema)) query: CursorQueryInput) {
    const rows = await this.prisma.client.user.findMany({
      take: query.limit + 1,
      ...(query.cursor ? { cursor: { id: query.cursor }, skip: 1 } : {}),
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      select: {
        id: true,
        email: true,
        emailVerifiedAt: true,
        role: true,
        preferredLanguage: true,
        status: true,
        createdAt: true,
        profile: {
          select: { handle: true, displayName: true },
        },
        adminUser: {
          select: { adminRole: true, mfaEnabled: true, isActive: true },
        },
        advertiserAccount: {
          select: { businessName: true, countryCode: true, approvalStatus: true },
        },
      },
    });

    const hasMore = rows.length > query.limit;
    const data = hasMore ? rows.slice(0, query.limit) : rows;
    return {
      data,
      pagination: {
        nextCursor: hasMore ? (data[data.length - 1]?.id ?? null) : null,
        hasMore,
        limit: query.limit,
      },
    };
  }
}

@Module({
  imports: [AuditModule],
  controllers: [AdminSettingsController, AdminUsersController],
})
export class AdminModule {}

import { Body, Controller, Get, Inject, Module, Param, Put, Req } from '@nestjs/common';
import type { Prisma } from '@zoomle/database';
import { updateSystemSettingSchema, type UpdateSystemSettingInput } from '@zoomle/contracts';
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

@Module({
  imports: [AuditModule],
  controllers: [AdminSettingsController],
})
export class AdminModule {}

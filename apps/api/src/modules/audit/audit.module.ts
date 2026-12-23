import { Controller, Get, Inject, Injectable, Module, Query } from '@nestjs/common';
import { cursorQuerySchema, type CursorQueryInput } from '@zoomle/contracts';
import type { Prisma } from '@zoomle/database';
import { AdminRoles, Realms, RequireMfa } from '../../common/auth.guards.js';
import { ZodValidationPipe } from '../../common/zod-validation.pipe.js';
import { PrismaService } from '../../infra/infra.module.js';

export interface AuditEntryInput {
  actorUserId: string;
  action: string;
  targetType: string;
  targetId?: string;
  metadata?: Record<string, unknown>;
  ipInet?: string;
}

@Injectable()
export class AuditService {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  async record(entry: AuditEntryInput): Promise<void> {
    await this.prisma.client.adminAuditLog.create({
      data: {
        actorUserId: entry.actorUserId,
        action: entry.action,
        targetType: entry.targetType,
        targetId: entry.targetId,
        metadata: (entry.metadata ?? {}) as Prisma.InputJsonValue,
        ipInet: entry.ipInet,
      },
    });
  }

  async list(limit = 20, cursor?: string) {
    const safeLimit = Math.min(Math.max(Math.trunc(limit), 1), 50);
    const rows = await this.prisma.client.adminAuditLog.findMany({
      take: safeLimit + 1,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      select: {
        id: true,
        actorUserId: true,
        action: true,
        targetType: true,
        targetId: true,
        metadata: true,
        createdAt: true,
      },
    });
    const hasMore = rows.length > safeLimit;
    const data = hasMore ? rows.slice(0, safeLimit) : rows;
    return {
      data,
      pagination: {
        nextCursor: hasMore ? (data[data.length - 1]?.id ?? null) : null,
        hasMore,
        limit: safeLimit,
      },
    };
  }
}

@Controller('admin/audit-logs')
@Realms('admin')
@RequireMfa()
@AdminRoles('super_admin', 'moderator', 'finance_ops', 'support_agent')
export class AuditController {
  constructor(@Inject(AuditService) private readonly auditService: AuditService) {}

  @Get()
  async list(@Query(new ZodValidationPipe(cursorQuerySchema)) query: CursorQueryInput) {
    return this.auditService.list(query.limit, query.cursor);
  }
}

@Module({
  controllers: [AuditController],
  providers: [AuditService],
  exports: [AuditService],
})
export class AuditModule {}

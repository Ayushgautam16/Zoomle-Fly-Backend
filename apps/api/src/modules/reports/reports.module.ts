import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Inject,
  Injectable,
  Module,
  NotFoundException,
  Param,
  Patch,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import {
  createReportSchema,
  cursorQuerySchema,
  ErrorCode,
  reviewReportSchema,
  type CreateReportInput,
  type CursorQueryInput,
  type ReviewReportInput,
} from '@zoomle/contracts';
import { AdminRoles, CurrentUser, Realms, RequireMfa } from '../../common/auth.guards.js';
import type { RequestWithContext } from '../../common/correlation.middleware.js';
import { ZodValidationPipe } from '../../common/zod-validation.pipe.js';
import { PrismaService } from '../../infra/infra.module.js';
import { AuditModule, AuditService } from '../audit/audit.module.js';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

@Injectable()
export class ReportsService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {}

  async create(reporterUserId: string, input: CreateReportInput) {
    return this.prisma.client.abuseReport.create({
      data: {
        reporterUserId,
        targetType: input.targetType,
        targetId: input.targetId,
        reason: input.reason,
        details: input.details ?? null,
      },
      select: {
        id: true,
        targetType: true,
        targetId: true,
        reason: true,
        status: true,
        createdAt: true,
      },
    });
  }

  async listForAdmin(query: CursorQueryInput) {
    const rows = await this.prisma.client.abuseReport.findMany({
      take: query.limit + 1,
      ...(query.cursor ? { cursor: { id: query.cursor }, skip: 1 } : {}),
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      select: {
        id: true,
        reporterUserId: true,
        targetType: true,
        targetId: true,
        reason: true,
        details: true,
        status: true,
        reviewedBy: true,
        reviewedAt: true,
        resolutionNote: true,
        createdAt: true,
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

  async review(reportId: string, adminUserId: string, input: ReviewReportInput, ipInet?: string) {
    if (!UUID_REGEX.test(reportId)) {
      throw new BadRequestException({
        code: ErrorCode.VALIDATION_ERROR,
        message: 'Invalid report identifier',
      });
    }
    const existing = await this.prisma.client.abuseReport.findUnique({ where: { id: reportId } });
    if (!existing) {
      throw new NotFoundException({ code: ErrorCode.NOT_FOUND, message: 'Report not found' });
    }

    const updated = await this.prisma.client.abuseReport.update({
      where: { id: reportId },
      data: {
        status: input.status,
        reviewedBy: adminUserId,
        reviewedAt: new Date(),
        resolutionNote: input.resolutionNote ?? null,
      },
    });

    await this.audit.record({
      actorUserId: adminUserId,
      action: 'admin.report.reviewed',
      targetType: 'abuse_report',
      targetId: reportId,
      metadata: { status: input.status },
      ipInet,
    });

    return updated;
  }
}

@Controller('reports')
@Realms('customer')
export class ReportsController {
  constructor(@Inject(ReportsService) private readonly reportsService: ReportsService) {}

  @Post()
  async create(
    @CurrentUser() user: NonNullable<RequestWithContext['user']>,
    @Body(new ZodValidationPipe(createReportSchema)) body: CreateReportInput,
  ) {
    return { data: await this.reportsService.create(user.userId, body) };
  }
}

@Controller('admin/reports')
@Realms('admin')
@RequireMfa()
@AdminRoles('super_admin', 'moderator', 'support_agent')
export class AdminReportsController {
  constructor(@Inject(ReportsService) private readonly reportsService: ReportsService) {}

  @Get()
  async list(@Query(new ZodValidationPipe(cursorQuerySchema)) query: CursorQueryInput) {
    return this.reportsService.listForAdmin(query);
  }

  @Patch(':id')
  async review(
    @Param('id') id: string,
    @Body(new ZodValidationPipe(reviewReportSchema)) body: ReviewReportInput,
    @CurrentUser() user: NonNullable<RequestWithContext['user']>,
    @Req() req: RequestWithContext,
  ) {
    return { data: await this.reportsService.review(id, user.userId, body, req.ip) };
  }
}

@Module({
  imports: [AuditModule],
  controllers: [ReportsController, AdminReportsController],
  providers: [ReportsService],
})
export class ReportsModule {}

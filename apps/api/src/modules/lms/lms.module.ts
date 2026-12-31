import {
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
} from '@nestjs/common';
import { z } from 'zod';
import { ErrorCode } from '@zoomle/contracts';
import { CurrentUser, Realms } from '../../common/auth.guards.js';
import type { RequestWithContext } from '../../common/correlation.middleware.js';
import { ZodValidationPipe } from '../../common/zod-validation.pipe.js';
import { PrismaService } from '../../infra/infra.module.js';

const createCourseSchema = z.object({
  title: z.string().trim().min(2).max(160),
  description: z.string().trim().max(2000).optional(),
  category: z.string().trim().max(40).default('general'),
  isPremium: z.boolean().default(false),
});

const createLessonSchema = z.object({
  title: z.string().trim().min(2).max(160),
  contentType: z.enum(['text', 'video']).default('text'),
  body: z.string().max(10000).optional(),
  sortOrder: z.number().int().min(0).default(0),
});

@Controller('courses')
@Realms('customer')
export class LmsController {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  @Post()
  async createCourse(
    @CurrentUser() user: NonNullable<RequestWithContext['user']>,
    @Body(new ZodValidationPipe(createCourseSchema)) body: z.infer<typeof createCourseSchema>,
  ) {
    const course = await this.prisma.client.course.create({
      data: {
        instructorId: user.userId,
        title: body.title,
        description: body.description ?? null,
        category: body.category,
        isPremium: body.isPremium,
      },
    });
    return { data: course };
  }

  @Get()
  async listCourses() {
    const rows = await this.prisma.client.course.findMany({
      where: { status: 'published' },
      orderBy: { createdAt: 'desc' },
      take: 40,
      include: { _count: { select: { lessons: true, enrollments: true } } },
    });
    return { data: rows };
  }

  @Get('achievements/me')
  async myAchievements(@CurrentUser() user: NonNullable<RequestWithContext['user']>) {
    const enrollments = await this.prisma.client.courseEnrollment.findMany({
      where: { userId: user.userId },
      orderBy: { enrolledAt: 'desc' },
      include: { course: { select: { id: true, title: true, category: true } } },
    });
    const completed = enrollments.filter((e) => e.progressPct >= 100);
    return {
      data: {
        enrolledCount: enrollments.length,
        completedCount: completed.length,
        achievements: completed.map((e) => ({
          courseId: e.courseId,
          title: e.course.title,
          category: e.course.category,
          progressPct: e.progressPct,
          badge: 'Course Completed',
        })),
      },
    };
  }

  @Get(':id')
  async getCourse(@CurrentUser() user: NonNullable<RequestWithContext['user']>, @Param('id') id: string) {
    const course = await this.prisma.client.course.findUnique({
      where: { id },
      include: { lessons: { orderBy: { sortOrder: 'asc' } } },
    });
    if (!course) throw new NotFoundException({ code: ErrorCode.NOT_FOUND, message: 'Course not found' });
    if (course.isPremium && course.instructorId !== user.userId) {
      const ent = await this.prisma.client.subscriptionEntitlement.findFirst({
        where: { userId: user.userId, status: 'active', expiresAt: { gt: new Date() } },
      });
      if (!ent) {
        return {
          data: {
            ...course,
            lessons: course.lessons.map((l) => ({ id: l.id, title: l.title, sortOrder: l.sortOrder, locked: true })),
          },
        };
      }
    }
    return { data: course };
  }

  @Post(':id/lessons')
  async addLesson(
    @CurrentUser() user: NonNullable<RequestWithContext['user']>,
    @Param('id') courseId: string,
    @Body(new ZodValidationPipe(createLessonSchema)) body: z.infer<typeof createLessonSchema>,
  ) {
    const course = await this.prisma.client.course.findUnique({ where: { id: courseId } });
    if (!course) throw new NotFoundException({ code: ErrorCode.NOT_FOUND, message: 'Course not found' });
    if (course.instructorId !== user.userId) {
      throw new ForbiddenException({ code: ErrorCode.FORBIDDEN, message: 'Only course instructor can add lessons' });
    }
    const lesson = await this.prisma.client.courseLesson.create({
      data: {
        courseId,
        title: body.title,
        contentType: body.contentType,
        body: body.body ?? null,
        sortOrder: body.sortOrder,
      },
    });
    return { data: lesson };
  }

  @Post(':id/enroll')
  @HttpCode(HttpStatus.OK)
  async enroll(@CurrentUser() user: NonNullable<RequestWithContext['user']>, @Param('id') courseId: string) {
    const course = await this.prisma.client.course.findUnique({ where: { id: courseId } });
    if (!course) throw new NotFoundException({ code: ErrorCode.NOT_FOUND, message: 'Course not found' });
    if (course.isPremium) {
      const ent = await this.prisma.client.subscriptionEntitlement.findFirst({
        where: { userId: user.userId, status: 'active', expiresAt: { gt: new Date() } },
      });
      if (!ent) {
        throw new ForbiddenException({ code: ErrorCode.FORBIDDEN, message: 'Active Premium subscription required' });
      }
    }
    const row = await this.prisma.client.courseEnrollment.upsert({
      where: { courseId_userId: { courseId, userId: user.userId } },
      create: { courseId, userId: user.userId, progressPct: 0 },
      update: {},
    });
    return { data: row };
  }

  @Post(':courseId/lessons/:lessonId/complete')
  @HttpCode(HttpStatus.OK)
  async completeLesson(
    @CurrentUser() user: NonNullable<RequestWithContext['user']>,
    @Param('courseId') courseId: string,
    @Param('lessonId') lessonId: string,
  ) {
    const enrollment = await this.prisma.client.courseEnrollment.findUnique({
      where: { courseId_userId: { courseId, userId: user.userId } },
    });
    if (!enrollment) {
      throw new ForbiddenException({ code: ErrorCode.FORBIDDEN, message: 'Enroll in the course first' });
    }
    await this.prisma.client.lessonProgress.upsert({
      where: { lessonId_userId: { lessonId, userId: user.userId } },
      create: { lessonId, userId: user.userId },
      update: {},
    });
    const [totalLessons, doneCount] = await Promise.all([
      this.prisma.client.courseLesson.count({ where: { courseId } }),
      this.prisma.client.lessonProgress.count({ where: { userId: user.userId, lesson: { courseId } } }),
    ]);
    const progressPct = totalLessons > 0 ? Math.min(100, Math.round((doneCount / totalLessons) * 100)) : 100;
    await this.prisma.client.courseEnrollment.update({
      where: { courseId_userId: { courseId, userId: user.userId } },
      data: { progressPct },
    });
    return { data: { courseId, lessonId, progressPct } };
  }
}

@Module({ controllers: [LmsController] })
export class LmsModule {}

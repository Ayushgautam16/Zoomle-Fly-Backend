import {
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
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { z } from 'zod';
import { ErrorCode } from '@zoomle/contracts';
import { CurrentUser, Realms } from '../../common/auth.guards.js';
import type { RequestWithContext } from '../../common/correlation.middleware.js';
import { ZodValidationPipe } from '../../common/zod-validation.pipe.js';
import { PrismaService } from '../../infra/infra.module.js';

const createCommunitySchema = z.object({
  slug: z.string().trim().min(3).max(60).regex(/^[a-z0-9-]+$/),
  name: z.string().trim().min(2).max(120),
  description: z.string().trim().max(1000).optional(),
  rules: z.string().trim().max(2000).optional(),
  visibility: z.enum(['public', 'private']).default('public'),
});

const createCommunityPostSchema = z.object({
  body: z.string().trim().min(1).max(2000),
});

const updateCommunitySchema = z.object({
  name: z.string().trim().min(2).max(120).optional(),
  description: z.string().trim().max(1000).nullable().optional(),
  rules: z.string().trim().max(2000).nullable().optional(),
  visibility: z.enum(['public', 'private']).optional(),
});

const moderateMemberSchema = z.object({
  action: z.enum(['approve', 'remove', 'promote_moderator', 'demote_member']),
});

@Controller('communities')
@Realms('customer')
export class CommunitiesController {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  @Post()
  async create(
    @CurrentUser() user: NonNullable<RequestWithContext['user']>,
    @Body(new ZodValidationPipe(createCommunitySchema)) body: z.infer<typeof createCommunitySchema>,
  ) {
    const exists = await this.prisma.client.community.findUnique({ where: { slug: body.slug } });
    if (exists) throw new ConflictException({ code: ErrorCode.CONFLICT, message: 'Community slug taken' });
    const community = await this.prisma.client.$transaction(async (tx) => {
      const c = await tx.community.create({
        data: {
          ownerUserId: user.userId,
          slug: body.slug,
          name: body.name,
          description: body.description ?? null,
          rules: body.rules ?? null,
          visibility: body.visibility,
          membersCount: 1,
        },
      });
      await tx.communityMember.create({
        data: { communityId: c.id, userId: user.userId, role: 'owner', status: 'active' },
      });
      return c;
    });
    return { data: community };
  }

  @Get()
  async list(@Query('q') q?: string) {
    const rows = await this.prisma.client.community.findMany({
      where: {
        status: 'active',
        ...(q?.trim() ? { name: { contains: q.trim(), mode: 'insensitive' } } : {}),
      },
      orderBy: { membersCount: 'desc' },
      take: 40,
    });
    return { data: rows };
  }

  @Get(':id')
  async detail(
    @CurrentUser() user: NonNullable<RequestWithContext['user']>,
    @Param('id') id: string,
  ) {
    const community = await this.prisma.client.community.findUnique({
      where: { id },
      include: { _count: { select: { posts: true, members: true } } },
    });
    if (!community || community.status !== 'active') {
      throw new NotFoundException({ code: ErrorCode.NOT_FOUND, message: 'Community not found' });
    }
    const myMembership = await this.prisma.client.communityMember.findUnique({
      where: { communityId_userId: { communityId: id, userId: user.userId } },
    });
    let members: Array<{ userId: string; role: string; status: string; handle: string; displayName: string }> = [];
    if (myMembership && myMembership.status === 'active' && ['owner', 'moderator'].includes(myMembership.role)) {
      const mRows = await this.prisma.client.communityMember.findMany({
        where: { communityId: id },
        orderBy: { joinedAt: 'desc' },
        take: 60,
      });
      const profiles = mRows.length
        ? await this.prisma.client.userProfile.findMany({
            where: { userId: { in: mRows.map((m) => m.userId) } },
            select: { userId: true, handle: true, displayName: true },
          })
        : [];
      const pMap = new Map(profiles.map((p) => [p.userId, p]));
      members = mRows.map((m) => ({
        userId: m.userId,
        role: m.role,
        status: m.status,
        handle: pMap.get(m.userId)?.handle ?? 'member',
        displayName: pMap.get(m.userId)?.displayName ?? 'Zoomlefly Member',
      }));
    }
    return { data: { ...community, myMembership, members } };
  }

  @Patch(':id')
  async update(
    @CurrentUser() user: NonNullable<RequestWithContext['user']>,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(updateCommunitySchema)) body: z.infer<typeof updateCommunitySchema>,
  ) {
    const community = await this.prisma.client.community.findUnique({ where: { id } });
    if (!community) throw new NotFoundException({ code: ErrorCode.NOT_FOUND, message: 'Community not found' });
    if (community.ownerUserId !== user.userId) {
      throw new ForbiddenException({ code: ErrorCode.FORBIDDEN, message: 'Only community owner can update settings' });
    }
    const updated = await this.prisma.client.community.update({
      where: { id },
      data: {
        ...(body.name !== undefined ? { name: body.name } : {}),
        ...(body.description !== undefined ? { description: body.description } : {}),
        ...(body.rules !== undefined ? { rules: body.rules } : {}),
        ...(body.visibility !== undefined ? { visibility: body.visibility } : {}),
      },
    });
    return { data: updated };
  }

  @Post(':id/members/:userId/moderate')
  @HttpCode(HttpStatus.OK)
  async moderateMember(
    @CurrentUser() actor: NonNullable<RequestWithContext['user']>,
    @Param('id') id: string,
    @Param('userId') targetUserId: string,
    @Body(new ZodValidationPipe(moderateMemberSchema)) body: z.infer<typeof moderateMemberSchema>,
  ) {
    const actorMember = await this.prisma.client.communityMember.findUnique({
      where: { communityId_userId: { communityId: id, userId: actor.userId } },
    });
    if (!actorMember || !['owner', 'moderator'].includes(actorMember.role) || actorMember.status !== 'active') {
      throw new ForbiddenException({ code: ErrorCode.FORBIDDEN, message: 'Moderator or owner role required' });
    }
    const target = await this.prisma.client.communityMember.findUnique({
      where: { communityId_userId: { communityId: id, userId: targetUserId } },
    });
    if (!target) throw new NotFoundException({ code: ErrorCode.NOT_FOUND, message: 'Member not found' });
    if (target.role === 'owner') {
      throw new ForbiddenException({ code: ErrorCode.FORBIDDEN, message: 'Cannot moderate community owner' });
    }
    if (body.action === 'approve') {
      await this.prisma.client.$transaction(async (tx) => {
        if (target.status !== 'active') {
          await tx.communityMember.update({
            where: { communityId_userId: { communityId: id, userId: targetUserId } },
            data: { status: 'active' },
          });
          await tx.community.update({ where: { id }, data: { membersCount: { increment: 1 } } });
        }
      });
      return { data: { userId: targetUserId, status: 'active' } };
    }
    if (body.action === 'remove') {
      await this.prisma.client.$transaction(async (tx) => {
        await tx.communityMember.delete({
          where: { communityId_userId: { communityId: id, userId: targetUserId } },
        });
        if (target.status === 'active') {
          await tx.$executeRaw`UPDATE communities SET members_count = GREATEST(0, members_count - 1) WHERE id = ${id}::uuid`;
        }
      });
      return { data: { userId: targetUserId, removed: true } };
    }
    if (actorMember.role !== 'owner') {
      throw new ForbiddenException({ code: ErrorCode.FORBIDDEN, message: 'Only owner can change moderator roles' });
    }
    const role = body.action === 'promote_moderator' ? 'moderator' : 'member';
    await this.prisma.client.communityMember.update({
      where: { communityId_userId: { communityId: id, userId: targetUserId } },
      data: { role },
    });
    return { data: { userId: targetUserId, role } };
  }

  @Post(':id/join')
  @HttpCode(HttpStatus.OK)
  async join(
    @CurrentUser() user: NonNullable<RequestWithContext['user']>,
    @Param('id') id: string,
  ) {
    const community = await this.prisma.client.community.findUnique({ where: { id } });
    if (!community || community.status !== 'active') {
      throw new NotFoundException({ code: ErrorCode.NOT_FOUND, message: 'Community not found' });
    }
    const status = community.visibility === 'private' ? 'pending' : 'active';
    await this.prisma.client.$transaction(async (tx) => {
      const existing = await tx.communityMember.findUnique({
        where: { communityId_userId: { communityId: id, userId: user.userId } },
      });
      if (existing) return;
      await tx.communityMember.create({
        data: { communityId: id, userId: user.userId, role: 'member', status },
      });
      if (status === 'active') {
        await tx.community.update({ where: { id }, data: { membersCount: { increment: 1 } } });
      }
    });
    return { data: { communityId: id, status } };
  }

  @Delete(':id/leave')
  async leave(
    @CurrentUser() user: NonNullable<RequestWithContext['user']>,
    @Param('id') id: string,
  ) {
    await this.prisma.client.$transaction(async (tx) => {
      const del = await tx.communityMember.deleteMany({
        where: { communityId: id, userId: user.userId, NOT: { role: 'owner' } },
      });
      if (del.count === 1) {
        await tx.$executeRaw`UPDATE communities SET members_count = GREATEST(0, members_count - 1) WHERE id = ${id}::uuid`;
      }
    });
    return { data: { left: true, communityId: id } };
  }

  @Get(':id/posts')
  async listPosts(
    @CurrentUser() user: NonNullable<RequestWithContext['user']>,
    @Param('id') id: string,
  ) {
    const community = await this.prisma.client.community.findUnique({ where: { id } });
    if (!community) throw new NotFoundException({ code: ErrorCode.NOT_FOUND, message: 'Community not found' });
    if (community.visibility === 'private') {
      const member = await this.prisma.client.communityMember.findUnique({
        where: { communityId_userId: { communityId: id, userId: user.userId } },
      });
      if (!member || member.status !== 'active') {
        throw new ForbiddenException({ code: ErrorCode.FORBIDDEN, message: 'Membership required' });
      }
    }
    const posts = await this.prisma.client.communityPost.findMany({
      where: { communityId: id, status: 'published' },
      orderBy: { createdAt: 'desc' },
      take: 40,
    });
    return { data: posts };
  }

  @Post(':id/posts')
  async createPost(
    @CurrentUser() user: NonNullable<RequestWithContext['user']>,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(createCommunityPostSchema)) body: z.infer<typeof createCommunityPostSchema>,
  ) {
    const member = await this.prisma.client.communityMember.findUnique({
      where: { communityId_userId: { communityId: id, userId: user.userId } },
    });
    if (!member || member.status !== 'active') {
      throw new ForbiddenException({ code: ErrorCode.FORBIDDEN, message: 'Join community first' });
    }
    const post = await this.prisma.client.communityPost.create({
      data: { communityId: id, authorId: user.userId, body: body.body },
    });
    return { data: post };
  }
}

@Module({ controllers: [CommunitiesController] })
export class CommunitiesModule {}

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
  Injectable,
  Module,
  NotFoundException,
  Param,
  Patch,
  Post,
} from '@nestjs/common';
import {
  ErrorCode,
  updatePreferencesSchema,
  updatePrivacySchema,
  updateProfileSchema,
  type UpdatePreferencesInput,
  type UpdatePrivacyInput,
  type UpdateProfileInput,
} from '@zoomle/contracts';
import { CurrentUser, Realms } from '../../common/auth.guards.js';
import type { RequestWithContext } from '../../common/correlation.middleware.js';
import { ZodValidationPipe } from '../../common/zod-validation.pipe.js';
import { PrismaService } from '../../infra/infra.module.js';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

@Injectable()
export class UsersService {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  async getMe(userId: string) {
    const user = await this.prisma.client.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        email: true,
        emailVerifiedAt: true,
        phoneE164: true,
        role: true,
        preferredLanguage: true,
        status: true,
        createdAt: true,
        profile: true,
        privacySettings: true,
      },
    });
    if (!user) {
      throw new NotFoundException({ code: ErrorCode.NOT_FOUND, message: 'User not found' });
    }
    return user;
  }

  async updateProfile(userId: string, input: UpdateProfileInput) {
    if (input.handle) {
      const normalized = input.handle.trim().toLowerCase();
      const taken = await this.prisma.client.userProfile.findFirst({
        where: { handle: normalized, NOT: { userId } },
        select: { userId: true },
      });
      if (taken) {
        throw new ConflictException({
          code: ErrorCode.CONFLICT,
          message: 'Handle is already taken',
        });
      }
      input.handle = normalized;
    }

    await this.prisma.client.$transaction(async (tx) => {
      if (input.preferredLanguage !== undefined) {
        await tx.user.update({
          where: { id: userId },
          data: { preferredLanguage: input.preferredLanguage },
        });
      }
      await tx.userProfile.update({
        where: { userId },
        data: {
          ...(input.handle !== undefined ? { handle: input.handle } : {}),
          ...(input.displayName !== undefined ? { displayName: input.displayName } : {}),
          ...(input.bio !== undefined ? { bio: input.bio } : {}),
          ...(input.websiteUrl !== undefined ? { websiteUrl: input.websiteUrl } : {}),
          ...(input.themePreference !== undefined ? { themePreference: input.themePreference } : {}),
        },
      });
    });

    return this.getMe(userId);
  }

  async getPrivacy(userId: string) {
    const settings = await this.prisma.client.userPrivacySetting.findUnique({
      where: { userId },
    });
    if (!settings) {
      throw new NotFoundException({ code: ErrorCode.NOT_FOUND, message: 'Privacy settings not found' });
    }
    return settings;
  }

  async updatePrivacy(userId: string, input: UpdatePrivacyInput) {
    return this.prisma.client.userPrivacySetting.upsert({
      where: { userId },
      create: {
        userId,
        isPrivate: input.isPrivate ?? false,
        showOnlineStatus: input.showOnlineStatus ?? true,
        messagingLockMode: input.messagingLockMode ?? 'everyone',
      },
      update: {
        ...(input.isPrivate !== undefined ? { isPrivate: input.isPrivate } : {}),
        ...(input.showOnlineStatus !== undefined ? { showOnlineStatus: input.showOnlineStatus } : {}),
        ...(input.messagingLockMode !== undefined ? { messagingLockMode: input.messagingLockMode } : {}),
      },
    });
  }

  async updatePreferences(userId: string, input: UpdatePreferencesInput) {
    await this.prisma.client.$transaction(async (tx) => {
      if (input.preferredLanguage !== undefined) {
        await tx.user.update({
          where: { id: userId },
          data: { preferredLanguage: input.preferredLanguage },
        });
      }
      if (input.themePreference !== undefined) {
        await tx.userProfile.update({
          where: { userId },
          data: { themePreference: input.themePreference },
        });
      }
    });
    return this.getMe(userId);
  }

  async getPublicProfileByHandle(viewerId: string, rawHandle: string) {
    const handle = rawHandle.trim().toLowerCase();
    const profile = await this.prisma.client.userProfile.findUnique({
      where: { handle },
      select: {
        userId: true,
        handle: true,
        displayName: true,
        bio: true,
        avatarAssetId: true,
        coverAssetId: true,
        websiteUrl: true,
        followersCount: true,
        followingCount: true,
        postsCount: true,
        user: {
          select: {
            status: true,
            createdAt: true,
            privacySettings: { select: { isPrivate: true } },
          },
        },
      },
    });

    if (!profile || profile.user.status !== 'active') {
      throw new NotFoundException({ code: ErrorCode.NOT_FOUND, message: 'User profile not found' });
    }

    const isSelf = viewerId === profile.userId;

    // Bidirectional block check: blocked users cannot view profiles in either direction
    if (!isSelf) {
      const block = await this.prisma.client.userBlock.findFirst({
        where: {
          OR: [
            { blockerUserId: viewerId, blockedUserId: profile.userId },
            { blockerUserId: profile.userId, blockedUserId: viewerId },
          ],
        },
      });
      if (block) {
        throw new ForbiddenException({
          code: ErrorCode.FORBIDDEN,
          message: 'You cannot view this profile',
        });
      }
    }

    const isPrivate = profile.user.privacySettings?.isPrivate ?? false;
    const isMuted = !isSelf
      ? Boolean(
          await this.prisma.client.userMute.findUnique({
            where: {
              muterUserId_mutedUserId: { muterUserId: viewerId, mutedUserId: profile.userId },
            },
          }),
        )
      : false;

    // Never expose email, phone, password hash, role, or internal metadata
    return {
      userId: profile.userId,
      handle: profile.handle,
      displayName: profile.displayName,
      isPrivate,
      isSelf,
      isMuted,
      avatarAssetId: profile.avatarAssetId,
      coverAssetId: isPrivate && !isSelf ? null : profile.coverAssetId,
      bio: isPrivate && !isSelf ? null : profile.bio,
      websiteUrl: isPrivate && !isSelf ? null : profile.websiteUrl,
      followersCount: profile.followersCount,
      followingCount: profile.followingCount,
      postsCount: profile.postsCount,
      joinedAt: profile.user.createdAt,
    };
  }

  async blockUser(blockerUserId: string, blockedUserId: string) {
    this.assertValidUuid(blockedUserId);
    if (blockerUserId === blockedUserId) {
      throw new BadRequestException({
        code: ErrorCode.VALIDATION_ERROR,
        message: 'Cannot block yourself',
      });
    }
    const target = await this.prisma.client.user.findUnique({
      where: { id: blockedUserId },
      select: { id: true },
    });
    if (!target) {
      throw new NotFoundException({ code: ErrorCode.NOT_FOUND, message: 'User not found' });
    }
    await this.prisma.client.userBlock.upsert({
      where: { blockerUserId_blockedUserId: { blockerUserId, blockedUserId } },
      create: { blockerUserId, blockedUserId },
      update: {},
    });
    return { blocked: true, userId: blockedUserId };
  }

  async unblockUser(blockerUserId: string, blockedUserId: string) {
    this.assertValidUuid(blockedUserId);
    await this.prisma.client.userBlock.deleteMany({
      where: { blockerUserId, blockedUserId },
    });
    return { blocked: false, userId: blockedUserId };
  }

  async listBlocks(blockerUserId: string) {
    const rows = await this.prisma.client.userBlock.findMany({
      where: { blockerUserId },
      orderBy: { createdAt: 'desc' },
      select: {
        blockedUserId: true,
        createdAt: true,
        blocked: {
          select: {
            profile: { select: { handle: true, displayName: true } },
          },
        },
      },
    });
    return rows.map((r) => ({
      userId: r.blockedUserId,
      handle: r.blocked.profile?.handle ?? null,
      displayName: r.blocked.profile?.displayName ?? null,
      createdAt: r.createdAt,
    }));
  }

  async muteUser(muterUserId: string, mutedUserId: string) {
    this.assertValidUuid(mutedUserId);
    if (muterUserId === mutedUserId) {
      throw new BadRequestException({
        code: ErrorCode.VALIDATION_ERROR,
        message: 'Cannot mute yourself',
      });
    }
    const target = await this.prisma.client.user.findUnique({
      where: { id: mutedUserId },
      select: { id: true },
    });
    if (!target) {
      throw new NotFoundException({ code: ErrorCode.NOT_FOUND, message: 'User not found' });
    }
    await this.prisma.client.userMute.upsert({
      where: { muterUserId_mutedUserId: { muterUserId, mutedUserId } },
      create: { muterUserId, mutedUserId },
      update: {},
    });
    return { muted: true, userId: mutedUserId };
  }

  async unmuteUser(muterUserId: string, mutedUserId: string) {
    this.assertValidUuid(mutedUserId);
    await this.prisma.client.userMute.deleteMany({
      where: { muterUserId, mutedUserId },
    });
    return { muted: false, userId: mutedUserId };
  }

  async listMutes(muterUserId: string) {
    const rows = await this.prisma.client.userMute.findMany({
      where: { muterUserId },
      orderBy: { createdAt: 'desc' },
      select: {
        mutedUserId: true,
        createdAt: true,
        muted: {
          select: {
            profile: { select: { handle: true, displayName: true } },
          },
        },
      },
    });
    return rows.map((r) => ({
      userId: r.mutedUserId,
      handle: r.muted.profile?.handle ?? null,
      displayName: r.muted.profile?.displayName ?? null,
      createdAt: r.createdAt,
    }));
  }

  private assertValidUuid(value: string) {
    if (!UUID_REGEX.test(value)) {
      throw new BadRequestException({
        code: ErrorCode.VALIDATION_ERROR,
        message: 'Invalid user identifier',
      });
    }
  }
}

@Controller('users')
@Realms('customer')
export class UsersController {
  constructor(@Inject(UsersService) private readonly usersService: UsersService) {}

  @Get('me')
  async getMe(@CurrentUser() user: NonNullable<RequestWithContext['user']>) {
    return { data: await this.usersService.getMe(user.userId) };
  }

  @Patch('me')
  async updateMe(
    @CurrentUser() user: NonNullable<RequestWithContext['user']>,
    @Body(new ZodValidationPipe(updateProfileSchema)) body: UpdateProfileInput,
  ) {
    return { data: await this.usersService.updateProfile(user.userId, body) };
  }

  @Get('me/privacy')
  async getPrivacy(@CurrentUser() user: NonNullable<RequestWithContext['user']>) {
    return { data: await this.usersService.getPrivacy(user.userId) };
  }

  @Patch('me/privacy')
  async updatePrivacy(
    @CurrentUser() user: NonNullable<RequestWithContext['user']>,
    @Body(new ZodValidationPipe(updatePrivacySchema)) body: UpdatePrivacyInput,
  ) {
    return { data: await this.usersService.updatePrivacy(user.userId, body) };
  }

  @Patch('me/preferences')
  async updatePreferences(
    @CurrentUser() user: NonNullable<RequestWithContext['user']>,
    @Body(new ZodValidationPipe(updatePreferencesSchema)) body: UpdatePreferencesInput,
  ) {
    return { data: await this.usersService.updatePreferences(user.userId, body) };
  }

  @Get('me/blocks')
  async listBlocks(@CurrentUser() user: NonNullable<RequestWithContext['user']>) {
    return { data: await this.usersService.listBlocks(user.userId) };
  }

  @Post(':userId/block')
  @HttpCode(HttpStatus.OK)
  async block(
    @CurrentUser() user: NonNullable<RequestWithContext['user']>,
    @Param('userId') targetUserId: string,
  ) {
    return { data: await this.usersService.blockUser(user.userId, targetUserId) };
  }

  @Delete(':userId/block')
  async unblock(
    @CurrentUser() user: NonNullable<RequestWithContext['user']>,
    @Param('userId') targetUserId: string,
  ) {
    return { data: await this.usersService.unblockUser(user.userId, targetUserId) };
  }

  @Get('me/mutes')
  async listMutes(@CurrentUser() user: NonNullable<RequestWithContext['user']>) {
    return { data: await this.usersService.listMutes(user.userId) };
  }

  @Post(':userId/mute')
  @HttpCode(HttpStatus.OK)
  async mute(
    @CurrentUser() user: NonNullable<RequestWithContext['user']>,
    @Param('userId') targetUserId: string,
  ) {
    return { data: await this.usersService.muteUser(user.userId, targetUserId) };
  }

  @Delete(':userId/mute')
  async unmute(
    @CurrentUser() user: NonNullable<RequestWithContext['user']>,
    @Param('userId') targetUserId: string,
  ) {
    return { data: await this.usersService.unmuteUser(user.userId, targetUserId) };
  }

  @Get(':handle')
  async getPublicProfile(
    @CurrentUser() user: NonNullable<RequestWithContext['user']>,
    @Param('handle') handle: string,
  ) {
    return { data: await this.usersService.getPublicProfileByHandle(user.userId, handle) };
  }
}

@Module({
  controllers: [UsersController],
  providers: [UsersService],
  exports: [UsersService],
})
export class UsersModule {}

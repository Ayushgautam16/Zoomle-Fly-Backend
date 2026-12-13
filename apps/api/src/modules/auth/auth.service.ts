import {
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import crypto from 'node:crypto';
import {
  ErrorCode,
  type AdminRole,
  type AdvertiserRegisterInput,
  type AuthRealm,
  type LoginInput,
  type RegisterInput,
  type UserRole,
} from '@zoomle/contracts';
import {
  decryptSecret,
  generateOpaqueToken,
  hashPassword,
  sha256Hex,
  signAccessToken,
  verifyPassword,
  verifyTotpCode,
} from '@zoomle/security';
import { AppConfigService, PrismaService } from '../../infra/infra.module.js';
import { AuditService } from '../audit/audit.module.js';

const ACCESS_TTL_SECONDS = 900; // 15 minutes
const REFRESH_TTL_DAYS = 30;

export interface IssuedSessionResult {
  accessToken: string;
  refreshToken: string;
  csrfToken: string;
  expiresInSeconds: number;
  user: {
    id: string;
    handle: string;
    displayName: string;
    role: UserRole;
    realm: AuthRealm;
    preferredLanguage: string;
    themePreference: string;
    adminRole?: AdminRole;
    mfaVerified?: boolean;
  };
}

@Injectable()
export class AuthService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(AppConfigService) private readonly appConfig: AppConfigService,
    @Inject(AuditService) private readonly auditService: AuditService,
  ) {}

  async registerCustomer(
    input: RegisterInput,
    meta: { ip?: string; userAgent?: string },
  ): Promise<IssuedSessionResult> {
    const emailNorm = input.email?.trim().toLowerCase();
    const handleNorm = input.handle.trim().toLowerCase();

    const conflict = await this.prisma.client.user.findFirst({
      where: {
        OR: [
          ...(emailNorm ? [{ email: emailNorm }] : []),
          ...(input.phoneE164 ? [{ phoneE164: input.phoneE164 }] : []),
          { profile: { handle: handleNorm } },
        ],
      },
      select: { id: true },
    });

    if (conflict) {
      throw new ConflictException({
        code: ErrorCode.CONFLICT,
        message: 'An account with the provided email, phone, or handle already exists',
      });
    }

    const passwordHash = await hashPassword(input.password);

    const created = await this.prisma.client.user.create({
      data: {
        email: emailNorm ?? null,
        phoneE164: input.phoneE164 ?? null,
        passwordHash,
        role: 'standard_user',
        preferredLanguage: input.language,
        status: 'active',
        profile: {
          create: {
            handle: handleNorm,
            displayName: input.displayName,
            themePreference: 'system',
          },
        },
        privacySettings: {
          create: {
            isPrivate: false,
            messagingLockMode: 'everyone',
          },
        },
      },
      include: { profile: true },
    });

    return this.issueSession({
      userId: created.id,
      realm: 'customer',
      role: 'standard_user',
      handle: created.profile?.handle ?? handleNorm,
      displayName: created.profile?.displayName ?? input.displayName,
      preferredLanguage: created.preferredLanguage,
      themePreference: created.profile?.themePreference ?? 'system',
      ipInet: meta.ip,
      userAgent: meta.userAgent,
    });
  }

  async loginCustomer(
    input: LoginInput,
    meta: { ip?: string; userAgent?: string },
  ): Promise<IssuedSessionResult> {
    const identifier = input.identifier.trim().toLowerCase();
    const user = await this.prisma.client.user.findFirst({
      where: {
        OR: [{ email: identifier }, { phoneE164: input.identifier.trim() }, { profile: { handle: identifier } }],
      },
      include: { profile: true },
    });

    if (!user || !user.passwordHash || !(await verifyPassword(user.passwordHash, input.password))) {
      throw new UnauthorizedException({
        code: ErrorCode.UNAUTHORIZED,
        message: 'Invalid credentials',
      });
    }

    if (user.status !== 'active') {
      throw new ForbiddenException({
        code: ErrorCode.ACCOUNT_SUSPENDED,
        message: 'Account is suspended or inactive',
      });
    }

    return this.issueSession({
      userId: user.id,
      realm: 'customer',
      role: 'standard_user',
      handle: user.profile?.handle ?? 'user',
      displayName: user.profile?.displayName ?? 'Zoomle User',
      preferredLanguage: user.preferredLanguage,
      themePreference: user.profile?.themePreference ?? 'system',
      deviceName: input.deviceName,
      ipInet: meta.ip,
      userAgent: meta.userAgent,
    });
  }

  async loginAdmin(
    input: LoginInput,
    meta: { ip?: string; userAgent?: string },
  ): Promise<IssuedSessionResult> {
    const identifier = input.identifier.trim().toLowerCase();
    const user = await this.prisma.client.user.findFirst({
      where: { email: identifier },
      include: { profile: true, adminUser: true },
    });

    if (
      !user ||
      !user.passwordHash ||
      !user.adminUser ||
      !user.adminUser.isActive ||
      !(await verifyPassword(user.passwordHash, input.password))
    ) {
      throw new UnauthorizedException({
        code: ErrorCode.UNAUTHORIZED,
        message: 'Invalid administrative credentials',
      });
    }

    if (user.status !== 'active') {
      throw new ForbiddenException({
        code: ErrorCode.ACCOUNT_SUSPENDED,
        message: 'Administrative account is suspended',
      });
    }

    const mfaVerified = !user.adminUser.mfaEnabled;

    const result = await this.issueSession({
      userId: user.id,
      realm: 'admin',
      role: 'admin_staff',
      adminRole: user.adminUser.adminRole as AdminRole,
      mfaVerified,
      handle: user.profile?.handle ?? 'admin',
      displayName: user.profile?.displayName ?? 'Admin',
      preferredLanguage: user.preferredLanguage,
      themePreference: user.profile?.themePreference ?? 'dark',
      deviceName: input.deviceName,
      ipInet: meta.ip,
      userAgent: meta.userAgent,
    });

    await this.auditService.record({
      actorUserId: user.id,
      action: 'admin.auth.login',
      targetType: 'user_session',
      metadata: { mfaRequired: user.adminUser.mfaEnabled },
      ipInet: meta.ip,
    });

    return result;
  }

  async verifyAdminMfa(
    userId: string,
    sessionId: string,
    code: string,
    meta: { ip?: string },
  ): Promise<{ accessToken: string; expiresInSeconds: number }> {
    const admin = await this.prisma.client.adminUser.findUnique({
      where: { userId },
      include: { user: true },
    });

    if (!admin || !admin.isActive || !admin.totpSecretEnc) {
      throw new ForbiddenException({
        code: ErrorCode.FORBIDDEN,
        message: 'Admin MFA is not configured',
      });
    }

    const secret = decryptSecret(admin.totpSecretEnc, this.appConfig.config.DATA_ENCRYPTION_KEY);
    if (!verifyTotpCode(secret, code)) {
      throw new UnauthorizedException({
        code: ErrorCode.UNAUTHORIZED,
        message: 'Invalid MFA verification code',
      });
    }

    const accessToken = signAccessToken(
      {
        sub: userId,
        sid: sessionId,
        realm: 'admin',
        role: 'admin_staff',
        adminRole: admin.adminRole as AdminRole,
        mfaVerified: true,
      },
      this.appConfig.jwtSecrets,
      ACCESS_TTL_SECONDS,
    );

    await this.auditService.record({
      actorUserId: userId,
      action: 'admin.auth.mfa_verified',
      targetType: 'user_session',
      targetId: sessionId,
      ipInet: meta.ip,
    });

    return { accessToken, expiresInSeconds: ACCESS_TTL_SECONDS };
  }

  async registerAdvertiser(
    input: AdvertiserRegisterInput,
    meta: { ip?: string; userAgent?: string },
  ): Promise<IssuedSessionResult> {
    const emailNorm = input.email.trim().toLowerCase();
    const handleNorm = input.handle.trim().toLowerCase();

    const conflict = await this.prisma.client.user.findFirst({
      where: {
        OR: [{ email: emailNorm }, { profile: { handle: handleNorm } }],
      },
      select: { id: true },
    });
    if (conflict) {
      throw new ConflictException({
        code: ErrorCode.CONFLICT,
        message: 'Advertiser email or handle already exists',
      });
    }

    const passwordHash = await hashPassword(input.password);
    const created = await this.prisma.client.user.create({
      data: {
        email: emailNorm,
        passwordHash,
        role: 'advertiser',
        preferredLanguage: 'en',
        profile: {
          create: {
            handle: handleNorm,
            displayName: input.displayName,
            themePreference: 'light',
          },
        },
        advertiserAccount: {
          create: {
            businessName: input.businessName,
            countryCode: input.countryCode,
            taxId: input.taxId ?? null,
            approvalStatus: 'pending',
          },
        },
      },
      include: { profile: true },
    });

    return this.issueSession({
      userId: created.id,
      realm: 'advertiser',
      role: 'advertiser',
      handle: created.profile?.handle ?? handleNorm,
      displayName: created.profile?.displayName ?? input.displayName,
      preferredLanguage: created.preferredLanguage,
      themePreference: created.profile?.themePreference ?? 'light',
      ipInet: meta.ip,
      userAgent: meta.userAgent,
    });
  }

  async loginAdvertiser(
    input: LoginInput,
    meta: { ip?: string; userAgent?: string },
  ): Promise<IssuedSessionResult> {
    const identifier = input.identifier.trim().toLowerCase();
    const user = await this.prisma.client.user.findFirst({
      where: { email: identifier },
      include: { profile: true, advertiserAccount: true },
    });

    if (
      !user ||
      !user.passwordHash ||
      !user.advertiserAccount ||
      !(await verifyPassword(user.passwordHash, input.password))
    ) {
      throw new UnauthorizedException({
        code: ErrorCode.UNAUTHORIZED,
        message: 'Invalid advertiser credentials',
      });
    }

    if (user.status !== 'active') {
      throw new ForbiddenException({
        code: ErrorCode.ACCOUNT_SUSPENDED,
        message: 'Advertiser account is suspended',
      });
    }

    return this.issueSession({
      userId: user.id,
      realm: 'advertiser',
      role: 'advertiser',
      handle: user.profile?.handle ?? 'advertiser',
      displayName: user.profile?.displayName ?? user.advertiserAccount.businessName,
      preferredLanguage: user.preferredLanguage,
      themePreference: user.profile?.themePreference ?? 'light',
      deviceName: input.deviceName,
      ipInet: meta.ip,
      userAgent: meta.userAgent,
    });
  }

  async refreshSession(
    rawRefreshToken: string,
    expectedRealm: AuthRealm,
    meta: { ip?: string; userAgent?: string },
  ): Promise<IssuedSessionResult> {
    const tokenHash = sha256Hex(rawRefreshToken);
    const existing = await this.prisma.client.userSession.findFirst({
      where: { refreshTokenHash: tokenHash },
      include: {
        user: {
          include: { profile: true, adminUser: true },
        },
      },
    });

    if (!existing || existing.realm !== expectedRealm) {
      throw new UnauthorizedException({
        code: ErrorCode.UNAUTHORIZED,
        message: 'Invalid refresh token',
      });
    }

    // Reuse detection: revoked refresh token presented again -> revoke entire family!
    if (existing.revokedAt) {
      await this.prisma.client.userSession.updateMany({
        where: { tokenFamily: existing.tokenFamily, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      this.appConfig.logger.warn(
        { userId: existing.userId, tokenFamily: existing.tokenFamily, realm: expectedRealm },
        'Refresh token reuse detected; revoked entire session family',
      );
      throw new UnauthorizedException({
        code: ErrorCode.TOKEN_REUSE_DETECTED,
        message: 'Refresh token reuse detected; all sessions in family revoked',
      });
    }

    if (existing.expiresAt <= new Date()) {
      throw new UnauthorizedException({
        code: ErrorCode.UNAUTHORIZED,
        message: 'Refresh token expired',
      });
    }

    if (existing.user.status !== 'active') {
      throw new ForbiddenException({
        code: ErrorCode.ACCOUNT_SUSPENDED,
        message: 'Account is suspended',
      });
    }

    const newRefreshToken = generateOpaqueToken(48);
    const newSession = await this.prisma.client.$transaction(async (tx) => {
      await tx.userSession.update({
        where: { id: existing.id },
        data: { revokedAt: new Date() },
      });
      return tx.userSession.create({
        data: {
          userId: existing.userId,
          realm: expectedRealm,
          refreshTokenHash: sha256Hex(newRefreshToken),
          tokenFamily: existing.tokenFamily,
          deviceName: existing.deviceName,
          ipInet: meta.ip ?? existing.ipInet,
          userAgent: meta.userAgent ?? existing.userAgent,
          expiresAt: new Date(Date.now() + REFRESH_TTL_DAYS * 86_400_000),
        },
      });
    });

    const role = existing.user.role as UserRole;
    const adminRole = existing.user.adminUser?.adminRole as AdminRole | undefined;
    const mfaVerified = expectedRealm === 'admin' ? !existing.user.adminUser?.mfaEnabled : undefined;

    const accessToken = signAccessToken(
      {
        sub: existing.userId,
        sid: newSession.id,
        realm: expectedRealm,
        role,
        adminRole,
        mfaVerified,
      },
      this.appConfig.jwtSecrets,
      ACCESS_TTL_SECONDS,
    );

    return {
      accessToken,
      refreshToken: newRefreshToken,
      csrfToken: generateOpaqueToken(24),
      expiresInSeconds: ACCESS_TTL_SECONDS,
      user: {
        id: existing.user.id,
        handle: existing.user.profile?.handle ?? 'user',
        displayName: existing.user.profile?.displayName ?? 'Zoomle User',
        role,
        realm: expectedRealm,
        preferredLanguage: existing.user.preferredLanguage,
        themePreference: existing.user.profile?.themePreference ?? 'system',
        adminRole,
        mfaVerified,
      },
    };
  }

  async logoutSession(sessionId: string): Promise<void> {
    await this.prisma.client.userSession.updateMany({
      where: { id: sessionId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }

  async logoutAll(userId: string, realm: AuthRealm): Promise<void> {
    await this.prisma.client.userSession.updateMany({
      where: { userId, realm, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }

  async listActiveSessions(userId: string, realm: AuthRealm) {
    return this.prisma.client.userSession.findMany({
      where: { userId, realm, revokedAt: null, expiresAt: { gt: new Date() } },
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        deviceName: true,
        ipInet: true,
        userAgent: true,
        createdAt: true,
        expiresAt: true,
      },
    });
  }

  private async issueSession(params: {
    userId: string;
    realm: AuthRealm;
    role: UserRole;
    handle: string;
    displayName: string;
    preferredLanguage: string;
    themePreference: string;
    adminRole?: AdminRole;
    mfaVerified?: boolean;
    deviceName?: string;
    ipInet?: string;
    userAgent?: string;
  }): Promise<IssuedSessionResult> {
    const refreshToken = generateOpaqueToken(48);
    const tokenFamily = crypto.randomUUID();

    const session = await this.prisma.client.userSession.create({
      data: {
        userId: params.userId,
        realm: params.realm,
        refreshTokenHash: sha256Hex(refreshToken),
        tokenFamily,
        deviceName: params.deviceName ?? null,
        ipInet: params.ipInet ?? null,
        userAgent: params.userAgent ?? null,
        expiresAt: new Date(Date.now() + REFRESH_TTL_DAYS * 86_400_000),
      },
    });

    const accessToken = signAccessToken(
      {
        sub: params.userId,
        sid: session.id,
        realm: params.realm,
        role: params.role,
        adminRole: params.adminRole,
        mfaVerified: params.mfaVerified,
      },
      this.appConfig.jwtSecrets,
      ACCESS_TTL_SECONDS,
    );

    return {
      accessToken,
      refreshToken,
      csrfToken: generateOpaqueToken(24),
      expiresInSeconds: ACCESS_TTL_SECONDS,
      user: {
        id: params.userId,
        handle: params.handle,
        displayName: params.displayName,
        role: params.role,
        realm: params.realm,
        preferredLanguage: params.preferredLanguage,
        themePreference: params.themePreference,
        adminRole: params.adminRole,
        mfaVerified: params.mfaVerified,
      },
    };
  }
}

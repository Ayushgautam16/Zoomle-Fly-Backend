import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  HttpException,
  HttpStatus,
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
  type DeleteAccountInput,
  type ForgotPasswordInput,
  type LoginInput,
  type OtpSendInput,
  type OtpVerifyInput,
  type RegisterInput,
  type ResetPasswordInput,
  type UserRole,
} from '@zoomle/contracts';
import {
  constantTimeEquals,
  decryptSecret,
  generateOpaqueToken,
  hashPassword,
  sha256Hex,
  signAccessToken,
  verifyPassword,
  verifyTotpCode,
} from '@zoomle/security';
import { EmailService } from '../../infra/email.service.js';
import { AppConfigService, PrismaService } from '../../infra/infra.module.js';
import { AuditService } from '../audit/audit.module.js';

const ACCESS_TTL_SECONDS = 900; // 15 minutes
const REFRESH_TTL_DAYS = 30;
const OTP_TTL_MINUTES = 10;
const RESET_TTL_MINUTES = 30;
const MAX_MFA_ATTEMPTS = 5;
const MFA_LOCKOUT_MINUTES = 15;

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
    emailVerified?: boolean;
    adminRole?: AdminRole;
    mfaVerified?: boolean;
    approvalStatus?: string;
  };
}

const APPROVED_DEMO_PERSONAS = [
  { key: 'aarav', email: 'aarav.demo@zoomlefly.local', label: 'Aarav Sharma', roleTag: 'Active Social User' },
  { key: 'aditi', email: 'aditi.demo@zoomlefly.local', label: 'Aditi Thapa', roleTag: 'Creator & Premium' },
  { key: 'rohan', email: 'rohan.demo@zoomlefly.local', label: 'Rohan Verma', roleTag: 'Filmmaker & Channels' },
  { key: 'premium', email: 'aditi.demo@zoomlefly.local', label: 'Aditi (Premium)', roleTag: 'Premium Member' },
  { key: 'community_owner', email: 'anisha.demo@zoomlefly.local', label: 'Anisha Karki', roleTag: 'Community Owner' },
  { key: 'instructor', email: 'saanvi.demo@zoomlefly.local', label: 'Saanvi Gurung', roleTag: 'Course Instructor' },
  { key: 'student', email: 'aditya.demo@zoomlefly.local', label: 'Aditya Singh', roleTag: 'LMS Student' },
  { key: 'event_organizer', email: 'kabir.demo@zoomlefly.local', label: 'Kabir Mehta', roleTag: 'Event Organizer' },
  { key: 'private_profile', email: 'priya.demo@zoomlefly.local', label: 'Priya Joshi', roleTag: 'Private Profile' },
] as const;

export function isDemoAutoLoginAllowed(env: NodeJS.ProcessEnv = process.env): boolean {
  if (env.APP_ENV === 'production') return false;
  if (env.DEMO_AUTO_LOGIN_ENABLED !== 'true') return false;
  if (env.APP_ENV === 'staging') {
    // Explicitly isolated staging allows NODE_ENV=production containers while production APP_ENV always fails closed
    return env.STAGING_DEMO_ISOLATION_CONFIRMED !== 'false';
  }
  if (env.APP_ENV === 'local') {
    return env.NODE_ENV !== 'production';
  }
  // Unknown / unset APP_ENV always fails closed
  return false;
}

@Injectable()
export class AuthService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(AppConfigService) private readonly appConfig: AppConfigService,
    @Inject(AuditService) private readonly auditService: AuditService,
    @Inject(EmailService) private readonly emailService: EmailService,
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
      emailVerified: Boolean(created.emailVerifiedAt),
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
      emailVerified: Boolean(user.emailVerifiedAt),
      deviceName: input.deviceName,
      ipInet: meta.ip,
      userAgent: meta.userAgent,
    });
  }

  listDemoPersonas() {
    this.assertDemoAutoLoginEnabled();
    return APPROVED_DEMO_PERSONAS.map(({ key, label, roleTag }) => ({ key, label, roleTag }));
  }

  private assertDemoAutoLoginEnabled(): void {
    // STRICTLY UAT/LOCAL/ISOLATED-STAGING ONLY — fails closed in production or unknown environments
    if (!isDemoAutoLoginAllowed(process.env)) {
      throw new ForbiddenException({
        code: ErrorCode.FORBIDDEN,
        message: 'Demo auto-login is disabled in this environment',
      });
    }
  }

  async createDemoSession(
    meta: { ip?: string; userAgent?: string },
    personaKey?: string,
  ): Promise<IssuedSessionResult> {
    this.assertDemoAutoLoginEnabled();

    let targetEmail = process.env.DEMO_AUTO_LOGIN_EMAIL ?? 'aarav.demo@zoomlefly.local';
    if (personaKey) {
      const normalized = personaKey.trim().toLowerCase();
      // Strictly forbid any admin, moderator, or advertiser escalation through demo-session
      const persona = APPROVED_DEMO_PERSONAS.find((p) => p.key === normalized);
      if (!persona) {
        throw new ForbiddenException({
          code: ErrorCode.FORBIDDEN,
          message: 'Requested demo persona is not permitted',
        });
      }
      targetEmail = persona.email;
    }

    const user = await this.prisma.client.user.findUnique({
      where: { email: targetEmail },
      include: { profile: true },
    });
    // Defense in depth: verify role === standard_user strictly inside DB
    if (!user || user.status !== 'active' || user.role !== 'standard_user') {
      throw new ForbiddenException({
        code: ErrorCode.FORBIDDEN,
        message: 'Demo customer profile is not available',
      });
    }
    return this.issueSession({
      userId: user.id,
      realm: 'customer',
      role: 'standard_user',
      handle: user.profile?.handle ?? 'aarav_sharma',
      displayName: user.profile?.displayName ?? 'Aarav Sharma',
      preferredLanguage: user.preferredLanguage,
      themePreference: user.profile?.themePreference ?? 'dark',
      emailVerified: Boolean(user.emailVerifiedAt),
      deviceName: 'Zoomlefly UAT Demo',
      ipInet: meta.ip,
      userAgent: meta.userAgent,
    });
  }

  async getSessionIdentity(userId: string, realm: AuthRealm, mfaVerified?: boolean) {
    const user = await this.prisma.client.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        email: true,
        emailVerifiedAt: true,
        role: true,
        preferredLanguage: true,
        status: true,
        profile: {
          select: { handle: true, displayName: true, themePreference: true, avatarAssetId: true },
        },
        adminUser: {
          select: { adminRole: true, mfaEnabled: true, isActive: true },
        },
        advertiserAccount: {
          select: { businessName: true, countryCode: true, approvalStatus: true },
        },
      },
    });
    if (!user || user.status !== 'active') {
      throw new UnauthorizedException({
        code: ErrorCode.UNAUTHORIZED,
        message: 'Session user is no longer active',
      });
    }
    return {
      id: user.id,
      email: user.email,
      emailVerified: Boolean(user.emailVerifiedAt),
      handle: user.profile?.handle ?? 'user',
      displayName: user.profile?.displayName ?? 'Zoomle User',
      avatarUrl: user.profile?.avatarAssetId ? `/api/v1/media/${user.profile.avatarAssetId}` : null,
      role: user.role,
      realm,
      preferredLanguage: user.preferredLanguage,
      themePreference: user.profile?.themePreference ?? 'system',
      ...(realm === 'admin' && user.adminUser
        ? {
            adminRole: user.adminUser.adminRole,
            mfaEnabled: user.adminUser.mfaEnabled,
            mfaVerified: Boolean(mfaVerified),
          }
        : {}),
      ...(realm === 'advertiser' && user.advertiserAccount
        ? {
            businessName: user.advertiserAccount.businessName,
            countryCode: user.advertiserAccount.countryCode,
            approvalStatus: user.advertiserAccount.approvalStatus,
          }
        : {}),
    };
  }

  async sendEmailOtp(input: OtpSendInput): Promise<{ sent: true; expiresInMinutes: number }> {
    const target = input.email.trim().toLowerCase();
    const user = await this.prisma.client.user.findFirst({
      where: { email: target, status: 'active' },
      select: { id: true },
    });

    // Always return consistent response to prevent email enumeration
    if (!user) {
      return { sent: true, expiresInMinutes: OTP_TTL_MINUTES };
    }

    const code = String(crypto.randomInt(0, 1_000_000)).padStart(6, '0');
    const codeHash = sha256Hex(code);
    const expiresAt = new Date(Date.now() + OTP_TTL_MINUTES * 60_000);

    await this.prisma.client.otpVerification.create({
      data: {
        target,
        channel: 'email',
        purpose: input.purpose,
        codeHash,
        expiresAt,
      },
    });

    await this.emailService.send({
      to: target,
      subject:
        input.purpose === 'email_verify'
          ? 'Zoomle Fly — Email Verification Code'
          : 'Zoomle Fly — Password Reset Code',
      text: `Your Zoomle Fly verification code is: ${code}\n\nThis code expires in ${OTP_TTL_MINUTES} minutes. If you did not request this, you can safely ignore this email.`,
    });

    return { sent: true, expiresInMinutes: OTP_TTL_MINUTES };
  }

  async verifyEmailOtp(input: OtpVerifyInput): Promise<{ verified: true }> {
    const target = input.email.trim().toLowerCase();
    const record = await this.prisma.client.otpVerification.findFirst({
      where: {
        target,
        channel: 'email',
        purpose: input.purpose,
        consumedAt: null,
        expiresAt: { gt: new Date() },
      },
      orderBy: { createdAt: 'desc' },
    });

    if (!record) {
      throw new BadRequestException({
        code: ErrorCode.VALIDATION_ERROR,
        message: 'OTP code is invalid or expired',
      });
    }

    if (record.attempts >= 5) {
      throw new HttpException(
        { code: ErrorCode.RATE_LIMITED, message: 'Maximum OTP verification attempts exceeded' },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    const isMatch = constantTimeEquals(record.codeHash, sha256Hex(input.code));
    if (!isMatch) {
      await this.prisma.client.otpVerification.update({
        where: { id: record.id },
        data: { attempts: { increment: 1 } },
      });
      throw new BadRequestException({
        code: ErrorCode.VALIDATION_ERROR,
        message: 'Invalid OTP code',
      });
    }

    await this.prisma.client.$transaction(async (tx) => {
      const updated = await tx.otpVerification.updateMany({
        where: { id: record.id, consumedAt: null },
        data: { consumedAt: new Date() },
      });
      if (updated.count !== 1) {
        throw new BadRequestException({
          code: ErrorCode.VALIDATION_ERROR,
          message: 'OTP code already consumed',
        });
      }
      if (input.purpose === 'email_verify') {
        await tx.user.updateMany({
          where: { email: target },
          data: { emailVerifiedAt: new Date() },
        });
      }
    });

    return { verified: true };
  }

  async forgotPassword(input: ForgotPasswordInput): Promise<{ sent: true }> {
    const emailNorm = input.email.trim().toLowerCase();
    const user = await this.prisma.client.user.findFirst({
      where: { email: emailNorm, status: 'active' },
      select: { id: true },
    });

    // Constant response to prevent user enumeration
    if (!user) {
      return { sent: true };
    }

    const rawToken = generateOpaqueToken(32);
    const tokenHash = sha256Hex(rawToken);
    const expiresAt = new Date(Date.now() + RESET_TTL_MINUTES * 60_000);

    await this.prisma.client.passwordReset.create({
      data: {
        userId: user.id,
        tokenHash,
        expiresAt,
      },
    });

    await this.emailService.send({
      to: emailNorm,
      subject: 'Zoomle Fly — Password Reset Token',
      text: `Use this single-use token to reset your Zoomle Fly password:\n\n${rawToken}\n\nThis token expires in ${RESET_TTL_MINUTES} minutes. If you did not request this, ignore this email.`,
    });

    return { sent: true };
  }

  async resetPassword(input: ResetPasswordInput): Promise<{ reset: true }> {
    const tokenHash = sha256Hex(input.token);
    const record = await this.prisma.client.passwordReset.findUnique({
      where: { tokenHash },
      include: { user: true },
    });

    if (!record || record.usedAt || record.expiresAt <= new Date()) {
      throw new BadRequestException({
        code: ErrorCode.VALIDATION_ERROR,
        message: 'Reset token is invalid or expired',
      });
    }

    const newHash = await hashPassword(input.newPassword);

    await this.prisma.client.$transaction(async (tx) => {
      const consumed = await tx.passwordReset.updateMany({
        where: { id: record.id, usedAt: null },
        data: { usedAt: new Date() },
      });
      if (consumed.count !== 1) {
        throw new BadRequestException({
          code: ErrorCode.VALIDATION_ERROR,
          message: 'Reset token has already been used',
        });
      }
      await tx.user.update({
        where: { id: record.userId },
        data: { passwordHash: newHash },
      });
      // Security: revoke all existing sessions on password reset
      await tx.userSession.updateMany({
        where: { userId: record.userId, revokedAt: null },
        data: { revokedAt: new Date() },
      });
    });

    return { reset: true };
  }

  async requestAccountDeletion(userId: string, input: DeleteAccountInput) {
    const user = await this.prisma.client.user.findUnique({ where: { id: userId } });
    if (!user || !user.passwordHash || !(await verifyPassword(user.passwordHash, input.password))) {
      throw new UnauthorizedException({
        code: ErrorCode.UNAUTHORIZED,
        message: 'Password confirmation failed',
      });
    }

    await this.prisma.client.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: userId },
        data: {
          status: 'pending_deletion',
          deletionRequestedAt: new Date(),
        },
      });
      await tx.userSession.updateMany({
        where: { userId, revokedAt: null },
        data: { revokedAt: new Date() },
      });
    });

    return { status: 'pending_deletion', gracePeriodDays: 30 };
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

    if (admin.mfaLockedUntil && admin.mfaLockedUntil > new Date()) {
      throw new HttpException(
        {
          code: ErrorCode.MFA_LOCKED,
          message: 'Admin MFA temporarily locked due to repeated invalid attempts',
        },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    const secret = decryptSecret(admin.totpSecretEnc, this.appConfig.config.DATA_ENCRYPTION_KEY);
    if (!verifyTotpCode(secret, code)) {
      const nextAttempts = admin.mfaFailedAttempts + 1;
      const shouldLock = nextAttempts >= MAX_MFA_ATTEMPTS;
      await this.prisma.client.adminUser.update({
        where: { id: admin.id },
        data: {
          mfaFailedAttempts: shouldLock ? MAX_MFA_ATTEMPTS : nextAttempts,
          mfaLockedUntil: shouldLock ? new Date(Date.now() + MFA_LOCKOUT_MINUTES * 60_000) : null,
        },
      });
      if (shouldLock) {
        await this.auditService.record({
          actorUserId: userId,
          action: 'admin.auth.mfa_locked',
          targetType: 'admin_user',
          targetId: admin.id,
          metadata: { lockoutMinutes: MFA_LOCKOUT_MINUTES },
          ipInet: meta.ip,
        });
      }
      throw new UnauthorizedException({
        code: ErrorCode.UNAUTHORIZED,
        message: 'Invalid MFA verification code',
      });
    }

    const now = new Date();
    await this.prisma.client.$transaction(async (tx) => {
      await tx.adminUser.update({
        where: { id: admin.id },
        data: {
          mfaEnabled: true,
          mfaFailedAttempts: 0,
          mfaLockedUntil: null,
        },
      });
      await tx.userSession.updateMany({
        where: { id: sessionId, userId, revokedAt: null },
        data: { mfaVerifiedAt: now },
      });
    });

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
      include: { profile: true, advertiserAccount: true },
    });

    return this.issueSession({
      userId: created.id,
      realm: 'advertiser',
      role: 'advertiser',
      handle: created.profile?.handle ?? handleNorm,
      displayName: created.profile?.displayName ?? input.displayName,
      preferredLanguage: created.preferredLanguage,
      themePreference: created.profile?.themePreference ?? 'light',
      approvalStatus: created.advertiserAccount?.approvalStatus ?? 'pending',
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
      approvalStatus: user.advertiserAccount.approvalStatus,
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
          include: { profile: true, adminUser: true, advertiserAccount: true },
        },
      },
    });

    if (!existing || existing.realm !== expectedRealm) {
      throw new UnauthorizedException({
        code: ErrorCode.UNAUTHORIZED,
        message: 'Invalid refresh token',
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

    // Atomic conditional rotation inside transaction prevents TOCTOU race conditions
    const newRefreshToken = generateOpaqueToken(48);
    const newSession = await this.prisma.client.$transaction(async (tx) => {
      const revoked = await tx.userSession.updateMany({
        where: { id: existing.id, revokedAt: null },
        data: { revokedAt: new Date() },
      });

      if (revoked.count !== 1) {
        // Reuse or concurrent refresh detected -> revoke entire token family immediately
        await tx.userSession.updateMany({
          where: { tokenFamily: existing.tokenFamily, revokedAt: null },
          data: { revokedAt: new Date() },
        });
        return null;
      }

      return tx.userSession.create({
        data: {
          userId: existing.userId,
          realm: expectedRealm,
          refreshTokenHash: sha256Hex(newRefreshToken),
          tokenFamily: existing.tokenFamily,
          deviceName: existing.deviceName,
          ipInet: meta.ip ?? existing.ipInet,
          userAgent: meta.userAgent ?? existing.userAgent,
          mfaVerifiedAt: existing.mfaVerifiedAt,
          expiresAt: new Date(Date.now() + REFRESH_TTL_DAYS * 86_400_000),
        },
      });
    });

    if (!newSession) {
      this.appConfig.logger.warn(
        { userId: existing.userId, tokenFamily: existing.tokenFamily, realm: expectedRealm },
        'Refresh token reuse or concurrent race detected; revoked entire session family',
      );
      throw new UnauthorizedException({
        code: ErrorCode.TOKEN_REUSE_DETECTED,
        message: 'Refresh token reuse detected; all sessions in family revoked',
      });
    }

    const role = existing.user.role as UserRole;
    const adminRole = existing.user.adminUser?.adminRole as AdminRole | undefined;
    const mfaVerified =
      expectedRealm === 'admin'
        ? Boolean(existing.mfaVerifiedAt) || !existing.user.adminUser?.mfaEnabled
        : undefined;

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
        emailVerified: Boolean(existing.user.emailVerifiedAt),
        adminRole,
        mfaVerified,
        approvalStatus: existing.user.advertiserAccount?.approvalStatus,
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
    emailVerified?: boolean;
    adminRole?: AdminRole;
    mfaVerified?: boolean;
    approvalStatus?: string;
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
        mfaVerifiedAt: params.mfaVerified ? new Date() : null,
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
        emailVerified: params.emailVerified,
        adminRole: params.adminRole,
        mfaVerified: params.mfaVerified,
        approvalStatus: params.approvalStatus,
      },
    };
  }
}

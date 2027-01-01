import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Inject,
  Post,
  Req,
  Res,
  UnauthorizedException,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import {
  adminMfaVerifySchema,
  advertiserRegisterSchema,
  deleteAccountSchema,
  ErrorCode,
  forgotPasswordSchema,
  loginSchema,
  otpSendSchema,
  otpVerifySchema,
  refreshSchema,
  registerSchema,
  resetPasswordSchema,
  type AdvertiserRegisterInput,
  type AuthRealm,
  type DeleteAccountInput,
  type ForgotPasswordInput,
  type LoginInput,
  type OtpSendInput,
  type OtpVerifyInput,
  type RegisterInput,
  type ResetPasswordInput,
} from '@zoomle/contracts';
import type { Response } from 'express';
import { generateOpaqueToken } from '@zoomle/security';
import {
  CurrentUser,
  Public,
  REALM_COOKIE_NAMES,
  Realms,
} from '../../common/auth.guards.js';
import type { RequestWithContext } from '../../common/correlation.middleware.js';
import { ZodValidationPipe } from '../../common/zod-validation.pipe.js';
import { AppConfigService } from '../../infra/infra.module.js';
import { AuthService, type IssuedSessionResult } from './auth.service.js';

@Controller()
export class AuthController {
  constructor(
    @Inject(AuthService) private readonly authService: AuthService,
    @Inject(AppConfigService) private readonly appConfig: AppConfigService,
  ) {}

  @Post('auth/register')
  @Public()
  @Throttle({ default: { ttl: 60_000, limit: 15 } })
  async registerCustomer(
    @Body(new ZodValidationPipe(registerSchema)) body: RegisterInput,
    @Req() req: RequestWithContext,
    @Res({ passthrough: true }) res: Response,
  ) {
    const result = await this.authService.registerCustomer(body, {
      ip: req.ip,
      userAgent: req.header('user-agent'),
    });
    this.setSessionCookies(res, 'customer', result);
    return { data: result, meta: { correlationId: req.correlationId ?? '' } };
  }

  @Post('auth/login')
  @Public()
  @Throttle({ default: { ttl: 60_000, limit: 20 } })
  @HttpCode(HttpStatus.OK)
  async loginCustomer(
    @Body(new ZodValidationPipe(loginSchema)) body: LoginInput,
    @Req() req: RequestWithContext,
    @Res({ passthrough: true }) res: Response,
  ) {
    const result = await this.authService.loginCustomer(body, {
      ip: req.ip,
      userAgent: req.header('user-agent'),
    });
    this.setSessionCookies(res, 'customer', result);
    return { data: result, meta: { correlationId: req.correlationId ?? '' } };
  }

  @Get('auth/demo-personas')
  @Public()
  @Throttle({ default: { ttl: 60_000, limit: 30 } })
  listDemoPersonas(@Req() req: RequestWithContext) {
    return {
      data: this.authService.listDemoPersonas(),
      meta: { correlationId: req.correlationId ?? '' },
    };
  }

  @Post('auth/demo-session')
  @Public()
  @Throttle({ default: { ttl: 60_000, limit: 30 } })
  @HttpCode(HttpStatus.OK)
  async demoSession(
    @Body() body: { personaKey?: string } | undefined,
    @Req() req: RequestWithContext,
    @Res({ passthrough: true }) res: Response,
  ) {
    const result = await this.authService.createDemoSession(
      { ip: req.ip, userAgent: req.header('user-agent') },
      typeof body?.personaKey === 'string' ? body.personaKey : undefined,
    );
    this.setSessionCookies(res, 'customer', result);
    return { data: result, meta: { correlationId: req.correlationId ?? '' } };
  }

  @Get('auth/me')
  @Realms('customer')
  async meCustomer(
    @CurrentUser() user: NonNullable<RequestWithContext['user']>,
    @Req() req: RequestWithContext,
    @Res({ passthrough: true }) res: Response,
  ) {
    const data = await this.authService.getSessionIdentity(user.userId, 'customer');
    const csrfToken = this.ensureCsrfToken(req, res, 'customer');
    return { data: { ...data, ...(csrfToken ? { csrfToken } : {}) }, meta: { correlationId: req.correlationId ?? '' } };
  }

  @Post('auth/refresh')
  @Public()
  @Throttle({ default: { ttl: 60_000, limit: 30 } })
  @HttpCode(HttpStatus.OK)
  async refreshCustomer(
    @Body(new ZodValidationPipe(refreshSchema)) body: { refreshToken?: string },
    @Req() req: RequestWithContext,
    @Res({ passthrough: true }) res: Response,
  ) {
    const cookies = (req as RequestWithContext & { cookies?: Record<string, string> }).cookies ?? {};
    const token = body.refreshToken ?? cookies[REALM_COOKIE_NAMES.customer.refresh];
    if (!token) {
      throw new UnauthorizedException({
        code: ErrorCode.UNAUTHORIZED,
        message: 'Refresh token missing',
      });
    }
    const result = await this.authService.refreshSession(token, 'customer', {
      ip: req.ip,
      userAgent: req.header('user-agent'),
    });
    this.setSessionCookies(res, 'customer', result);
    return { data: result, meta: { correlationId: req.correlationId ?? '' } };
  }

  @Post('auth/otp/send')
  @Public()
  @Throttle({ default: { ttl: 60_000, limit: 10 } })
  @HttpCode(HttpStatus.OK)
  async sendOtp(
    @Body(new ZodValidationPipe(otpSendSchema)) body: OtpSendInput,
    @Req() req: RequestWithContext,
  ) {
    const data = await this.authService.sendEmailOtp(body);
    return { data, meta: { correlationId: req.correlationId ?? '' } };
  }

  @Post('auth/otp/verify')
  @Public()
  @Throttle({ default: { ttl: 60_000, limit: 15 } })
  @HttpCode(HttpStatus.OK)
  async verifyOtp(
    @Body(new ZodValidationPipe(otpVerifySchema)) body: OtpVerifyInput,
    @Req() req: RequestWithContext,
  ) {
    const data = await this.authService.verifyEmailOtp(body);
    return { data, meta: { correlationId: req.correlationId ?? '' } };
  }

  @Post('auth/password/forgot')
  @Public()
  @Throttle({ default: { ttl: 60_000, limit: 10 } })
  @HttpCode(HttpStatus.OK)
  async forgotPassword(
    @Body(new ZodValidationPipe(forgotPasswordSchema)) body: ForgotPasswordInput,
    @Req() req: RequestWithContext,
  ) {
    const data = await this.authService.forgotPassword(body);
    return { data, meta: { correlationId: req.correlationId ?? '' } };
  }

  @Post('auth/password/reset')
  @Public()
  @Throttle({ default: { ttl: 60_000, limit: 10 } })
  @HttpCode(HttpStatus.OK)
  async resetPassword(
    @Body(new ZodValidationPipe(resetPasswordSchema)) body: ResetPasswordInput,
    @Req() req: RequestWithContext,
  ) {
    const data = await this.authService.resetPassword(body);
    return { data, meta: { correlationId: req.correlationId ?? '' } };
  }

  @Post('auth/account/delete')
  @Realms('customer')
  @HttpCode(HttpStatus.OK)
  async deleteAccount(
    @Body(new ZodValidationPipe(deleteAccountSchema)) body: DeleteAccountInput,
    @CurrentUser() user: NonNullable<RequestWithContext['user']>,
    @Res({ passthrough: true }) res: Response,
  ) {
    const data = await this.authService.requestAccountDeletion(user.userId, body);
    this.clearSessionCookies(res, 'customer');
    return { data };
  }

  @Post('auth/logout')
  @Realms('customer')
  @HttpCode(HttpStatus.NO_CONTENT)
  async logoutCustomer(
    @CurrentUser() user: NonNullable<RequestWithContext['user']>,
    @Res({ passthrough: true }) res: Response,
  ) {
    await this.authService.logoutSession(user.sessionId);
    this.clearSessionCookies(res, 'customer');
  }

  @Post('auth/logout-all')
  @Realms('customer')
  @HttpCode(HttpStatus.NO_CONTENT)
  async logoutAllCustomer(
    @CurrentUser() user: NonNullable<RequestWithContext['user']>,
    @Res({ passthrough: true }) res: Response,
  ) {
    await this.authService.logoutAll(user.userId, 'customer');
    this.clearSessionCookies(res, 'customer');
  }

  @Get('auth/sessions')
  @Realms('customer')
  async listCustomerSessions(
    @CurrentUser() user: NonNullable<RequestWithContext['user']>,
    @Req() req: RequestWithContext,
  ) {
    const sessions = await this.authService.listActiveSessions(user.userId, 'customer');
    return { data: sessions, meta: { correlationId: req.correlationId ?? '' } };
  }

  // --- Super Admin Auth (Isolated Admin Realm) ---

  @Post('admin/auth/login')
  @Public()
  @Throttle({ default: { ttl: 60_000, limit: 10 } })
  @HttpCode(HttpStatus.OK)
  async loginAdmin(
    @Body(new ZodValidationPipe(loginSchema)) body: LoginInput,
    @Req() req: RequestWithContext,
    @Res({ passthrough: true }) res: Response,
  ) {
    const result = await this.authService.loginAdmin(body, {
      ip: req.ip,
      userAgent: req.header('user-agent'),
    });
    this.setSessionCookies(res, 'admin', result);
    return {
      data: {
        user: result.user,
        csrfToken: result.csrfToken,
        expiresInSeconds: result.expiresInSeconds,
      },
      meta: { correlationId: req.correlationId ?? '' },
    };
  }

  @Get('admin/auth/me')
  @Realms('admin')
  async meAdmin(
    @CurrentUser() user: NonNullable<RequestWithContext['user']>,
    @Req() req: RequestWithContext,
    @Res({ passthrough: true }) res: Response,
  ) {
    const data = await this.authService.getSessionIdentity(user.userId, 'admin', user.mfaVerified);
    const csrfToken = this.ensureCsrfToken(req, res, 'admin');
    return { data: { ...data, ...(csrfToken ? { csrfToken } : {}) }, meta: { correlationId: req.correlationId ?? '' } };
  }

  @Post('admin/auth/refresh')
  @Public()
  @Throttle({ default: { ttl: 60_000, limit: 20 } })
  @HttpCode(HttpStatus.OK)
  async refreshAdmin(
    @Req() req: RequestWithContext,
    @Res({ passthrough: true }) res: Response,
  ) {
    const cookies = (req as RequestWithContext & { cookies?: Record<string, string> }).cookies ?? {};
    const token = cookies[REALM_COOKIE_NAMES.admin.refresh];
    if (!token) {
      throw new UnauthorizedException({
        code: ErrorCode.UNAUTHORIZED,
        message: 'Admin refresh token missing',
      });
    }
    const result = await this.authService.refreshSession(token, 'admin', {
      ip: req.ip,
      userAgent: req.header('user-agent'),
    });
    this.setSessionCookies(res, 'admin', result);
    return {
      data: {
        user: result.user,
        csrfToken: result.csrfToken,
        expiresInSeconds: result.expiresInSeconds,
      },
      meta: { correlationId: req.correlationId ?? '' },
    };
  }

  @Post('admin/auth/mfa/verify')
  @Realms('admin')
  @Throttle({ default: { ttl: 60_000, limit: 10 } })
  @HttpCode(HttpStatus.OK)
  async verifyAdminMfa(
    @Body(new ZodValidationPipe(adminMfaVerifySchema)) body: { code: string },
    @CurrentUser() user: NonNullable<RequestWithContext['user']>,
    @Req() req: RequestWithContext,
    @Res({ passthrough: true }) res: Response,
  ) {
    const verified = await this.authService.verifyAdminMfa(user.userId, user.sessionId, body.code, {
      ip: req.ip,
    });
    const secure = Boolean(this.appConfig.config.COOKIE_SECURE);
    const sameSite = this.appConfig.config.COOKIE_SAMESITE;
    res.cookie(REALM_COOKIE_NAMES.admin.access, verified.accessToken, {
      httpOnly: true,
      sameSite,
      secure,
      ...(sameSite === 'none' && secure ? { partitioned: true } : {}),
      maxAge: verified.expiresInSeconds * 1000,
      path: '/',
    });
    return {
      data: { mfaVerified: true, expiresInSeconds: verified.expiresInSeconds },
      meta: { correlationId: req.correlationId ?? '' },
    };
  }

  @Post('admin/auth/logout')
  @Realms('admin')
  @HttpCode(HttpStatus.NO_CONTENT)
  async logoutAdmin(
    @CurrentUser() user: NonNullable<RequestWithContext['user']>,
    @Res({ passthrough: true }) res: Response,
  ) {
    await this.authService.logoutSession(user.sessionId);
    this.clearSessionCookies(res, 'admin');
  }

  // --- Advertiser Auth (Isolated Advertiser Realm) ---

  @Post('advertiser/auth/register')
  @Public()
  @Throttle({ default: { ttl: 60_000, limit: 10 } })
  async registerAdvertiser(
    @Body(new ZodValidationPipe(advertiserRegisterSchema)) body: AdvertiserRegisterInput,
    @Req() req: RequestWithContext,
    @Res({ passthrough: true }) res: Response,
  ) {
    const result = await this.authService.registerAdvertiser(body, {
      ip: req.ip,
      userAgent: req.header('user-agent'),
    });
    this.setSessionCookies(res, 'advertiser', result);
    return {
      data: {
        user: result.user,
        csrfToken: result.csrfToken,
        expiresInSeconds: result.expiresInSeconds,
      },
      meta: { correlationId: req.correlationId ?? '' },
    };
  }

  @Post('advertiser/auth/login')
  @Public()
  @Throttle({ default: { ttl: 60_000, limit: 15 } })
  @HttpCode(HttpStatus.OK)
  async loginAdvertiser(
    @Body(new ZodValidationPipe(loginSchema)) body: LoginInput,
    @Req() req: RequestWithContext,
    @Res({ passthrough: true }) res: Response,
  ) {
    const result = await this.authService.loginAdvertiser(body, {
      ip: req.ip,
      userAgent: req.header('user-agent'),
    });
    this.setSessionCookies(res, 'advertiser', result);
    return {
      data: {
        user: result.user,
        csrfToken: result.csrfToken,
        expiresInSeconds: result.expiresInSeconds,
      },
      meta: { correlationId: req.correlationId ?? '' },
    };
  }

  @Get('advertiser/auth/me')
  @Realms('advertiser')
  async meAdvertiser(
    @CurrentUser() user: NonNullable<RequestWithContext['user']>,
    @Req() req: RequestWithContext,
    @Res({ passthrough: true }) res: Response,
  ) {
    const data = await this.authService.getSessionIdentity(user.userId, 'advertiser');
    const csrfToken = this.ensureCsrfToken(req, res, 'advertiser');
    return { data: { ...data, ...(csrfToken ? { csrfToken } : {}) }, meta: { correlationId: req.correlationId ?? '' } };
  }

  @Post('advertiser/auth/refresh')
  @Public()
  @Throttle({ default: { ttl: 60_000, limit: 20 } })
  @HttpCode(HttpStatus.OK)
  async refreshAdvertiser(
    @Req() req: RequestWithContext,
    @Res({ passthrough: true }) res: Response,
  ) {
    const cookies = (req as RequestWithContext & { cookies?: Record<string, string> }).cookies ?? {};
    const token = cookies[REALM_COOKIE_NAMES.advertiser.refresh];
    if (!token) {
      throw new UnauthorizedException({
        code: ErrorCode.UNAUTHORIZED,
        message: 'Advertiser refresh token missing',
      });
    }
    const result = await this.authService.refreshSession(token, 'advertiser', {
      ip: req.ip,
      userAgent: req.header('user-agent'),
    });
    this.setSessionCookies(res, 'advertiser', result);
    return {
      data: {
        user: result.user,
        csrfToken: result.csrfToken,
        expiresInSeconds: result.expiresInSeconds,
      },
      meta: { correlationId: req.correlationId ?? '' },
    };
  }

  @Post('advertiser/auth/logout')
  @Realms('advertiser')
  @HttpCode(HttpStatus.NO_CONTENT)
  async logoutAdvertiser(
    @CurrentUser() user: NonNullable<RequestWithContext['user']>,
    @Res({ passthrough: true }) res: Response,
  ) {
    await this.authService.logoutSession(user.sessionId);
    this.clearSessionCookies(res, 'advertiser');
  }

  private ensureCsrfToken(req: RequestWithContext, res: Response, realm: AuthRealm): string | undefined {
    // Only emit CSRF mirror token for cookie-authenticated sessions (fixes cross-site page reload 403 CSRF_INVALID)
    if (req.header('authorization')?.startsWith('Bearer ')) return undefined;
    const cookies = (req as RequestWithContext & { cookies?: Record<string, string> }).cookies ?? {};
    const names = REALM_COOKIE_NAMES[realm];
    const existing = cookies[names.csrf];
    if (existing) return existing;
    if (!cookies[names.access]) return undefined;
    const fresh = generateOpaqueToken(24);
    const secure = Boolean(this.appConfig.config.COOKIE_SECURE);
    const sameSite = this.appConfig.config.COOKIE_SAMESITE;
    res.cookie(names.csrf, fresh, {
      httpOnly: false,
      sameSite,
      secure,
      ...(sameSite === 'none' && secure ? { partitioned: true } : {}),
      maxAge: 30 * 86_400_000,
      path: '/',
    });
    return fresh;
  }

  private setSessionCookies(res: Response, realm: AuthRealm, session: IssuedSessionResult): void {
    const names = REALM_COOKIE_NAMES[realm];
    const secure = Boolean(this.appConfig.config.COOKIE_SECURE);
    const sameSite = this.appConfig.config.COOKIE_SAMESITE;
    const partitionedOpt = sameSite === 'none' && secure ? { partitioned: true } : {};
    res.cookie(names.access, session.accessToken, {
      httpOnly: true,
      sameSite,
      secure,
      ...partitionedOpt,
      maxAge: session.expiresInSeconds * 1000,
      path: '/',
    });
    res.cookie(names.refresh, session.refreshToken, {
      httpOnly: true,
      sameSite,
      secure,
      ...partitionedOpt,
      maxAge: 30 * 86_400_000,
      path: '/',
    });
    res.cookie(names.csrf, session.csrfToken, {
      httpOnly: false,
      sameSite,
      secure,
      ...partitionedOpt,
      maxAge: 30 * 86_400_000,
      path: '/',
    });
  }

  private clearSessionCookies(res: Response, realm: AuthRealm): void {
    const names = REALM_COOKIE_NAMES[realm];
    const secure = Boolean(this.appConfig.config.COOKIE_SECURE);
    const sameSite = this.appConfig.config.COOKIE_SAMESITE;
    const opts = {
      path: '/',
      sameSite,
      secure,
      ...(sameSite === 'none' && secure ? { partitioned: true } : {}),
    };
    res.clearCookie(names.access, opts);
    res.clearCookie(names.refresh, opts);
    res.clearCookie(names.csrf, opts);
  }
}

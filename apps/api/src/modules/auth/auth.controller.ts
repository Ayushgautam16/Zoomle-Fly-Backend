import { Body, Controller, Get, HttpCode, HttpStatus, Inject, Post, Req, Res, UnauthorizedException } from '@nestjs/common';
import {
  adminMfaVerifySchema,
  advertiserRegisterSchema,
  ErrorCode,
  loginSchema,
  refreshSchema,
  registerSchema,
  type AdvertiserRegisterInput,
  type AuthRealm,
  type LoginInput,
  type RegisterInput,
} from '@zoomle/contracts';
import type { Response } from 'express';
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

  @Post('auth/refresh')
  @Public()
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

  @Post('admin/auth/mfa/verify')
  @Realms('admin')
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
    res.cookie(REALM_COOKIE_NAMES.admin.access, verified.accessToken, {
      httpOnly: true,
      sameSite: 'lax',
      secure: Boolean(this.appConfig.config.COOKIE_SECURE),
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

  private setSessionCookies(res: Response, realm: AuthRealm, session: IssuedSessionResult): void {
    const names = REALM_COOKIE_NAMES[realm];
    const secure = Boolean(this.appConfig.config.COOKIE_SECURE);
    res.cookie(names.access, session.accessToken, {
      httpOnly: true,
      sameSite: 'lax',
      secure,
      maxAge: session.expiresInSeconds * 1000,
      path: '/',
    });
    res.cookie(names.refresh, session.refreshToken, {
      httpOnly: true,
      sameSite: 'lax',
      secure,
      maxAge: 30 * 86_400_000,
      path: '/',
    });
    res.cookie(names.csrf, session.csrfToken, {
      httpOnly: false,
      sameSite: 'lax',
      secure,
      maxAge: 30 * 86_400_000,
      path: '/',
    });
  }

  private clearSessionCookies(res: Response, realm: AuthRealm): void {
    const names = REALM_COOKIE_NAMES[realm];
    res.clearCookie(names.access, { path: '/' });
    res.clearCookie(names.refresh, { path: '/' });
    res.clearCookie(names.csrf, { path: '/' });
  }
}

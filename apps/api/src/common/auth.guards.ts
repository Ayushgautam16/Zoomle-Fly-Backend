import {
  type CanActivate,
  type ExecutionContext,
  ForbiddenException,
  Inject,
  Injectable,
  SetMetadata,
  UnauthorizedException,
  createParamDecorator,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ErrorCode, type AdminRole, type AuthRealm } from '@zoomle/contracts';
import { constantTimeEquals, verifyAccessToken, type AccessTokenPayload } from '@zoomle/security';
import { AppConfigService } from '../infra/infra.module.js';
import type { RequestWithContext } from './correlation.middleware.js';

export const IS_PUBLIC_KEY = 'zoomle:is_public';
export const REALMS_KEY = 'zoomle:realms';
export const ADMIN_ROLES_KEY = 'zoomle:admin_roles';
export const REQUIRE_MFA_KEY = 'zoomle:require_mfa';

export const Public = () => SetMetadata(IS_PUBLIC_KEY, true);
export const Realms = (...realms: AuthRealm[]) => SetMetadata(REALMS_KEY, realms);
export const AdminRoles = (...roles: AdminRole[]) => SetMetadata(ADMIN_ROLES_KEY, roles);
export const RequireMfa = () => SetMetadata(REQUIRE_MFA_KEY, true);

export const CurrentUser = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): RequestWithContext['user'] => {
    const req = ctx.switchToHttp().getRequest<RequestWithContext>();
    return req.user;
  },
);

export const REALM_COOKIE_NAMES: Record<AuthRealm, { access: string; refresh: string; csrf: string }> = {
  customer: { access: 'zf_cust_at', refresh: 'zf_cust_rt', csrf: 'zf_cust_csrf' },
  admin: { access: 'zf_adm_at', refresh: 'zf_adm_rt', csrf: 'zf_adm_csrf' },
  advertiser: { access: 'zf_adv_at', refresh: 'zf_adv_rt', csrf: 'zf_adv_csrf' },
};

const MUTATING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

@Injectable()
export class RealmAuthGuard implements CanActivate {
  constructor(
    @Inject(Reflector) private readonly reflector: Reflector,
    @Inject(AppConfigService) private readonly appConfig: AppConfigService,
  ) {}

  canActivate(context: ExecutionContext): boolean {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) return true;

    if (context.getType() === 'ws') {
      const client = context.switchToWs().getClient<{ data?: { user?: AccessTokenPayload } }>();
      if (!client?.data?.user?.sub) {
        throw new UnauthorizedException({
          code: ErrorCode.UNAUTHORIZED,
          message: 'Authenticated WebSocket connection required',
        });
      }
      return true;
    }

    const req = context.switchToHttp().getRequest<RequestWithContext>();
    const allowedRealms = this.reflector.getAllAndOverride<AuthRealm[]>(REALMS_KEY, [
      context.getHandler(),
      context.getClass(),
    ]) ?? ['customer'];

    const authHeader = req.header('authorization');
    const cookies = (req as RequestWithContext & { cookies?: Record<string, string> }).cookies ?? {};

    let token: string | undefined;
    let usedCookieRealm: AuthRealm | undefined;

    if (authHeader?.startsWith('Bearer ')) {
      token = authHeader.slice(7).trim();
    } else {
      for (const realm of allowedRealms) {
        const cookieName = REALM_COOKIE_NAMES[realm].access;
        if (cookies[cookieName]) {
          token = cookies[cookieName];
          usedCookieRealm = realm;
          break;
        }
      }
    }

    if (!token) {
      throw new UnauthorizedException({
        code: ErrorCode.UNAUTHORIZED,
        message: 'Authentication token required',
      });
    }

    let decoded: AccessTokenPayload | null = null;
    for (const realm of allowedRealms) {
      try {
        decoded = verifyAccessToken(token, realm, this.appConfig.jwtSecrets);
        break;
      } catch {
        // Try next allowed realm
      }
    }

    if (!decoded) {
      throw new UnauthorizedException({
        code: ErrorCode.REALM_MISMATCH,
        message: 'Invalid, expired, or cross-realm token',
      });
    }

    if (usedCookieRealm && MUTATING_METHODS.has(req.method.toUpperCase())) {
      const csrfCookie = cookies[REALM_COOKIE_NAMES[usedCookieRealm].csrf];
      const csrfHeader = req.header('x-csrf-token');
      if (!csrfCookie || !csrfHeader || !constantTimeEquals(csrfCookie, csrfHeader)) {
        throw new ForbiddenException({
          code: ErrorCode.CSRF_INVALID,
          message: 'CSRF token missing or invalid',
        });
      }
    }

    const requireMfa = this.reflector.getAllAndOverride<boolean>(REQUIRE_MFA_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (requireMfa && !decoded.mfaVerified) {
      throw new ForbiddenException({
        code: ErrorCode.MFA_REQUIRED,
        message: 'Admin MFA verification is required',
      });
    }

    const requiredAdminRoles = this.reflector.getAllAndOverride<AdminRole[]>(ADMIN_ROLES_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (requiredAdminRoles?.length) {
      if (!decoded.adminRole || !requiredAdminRoles.includes(decoded.adminRole)) {
        throw new ForbiddenException({
          code: ErrorCode.FORBIDDEN,
          message: 'Insufficient administrative permissions',
        });
      }
    }

    req.user = {
      userId: decoded.sub,
      sessionId: decoded.sid,
      realm: decoded.realm,
      role: decoded.role,
      adminRole: decoded.adminRole,
      mfaVerified: decoded.mfaVerified,
    };

    return true;
  }
}

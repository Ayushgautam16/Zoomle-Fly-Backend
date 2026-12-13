import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';

export interface RequestWithContext extends Request {
  correlationId?: string;
  user?: {
    userId: string;
    sessionId: string;
    realm: 'customer' | 'admin' | 'advertiser';
    role: 'standard_user' | 'admin_staff' | 'advertiser';
    adminRole?: 'super_admin' | 'moderator' | 'finance_ops' | 'support_agent';
    mfaVerified?: boolean;
  };
}

export function correlationIdMiddleware(
  req: RequestWithContext,
  res: Response,
  next: NextFunction,
): void {
  const incoming = req.header('x-correlation-id');
  const correlationId =
    incoming && /^[a-zA-Z0-9_-]{8,64}$/.test(incoming) ? incoming : crypto.randomUUID();
  req.correlationId = correlationId;
  res.setHeader('x-correlation-id', correlationId);
  next();
}

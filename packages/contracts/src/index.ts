import { z } from 'zod';

export type AuthRealm = 'customer' | 'admin' | 'advertiser';

export type UserRole = 'standard_user' | 'admin_staff' | 'advertiser';
export type AdminRole = 'super_admin' | 'moderator' | 'finance_ops' | 'support_agent';
export type SupportedLanguage = 'en' | 'hi' | 'ne';
export type ThemePreference = 'light' | 'dark' | 'system';

export enum ErrorCode {
  VALIDATION_ERROR = 'VALIDATION_ERROR',
  UNAUTHORIZED = 'UNAUTHORIZED',
  FORBIDDEN = 'FORBIDDEN',
  REALM_MISMATCH = 'REALM_MISMATCH',
  MFA_REQUIRED = 'MFA_REQUIRED',
  CSRF_INVALID = 'CSRF_INVALID',
  NOT_FOUND = 'NOT_FOUND',
  CONFLICT = 'CONFLICT',
  RATE_LIMITED = 'RATE_LIMITED',
  ACCOUNT_SUSPENDED = 'ACCOUNT_SUSPENDED',
  TOKEN_REUSE_DETECTED = 'TOKEN_REUSE_DETECTED',
  SERVICE_UNAVAILABLE = 'SERVICE_UNAVAILABLE',
  INTERNAL_ERROR = 'INTERNAL_ERROR',
}

export interface ApiErrorDetail {
  field: string;
  issue: string;
}

export interface ApiErrorEnvelope {
  error: {
    code: ErrorCode | string;
    message: string;
    correlationId: string;
    details?: ApiErrorDetail[];
  };
}

export interface ApiMeta {
  correlationId: string;
}

export interface ApiSuccessEnvelope<T> {
  data: T;
  meta: ApiMeta;
}

export interface CursorPagination {
  nextCursor: string | null;
  hasMore: boolean;
  limit: number;
}

export const registerSchema = z
  .object({
    email: z.string().trim().email().max(255).optional(),
    phoneE164: z
      .string()
      .trim()
      .regex(/^\+[1-9]\d{6,14}$/, 'Must be valid E.164 phone number')
      .optional(),
    handle: z
      .string()
      .trim()
      .min(3)
      .max(30)
      .regex(/^[a-zA-Z0-9_]+$/, 'Handle may contain letters, numbers, and underscores only'),
    displayName: z.string().trim().min(1).max(80),
    password: z
      .string()
      .min(8)
      .max(128)
      .regex(/[A-Za-z]/, 'Password must include a letter')
      .regex(/\d/, 'Password must include a number'),
    language: z.enum(['en', 'hi', 'ne']).default('en'),
  })
  .refine((v) => Boolean(v.email || v.phoneE164), {
    message: 'Either email or phoneE164 is required',
    path: ['email'],
  });

export const loginSchema = z.object({
  identifier: z.string().trim().min(3).max(255),
  password: z.string().min(1).max(128),
  deviceName: z.string().trim().max(120).optional(),
});

export const refreshSchema = z.object({
  refreshToken: z.string().min(16).optional(),
});

export const adminMfaVerifySchema = z.object({
  code: z
    .string()
    .trim()
    .regex(/^\d{6}$/, 'TOTP code must be 6 digits'),
});

export const advertiserRegisterSchema = z.object({
  email: z.string().trim().email().max(255),
  password: z.string().min(10).max(128),
  handle: z
    .string()
    .trim()
    .min(3)
    .max(30)
    .regex(/^[a-zA-Z0-9_]+$/),
  displayName: z.string().trim().min(1).max(80),
  businessName: z.string().trim().min(2).max(150),
  countryCode: z.enum(['NP', 'IN']),
  taxId: z.string().trim().max(50).optional(),
});

export const updateSystemSettingSchema = z.object({
  value: z.record(z.unknown()),
  description: z.string().trim().max(255).optional(),
});

export type RegisterInput = z.infer<typeof registerSchema>;
export type LoginInput = z.infer<typeof loginSchema>;
export type AdvertiserRegisterInput = z.infer<typeof advertiserRegisterSchema>;
export type UpdateSystemSettingInput = z.infer<typeof updateSystemSettingSchema>;

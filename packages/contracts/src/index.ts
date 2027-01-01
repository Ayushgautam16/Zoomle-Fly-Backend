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
  MFA_LOCKED = 'MFA_LOCKED',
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

export const otpSendSchema = z.object({
  email: z.string().trim().email().max(255),
  purpose: z.enum(['email_verify', 'password_reset']).default('email_verify'),
});

export const otpVerifySchema = z.object({
  email: z.string().trim().email().max(255),
  purpose: z.enum(['email_verify', 'password_reset']).default('email_verify'),
  code: z
    .string()
    .trim()
    .regex(/^\d{6}$/, 'OTP code must be 6 digits'),
});

export const forgotPasswordSchema = z.object({
  email: z.string().trim().email().max(255),
});

export const resetPasswordSchema = z.object({
  token: z.string().trim().min(20).max(256),
  newPassword: z
    .string()
    .min(8)
    .max(128)
    .regex(/[A-Za-z]/, 'Password must include a letter')
    .regex(/\d/, 'Password must include a number'),
});

export const deleteAccountSchema = z.object({
  password: z.string().min(1).max(128),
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

export const updateProfileSchema = z.object({
  handle: z
    .string()
    .trim()
    .min(3)
    .max(30)
    .regex(/^[a-zA-Z0-9_]+$/)
    .optional(),
  displayName: z.string().trim().min(1).max(80).optional(),
  bio: z.string().trim().max(500).nullable().optional(),
  websiteUrl: z
    .string()
    .trim()
    .url()
    .max(255)
    .refine((u) => u.startsWith('https://') || u.startsWith('http://'), {
      message: 'Website URL must use http or https protocol',
    })
    .nullable()
    .optional(),
  themePreference: z.enum(['light', 'dark', 'system']).optional(),
  preferredLanguage: z.enum(['en', 'hi', 'ne']).optional(),
});

export const updatePrivacySchema = z.object({
  isPrivate: z.boolean().optional(),
  showOnlineStatus: z.boolean().optional(),
  messagingLockMode: z.enum(['everyone', 'followers_only', 'locked']).optional(),
});

export const updatePreferencesSchema = z.object({
  preferredLanguage: z.enum(['en', 'hi', 'ne']).optional(),
  themePreference: z.enum(['light', 'dark', 'system']).optional(),
});

export const createReportSchema = z.object({
  targetType: z.enum(['user', 'post', 'comment', 'reel', 'video', 'message', 'community']),
  targetId: z.string().trim().min(1).max(120),
  reason: z.enum(['spam', 'harassment', 'hate_speech', 'nudity', 'scam', 'copyright', 'other']),
  details: z.string().trim().max(1000).optional(),
});

export const reviewReportSchema = z.object({
  status: z.enum(['reviewed', 'resolved', 'dismissed']),
  resolutionNote: z.string().trim().max(500).optional(),
});

export const cursorQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(20),
  cursor: z.string().uuid().optional(),
});

export const updateSystemSettingSchema = z.object({
  value: z.record(z.string(), z.unknown()),
  description: z.string().trim().max(255).optional(),
});

export type RegisterInput = z.infer<typeof registerSchema>;
export type LoginInput = z.infer<typeof loginSchema>;
export type OtpSendInput = z.infer<typeof otpSendSchema>;
export type OtpVerifyInput = z.infer<typeof otpVerifySchema>;
export type ForgotPasswordInput = z.infer<typeof forgotPasswordSchema>;
export type ResetPasswordInput = z.infer<typeof resetPasswordSchema>;
export type DeleteAccountInput = z.infer<typeof deleteAccountSchema>;
export type AdvertiserRegisterInput = z.infer<typeof advertiserRegisterSchema>;
export type UpdateProfileInput = z.infer<typeof updateProfileSchema>;
export type UpdatePrivacyInput = z.infer<typeof updatePrivacySchema>;
export type UpdatePreferencesInput = z.infer<typeof updatePreferencesSchema>;
export type CreateReportInput = z.infer<typeof createReportSchema>;
export type ReviewReportInput = z.infer<typeof reviewReportSchema>;
export type CursorQueryInput = z.infer<typeof cursorQuerySchema>;
export type UpdateSystemSettingInput = z.infer<typeof updateSystemSettingSchema>;

// --- Phase 4 Contracts: Social Graph, Posts, Threads, Comments & Moderation ---

export const searchUsersQuerySchema = z.object({
  q: z.string().trim().min(1).max(80),
  limit: z.coerce.number().int().min(1).max(30).default(15),
});

export const createPostSchema = z.object({
  contentType: z.enum(['text', 'image', 'video', 'thread']).default('text'),
  body: z.string().trim().min(1).max(2000),
  visibility: z.enum(['public', 'followers', 'private']).default('public'),
  mediaAssetIds: z.array(z.string().uuid()).max(6).default([]),
  threadItems: z.array(z.string().trim().min(1).max(2000)).max(10).optional(),
  threadRootId: z.string().uuid().optional(),
  threadParentId: z.string().uuid().optional(),
});

export const updatePostSchema = z.object({
  body: z.string().trim().min(1).max(2000).optional(),
  visibility: z.enum(['public', 'followers', 'private']).optional(),
});

export const feedQuerySchema = z.object({
  mode: z.enum(['home', 'following', 'discover']).default('home'),
  limit: z.coerce.number().int().min(1).max(30).default(15),
  cursor: z.string().uuid().optional(),
});

export const createCommentSchema = z.object({
  body: z.string().trim().min(1).max(1000),
  parentCommentId: z.string().uuid().optional(),
});

export const updateCommentSchema = z.object({
  body: z.string().trim().min(1).max(1000),
});

export const moderateContentSchema = z.object({
  status: z.enum(['published', 'restricted', 'removed']),
  note: z.string().trim().max(500).optional(),
});

export const updateUserStatusSchema = z.object({
  status: z.enum(['active', 'suspended']),
  reason: z.string().trim().max(500).optional(),
});

export const adminPostsQuerySchema = z.object({
  q: z.string().trim().max(100).optional(),
  status: z.enum(['published', 'restricted', 'removed']).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  cursor: z.string().uuid().optional(),
});

export type SearchUsersQueryInput = z.infer<typeof searchUsersQuerySchema>;
export type CreatePostInput = z.infer<typeof createPostSchema>;
export type UpdatePostInput = z.infer<typeof updatePostSchema>;
export type FeedQueryInput = z.infer<typeof feedQuerySchema>;
export type CreateCommentInput = z.infer<typeof createCommentSchema>;
export type UpdateCommentInput = z.infer<typeof updateCommentSchema>;
export type ModerateContentInput = z.infer<typeof moderateContentSchema>;
export type UpdateUserStatusInput = z.infer<typeof updateUserStatusSchema>;
export type AdminPostsQueryInput = z.infer<typeof adminPostsQuerySchema>;

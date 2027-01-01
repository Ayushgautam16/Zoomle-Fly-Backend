import { z } from 'zod';

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'staging', 'production']).default('development'),
  APP_ENV: z.enum(['local', 'staging', 'production']).default('local'),
  PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),

  API_BASE_URL: z.string().url().default('http://localhost:4000'),
  CORS_ORIGINS: z.string().default('http://localhost:3000,http://localhost:3001,http://localhost:3002'),
  COOKIE_DOMAIN: z.string().optional(),
  COOKIE_SECURE: z
    .enum(['true', 'false'])
    .optional()
    .transform((v) => v === 'true'),
  COOKIE_SAMESITE: z.enum(['lax', 'none']).default('lax'),

  DEMO_AUTO_LOGIN_ENABLED: z.enum(['true', 'false']).optional(),
  DEMO_AUTO_LOGIN_EMAIL: z.string().optional(),
  STAGING_DEMO_ISOLATION_CONFIRMED: z.enum(['true', 'false']).optional(),
  DEV_SUPER_ADMIN_EMAIL: z.string().optional(),
  DEV_SUPER_ADMIN_PASSWORD: z.string().optional(),

  DATABASE_URL: z.string().min(1, 'DATABASE_URL is required'),
  REDIS_URL: z.string().min(1, 'REDIS_URL is required'),

  AUTH_CUSTOMER_ACCESS_SECRET: z.string().min(32),
  AUTH_CUSTOMER_REFRESH_SECRET: z.string().min(32),
  AUTH_ADMIN_ACCESS_SECRET: z.string().min(32),
  AUTH_ADMIN_REFRESH_SECRET: z.string().min(32),
  AUTH_ADVERTISER_ACCESS_SECRET: z.string().min(32),
  AUTH_ADVERTISER_REFRESH_SECRET: z.string().min(32),
  DATA_ENCRYPTION_KEY: z.string().min(32),

  OBJECT_STORAGE_ENDPOINT: z.string().url().default('http://localhost:9000'),
  OBJECT_STORAGE_REGION: z.string().default('auto'),
  OBJECT_STORAGE_BUCKET: z.string().default('zoomle-dev-media'),
  OBJECT_STORAGE_ACCESS_KEY: z.string().min(1),
  OBJECT_STORAGE_SECRET_KEY: z.string().min(1),

  SMTP_HOST: z.string().default('localhost'),
  SMTP_PORT: z.coerce.number().int().default(1025),
  EMAIL_FROM: z.string().email().default('no-reply@sandbox.zoomlefly.local'),
});

export type AppConfig = z.infer<typeof envSchema> & {
  corsOriginList: string[];
  isProduction: boolean;
};

const FORBIDDEN_PROD_HOST_RE = /(localhost|127\.0\.0\.1|10\.0\.2\.2|0\.0\.0\.0)/i;
const WEAK_SECRET_RE = /(replace[-_]?me|change[-_]?me|dev[-_]?secret|example[-_]?key|placeholder|test[-_]?secret)/i;

function assertStrongProductionSecret(name: string, value: string): void {
  if (WEAK_SECRET_RE.test(value) || new Set(value).size < 8) {
    throw new Error(`Production policy violation: ${name} uses a weak or placeholder value`);
  }
}

export function validateEnvironmentRules(data: z.infer<typeof envSchema>, corsOriginList: string[]): void {
  if (corsOriginList.includes('*')) {
    throw new Error('Wildcard CORS origin (*) is forbidden by security policy');
  }
  if (data.COOKIE_SAMESITE === 'none' && !data.COOKIE_SECURE) {
    throw new Error('COOKIE_SAMESITE=none requires COOKIE_SECURE=true');
  }

  // Section 63 — strict production fail-closed guardrails
  if (data.APP_ENV === 'production') {
    if (data.DEMO_AUTO_LOGIN_ENABLED === 'true') {
      throw new Error('Production policy violation: DEMO_AUTO_LOGIN_ENABLED must not be true in production');
    }
    if (data.DEMO_AUTO_LOGIN_EMAIL?.trim()) {
      throw new Error('Production policy violation: DEMO_AUTO_LOGIN_EMAIL must be unset in production');
    }
    if (data.STAGING_DEMO_ISOLATION_CONFIRMED === 'true') {
      throw new Error('Production policy violation: STAGING_DEMO_ISOLATION_CONFIRMED must not be set in production');
    }
    if (data.DEV_SUPER_ADMIN_EMAIL?.trim() || data.DEV_SUPER_ADMIN_PASSWORD?.trim()) {
      throw new Error('Production policy violation: DEV_SUPER_ADMIN_* variables must be unset in production');
    }
    if (!data.COOKIE_SECURE) {
      throw new Error('Production policy violation: COOKIE_SECURE=true is required in production');
    }
    if (!data.API_BASE_URL.startsWith('https://') || FORBIDDEN_PROD_HOST_RE.test(data.API_BASE_URL)) {
      throw new Error('Production policy violation: API_BASE_URL must be a public https:// endpoint');
    }
    for (const origin of corsOriginList) {
      if (!origin.startsWith('https://') || FORBIDDEN_PROD_HOST_RE.test(origin)) {
        throw new Error(`Production policy violation: CORS origin "${origin}" is forbidden in production`);
      }
    }
    if (FORBIDDEN_PROD_HOST_RE.test(data.DATABASE_URL)) {
      throw new Error('Production policy violation: DATABASE_URL cannot point to localhost/emulator');
    }
    if (FORBIDDEN_PROD_HOST_RE.test(data.REDIS_URL)) {
      throw new Error('Production policy violation: REDIS_URL cannot point to localhost/emulator');
    }
    assertStrongProductionSecret('AUTH_CUSTOMER_ACCESS_SECRET', data.AUTH_CUSTOMER_ACCESS_SECRET);
    assertStrongProductionSecret('AUTH_CUSTOMER_REFRESH_SECRET', data.AUTH_CUSTOMER_REFRESH_SECRET);
    assertStrongProductionSecret('AUTH_ADMIN_ACCESS_SECRET', data.AUTH_ADMIN_ACCESS_SECRET);
    assertStrongProductionSecret('AUTH_ADMIN_REFRESH_SECRET', data.AUTH_ADMIN_REFRESH_SECRET);
    assertStrongProductionSecret('AUTH_ADVERTISER_ACCESS_SECRET', data.AUTH_ADVERTISER_ACCESS_SECRET);
    assertStrongProductionSecret('AUTH_ADVERTISER_REFRESH_SECRET', data.AUTH_ADVERTISER_REFRESH_SECRET);
    assertStrongProductionSecret('DATA_ENCRYPTION_KEY', data.DATA_ENCRYPTION_KEY);
    if (data.AUTH_CUSTOMER_ACCESS_SECRET === data.AUTH_ADMIN_ACCESS_SECRET) {
      throw new Error('Production policy violation: customer and admin JWT secrets must be distinct');
    }
    if (data.AUTH_CUSTOMER_ACCESS_SECRET === data.AUTH_ADVERTISER_ACCESS_SECRET) {
      throw new Error('Production policy violation: customer and advertiser JWT secrets must be distinct');
    }
  }
}

let cachedConfig: AppConfig | null = null;

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const parsed = envSchema.safeParse(env);
  if (!parsed.success) {
    const details = parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ');
    throw new Error(`Invalid environment configuration: ${details}`);
  }

  const corsOriginList = parsed.data.CORS_ORIGINS.split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  validateEnvironmentRules(parsed.data, corsOriginList);

  const config: AppConfig = {
    ...parsed.data,
    corsOriginList,
    isProduction: parsed.data.APP_ENV === 'production' || parsed.data.NODE_ENV === 'production',
  };

  cachedConfig = config;
  return config;
}

export function getConfig(): AppConfig {
  return cachedConfig ?? loadConfig();
}

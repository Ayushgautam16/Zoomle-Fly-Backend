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

  if (corsOriginList.includes('*')) {
    throw new Error('Wildcard CORS origin (*) is forbidden by security policy');
  }
  if (parsed.data.COOKIE_SAMESITE === 'none' && !parsed.data.COOKIE_SECURE) {
    throw new Error('COOKIE_SAMESITE=none requires COOKIE_SECURE=true');
  }

  const config: AppConfig = {
    ...parsed.data,
    corsOriginList,
    isProduction: parsed.data.NODE_ENV === 'production',
  };

  cachedConfig = config;
  return config;
}

export function getConfig(): AppConfig {
  return cachedConfig ?? loadConfig();
}

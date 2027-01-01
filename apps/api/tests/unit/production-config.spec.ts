import { describe, expect, it } from 'vitest';
import { loadConfig } from '@zoomle/config';

const validProdEnv: NodeJS.ProcessEnv = {
  NODE_ENV: 'production',
  APP_ENV: 'production',
  PORT: '4000',
  API_BASE_URL: 'https://api.zoomlefly.example.com',
  CORS_ORIGINS: 'https://app.zoomlefly.example.com,https://admin.zoomlefly.example.com',
  COOKIE_SECURE: 'true',
  COOKIE_SAMESITE: 'lax',
  DATABASE_URL: 'postgresql://app_user:strong@db.internal.example.com:5432/zoomle_prod',
  REDIS_URL: 'rediss://default:strong@redis.internal.example.com:6379',
  AUTH_CUSTOMER_ACCESS_SECRET: 'c1a9f2e4b7d6083512ab45cd67ef8901aa22bb33cc44dd55',
  AUTH_CUSTOMER_REFRESH_SECRET: 'd2b8e3f5c6a7194623bc56de78fa9012bb33cc44dd55ee66',
  AUTH_ADMIN_ACCESS_SECRET: 'e3c7d4a6b5f8205734cd67ef89ab0123cc44dd55ee66ff77',
  AUTH_ADMIN_REFRESH_SECRET: 'f4d6c5b7a4e9316845de78fa90bc1234dd55ee66ff77aa88',
  AUTH_ADVERTISER_ACCESS_SECRET: 'a5e5b6c8d3f0427956ef89ab01cd2345ee66ff77aa88bb99',
  AUTH_ADVERTISER_REFRESH_SECRET: 'b6f4a7d9c2e1538067fa90bc12de3456ff77aa88bb99cc00',
  DATA_ENCRYPTION_KEY: '99887766554433221100aabbccddeeff1234567890abcdef1234567890abcdef',
  OBJECT_STORAGE_ENDPOINT: 'https://storage.internal.example.com',
  OBJECT_STORAGE_ACCESS_KEY: 'prod_access_key_value',
  OBJECT_STORAGE_SECRET_KEY: 'prod_secret_key_value',
  SMTP_HOST: 'smtp.internal.example.com',
  SMTP_PORT: '587',
  EMAIL_FROM: 'no-reply@zoomlefly.example.com',
};

describe('Section 63 — Production environment validation guardrails', () => {
  it('accepts a strictly isolated HTTPS production config', () => {
    const cfg = loadConfig(validProdEnv);
    expect(cfg.isProduction).toBe(true);
    expect(cfg.corsOriginList).toHaveLength(2);
  });

  it('rejects DEMO_AUTO_LOGIN_ENABLED=true in production', () => {
    expect(() => loadConfig({ ...validProdEnv, DEMO_AUTO_LOGIN_ENABLED: 'true' })).toThrow(/DEMO_AUTO_LOGIN_ENABLED/);
  });

  it('rejects localhost or emulator URLs in production', () => {
    expect(() => loadConfig({ ...validProdEnv, API_BASE_URL: 'http://localhost:4000' })).toThrow(/API_BASE_URL/);
    expect(() => loadConfig({ ...validProdEnv, CORS_ORIGINS: 'http://10.0.2.2:3000' })).toThrow(/CORS origin/);
    expect(() => loadConfig({ ...validProdEnv, DATABASE_URL: 'postgresql://u:p@localhost:5439/db' })).toThrow(/DATABASE_URL/);
  });

  it('rejects insecure cookies and wildcard CORS', () => {
    expect(() => loadConfig({ ...validProdEnv, COOKIE_SECURE: 'false' })).toThrow(/COOKIE_SECURE/);
    expect(() => loadConfig({ ...validProdEnv, CORS_ORIGINS: '*' })).toThrow(/Wildcard/);
  });

  it('rejects weak placeholder secrets and duplicate realm JWT secrets', () => {
    expect(() =>
      loadConfig({
        ...validProdEnv,
        AUTH_CUSTOMER_ACCESS_SECRET: 'replace-me-with-something-really-long-1234567890',
      }),
    ).toThrow(/weak or placeholder/);
    expect(() =>
      loadConfig({
        ...validProdEnv,
        AUTH_ADMIN_ACCESS_SECRET: validProdEnv.AUTH_CUSTOMER_ACCESS_SECRET,
      }),
    ).toThrow(/distinct/);
  });

  it('allows local development config with localhost URLs', () => {
    const cfg = loadConfig({
      ...validProdEnv,
      NODE_ENV: 'development',
      APP_ENV: 'local',
      API_BASE_URL: 'http://localhost:4000',
      CORS_ORIGINS: 'http://localhost:3000',
      COOKIE_SECURE: 'false',
      DATABASE_URL: 'postgresql://zoomle:pass@localhost:5439/zoomle_dev',
      REDIS_URL: 'redis://localhost:6379',
    });
    expect(cfg.isProduction).toBe(false);
  });
});

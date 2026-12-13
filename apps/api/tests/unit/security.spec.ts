import crypto from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  computeTotpCode,
  constantTimeEquals,
  decryptSecret,
  encryptSecret,
  generateTotpSecret,
  hashPassword,
  signAccessToken,
  verifyAccessToken,
  verifyPassword,
  verifyTotpCode,
  type RealmJwtSecrets,
} from '@zoomle/security';
import { loadConfig } from '@zoomle/config';

const TEST_SECRETS: RealmJwtSecrets = {
  customer: {
    accessSecret: crypto.randomBytes(32).toString('hex'),
    refreshSecret: crypto.randomBytes(32).toString('hex'),
  },
  admin: {
    accessSecret: crypto.randomBytes(32).toString('hex'),
    refreshSecret: crypto.randomBytes(32).toString('hex'),
  },
  advertiser: {
    accessSecret: crypto.randomBytes(32).toString('hex'),
    refreshSecret: crypto.randomBytes(32).toString('hex'),
  },
};

describe('Security primitives', () => {
  it('hashes and verifies passwords via Argon2id', async () => {
    const hash = await hashPassword('ZoomleFly@2026!');
    expect(hash.startsWith('$argon2id$')).toBe(true);
    expect(await verifyPassword(hash, 'ZoomleFly@2026!')).toBe(true);
    expect(await verifyPassword(hash, 'wrong-password')).toBe(false);
  });

  it('compares tokens in constant time', () => {
    expect(constantTimeEquals('token-abc', 'token-abc')).toBe(true);
    expect(constantTimeEquals('token-abc', 'token-abd')).toBe(false);
    expect(constantTimeEquals('short', 'much-longer-token')).toBe(false);
  });

  it('isolates JWT access tokens strictly per realm', () => {
    const customerToken = signAccessToken(
      { sub: 'u1', sid: 's1', realm: 'customer', role: 'standard_user' },
      TEST_SECRETS,
    );
    expect(verifyAccessToken(customerToken, 'customer', TEST_SECRETS).sub).toBe('u1');
    expect(() => verifyAccessToken(customerToken, 'admin', TEST_SECRETS)).toThrow();
    expect(() => verifyAccessToken(customerToken, 'advertiser', TEST_SECRETS)).toThrow();
  });

  it('encrypts/decrypts TOTP secret and verifies RFC 6238 codes', () => {
    const key = crypto.randomBytes(32).toString('hex');
    const secret = generateTotpSecret();
    const enc = encryptSecret(secret, key);
    expect(enc).not.toContain(secret);
    expect(decryptSecret(enc, key)).toBe(secret);

    const now = Date.now();
    const code = computeTotpCode(secret, now);
    expect(verifyTotpCode(secret, code, now)).toBe(true);
    expect(verifyTotpCode(secret, '000000', now)).toBe(code === '000000');
  });

  it('fails closed in production when secrets or wildcard CORS are invalid', () => {
    expect(() =>
      loadConfig({ NODE_ENV: 'production', CORS_ORIGINS: '*' } as unknown as NodeJS.ProcessEnv),
    ).toThrow();
  });
});

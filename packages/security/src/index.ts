import argon2 from 'argon2';
import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import type { AdminRole, AuthRealm, UserRole } from '@zoomle/contracts';

export async function hashPassword(password: string): Promise<string> {
  return argon2.hash(password, {
    type: argon2.argon2id,
    memoryCost: 65536,
    timeCost: 3,
    parallelism: 1,
  });
}

export async function verifyPassword(hash: string, candidate: string): Promise<boolean> {
  try {
    return await argon2.verify(hash, candidate);
  } catch {
    return false;
  }
}

export function constantTimeEquals(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) {
    // Perform dummy comparison to avoid short-circuit timing skew
    crypto.timingSafeEqual(bufA, bufA);
    return false;
  }
  return crypto.timingSafeEqual(bufA, bufB);
}

export function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(value, 'utf8').digest('hex');
}

export function generateOpaqueToken(bytes = 48): string {
  return crypto.randomBytes(bytes).toString('base64url');
}

function normalizeAesKey(keyMaterial: string): Buffer {
  if (/^[0-9a-fA-F]{64}$/.test(keyMaterial)) {
    return Buffer.from(keyMaterial, 'hex');
  }
  return crypto.createHash('sha256').update(keyMaterial, 'utf8').digest();
}

export function encryptSecret(plaintext: string, keyMaterial: string): string {
  const key = normalizeAesKey(keyMaterial);
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('base64url')}.${tag.toString('base64url')}.${encrypted.toString('base64url')}`;
}

export function decryptSecret(payload: string, keyMaterial: string): string {
  const parts = payload.split('.');
  if (parts.length !== 3) {
    throw new Error('Malformed encrypted payload');
  }
  const [ivB64, tagB64, dataB64] = parts as [string, string, string];
  const key = normalizeAesKey(keyMaterial);
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(ivB64, 'base64url'));
  decipher.setAuthTag(Buffer.from(tagB64, 'base64url'));
  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(dataB64, 'base64url')),
    decipher.final(),
  ]);
  return decrypted.toString('utf8');
}

export interface AccessTokenPayload {
  sub: string;
  sid: string;
  realm: AuthRealm;
  role: UserRole;
  adminRole?: AdminRole;
  mfaVerified?: boolean;
  jti: string;
}

export interface RealmJwtSecrets {
  customer: { accessSecret: string; refreshSecret: string };
  admin: { accessSecret: string; refreshSecret: string };
  advertiser: { accessSecret: string; refreshSecret: string };
}

const REALM_AUDIENCE: Record<AuthRealm, string> = {
  customer: 'zoomle-customer',
  admin: 'zoomle-admin',
  advertiser: 'zoomle-advertiser',
};

export function signAccessToken(
  payload: Omit<AccessTokenPayload, 'jti'>,
  secrets: RealmJwtSecrets,
  expiresInSeconds = 900,
): string {
  const secret = secrets[payload.realm].accessSecret;
  return jwt.sign(
    { ...payload, jti: crypto.randomUUID() },
    secret,
    {
      issuer: 'zoomle-fly-api',
      audience: REALM_AUDIENCE[payload.realm],
      expiresIn: expiresInSeconds,
    },
  );
}

export function verifyAccessToken(
  token: string,
  expectedRealm: AuthRealm,
  secrets: RealmJwtSecrets,
): AccessTokenPayload {
  const secret = secrets[expectedRealm].accessSecret;
  const decoded = jwt.verify(token, secret, {
    issuer: 'zoomle-fly-api',
    audience: REALM_AUDIENCE[expectedRealm],
  }) as AccessTokenPayload;

  if (decoded.realm !== expectedRealm) {
    throw new Error('Token realm mismatch');
  }
  return decoded;
}

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export function generateTotpSecret(bytes = 20): string {
  const buf = crypto.randomBytes(bytes);
  let bits = 0;
  let value = 0;
  let output = '';
  for (const byte of buf) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) {
    output += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  }
  return output;
}

function decodeBase32(secret: string): Buffer {
  const cleaned = secret.toUpperCase().replace(/[^A-Z2-7]/g, '');
  let bits = 0;
  let value = 0;
  const out: number[] = [];
  for (const ch of cleaned) {
    const idx = BASE32_ALPHABET.indexOf(ch);
    if (idx === -1) continue;
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(out);
}

export function computeTotpCode(secret: string, timestampMs = Date.now(), stepSeconds = 30): string {
  const counter = Math.floor(timestampMs / 1000 / stepSeconds);
  const counterBuf = Buffer.alloc(8);
  counterBuf.writeBigUInt64BE(BigInt(counter));
  const key = decodeBase32(secret);
  const hmac = crypto.createHmac('sha1', key).update(counterBuf).digest();
  const offset = (hmac[hmac.length - 1] ?? 0) & 0x0f;
  const code =
    (((hmac[offset] ?? 0) & 0x7f) << 24) |
    (((hmac[offset + 1] ?? 0) & 0xff) << 16) |
    (((hmac[offset + 2] ?? 0) & 0xff) << 8) |
    ((hmac[offset + 3] ?? 0) & 0xff);
  return String(code % 1_000_000).padStart(6, '0');
}

export function verifyTotpCode(
  secret: string,
  candidateCode: string,
  timestampMs = Date.now(),
  windowSteps = 1,
): boolean {
  if (!/^\d{6}$/.test(candidateCode)) {
    return false;
  }
  for (let delta = -windowSteps; delta <= windowSteps; delta++) {
    const expected = computeTotpCode(secret, timestampMs + delta * 30_000);
    if (constantTimeEquals(expected, candidateCode)) {
      return true;
    }
  }
  return false;
}

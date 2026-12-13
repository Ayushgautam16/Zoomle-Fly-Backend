import crypto from 'node:crypto';
import { loadConfig } from '@zoomle/config';
import { encryptSecret, generateTotpSecret, hashPassword } from '@zoomle/security';
import { createPrismaClient } from './index.js';

async function main() {
  const randHex = () => crypto.randomBytes(32).toString('hex');
  const config = loadConfig({
    ...process.env,
    DATABASE_URL:
      process.env.DATABASE_URL ??
      'postgresql://zoomle:zoomle_local_pass@localhost:5432/zoomle_dev?schema=public',
    REDIS_URL: process.env.REDIS_URL ?? 'redis://localhost:6379',
    OBJECT_STORAGE_ACCESS_KEY: process.env.OBJECT_STORAGE_ACCESS_KEY ?? 'local_s3_key',
    OBJECT_STORAGE_SECRET_KEY: process.env.OBJECT_STORAGE_SECRET_KEY ?? 'local_s3_secret',
    AUTH_CUSTOMER_ACCESS_SECRET: process.env.AUTH_CUSTOMER_ACCESS_SECRET ?? randHex(),
    AUTH_CUSTOMER_REFRESH_SECRET: process.env.AUTH_CUSTOMER_REFRESH_SECRET ?? randHex(),
    AUTH_ADMIN_ACCESS_SECRET: process.env.AUTH_ADMIN_ACCESS_SECRET ?? randHex(),
    AUTH_ADMIN_REFRESH_SECRET: process.env.AUTH_ADMIN_REFRESH_SECRET ?? randHex(),
    AUTH_ADVERTISER_ACCESS_SECRET: process.env.AUTH_ADVERTISER_ACCESS_SECRET ?? randHex(),
    AUTH_ADVERTISER_REFRESH_SECRET: process.env.AUTH_ADVERTISER_REFRESH_SECRET ?? randHex(),
    DATA_ENCRYPTION_KEY: process.env.DATA_ENCRYPTION_KEY ?? randHex(),
  });
  if (config.NODE_ENV === 'production') {
    throw new Error('Development seed script must never run in production');
  }

  const { prisma, pool } = createPrismaClient(config.DATABASE_URL);

  try {
    const defaultSettings = [
      {
        key: 'admob.config',
        value: {
          globalKillSwitch: false,
          homeFeedAdsEnabled: true,
          homeFeedPositions: [5, 10],
          reelsAdsEnabled: true,
          reelsInterstitialSeconds: 210,
          bannersEnabled: true,
          rewardedAdsEnabled: true,
          rewardedTiers: [
            { id: 'basic', name: 'Basic', requiredAds: 2, durationMinutes: 10 },
            { id: 'standard', name: 'Standard', requiredAds: 3, durationMinutes: 20 },
            { id: 'premium_reward', name: 'Premium Reward', requiredAds: 5, durationMinutes: 30 },
          ],
        },
        description: 'Remote AdMob placement and Rewarded Ad-Free Reels configuration',
      },
      {
        key: 'ai.dalle.quotas',
        value: {
          freeDailyPrompts: 15,
          premiumDailyPrompts: 150,
          maxOutputTokens: 600,
        },
        description: 'Dalle Text AI Assistant tier limits',
      },
    ];

    for (const s of defaultSettings) {
      await prisma.systemSetting.upsert({
        where: { key: s.key },
        update: {},
        create: s,
      });
    }

    // Optional dev-only bootstrap admin ONLY when explicitly provided via env vars
    const adminEmail = process.env.DEV_SUPER_ADMIN_EMAIL?.trim().toLowerCase();
    const adminPassword = process.env.DEV_SUPER_ADMIN_PASSWORD;
    if (adminEmail && adminPassword) {
      const existing = await prisma.user.findFirst({
        where: { email: adminEmail },
      });
      if (!existing) {
        const passwordHash = await hashPassword(adminPassword);
        const totpSecret = generateTotpSecret();
        const totpSecretEnc = encryptSecret(totpSecret, config.DATA_ENCRYPTION_KEY);

        await prisma.user.create({
          data: {
            email: adminEmail,
            passwordHash,
            role: 'admin_staff',
            preferredLanguage: 'en',
            profile: {
              create: {
                handle: 'super_admin_dev',
                displayName: 'Zoomle Super Admin',
                themePreference: 'dark',
              },
            },
            privacySettings: {
              create: { isPrivate: true, messagingLockMode: 'locked' },
            },
            adminUser: {
              create: {
                adminRole: 'super_admin',
                totpSecretEnc,
                mfaEnabled: true,
                isActive: true,
              },
            },
          },
        });
        console.log('Seeded development Super Admin account.');
      }
    }

    console.log('Database foundation seed complete.');
  } finally {
    await prisma.$disconnect();
    await pool.end();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import zlib from 'node:zlib';
import { loadConfig } from '@zoomle/config';
import { encryptSecret, generateTotpSecret, hashPassword } from '@zoomle/security';
import { createPrismaClient } from './index.js';

// Guard: strictly refuse production execution
if (process.env.NODE_ENV === 'production' || process.env.APP_ENV === 'production') {
  throw new Error('UAT demo seed script MUST NEVER run in production!');
}

function makeSolidPng(r: number, g: number, b: number, width = 32, height = 32): Buffer {
  // Minimal valid uncompressed RGBA PNG generator (pure Node, zero external deps)
  const crcTable = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    crcTable[n] = c >>> 0;
  }
  const crc32 = (buf: Buffer) => {
    let c = 0xffffffff;
    for (const byte of buf) c = (crcTable[(c ^ byte) & 0xff] ?? 0) ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
  const chunk = (type: string, data: Buffer) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length, 0);
    const t = Buffer.from(type, 'ascii');
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(Buffer.concat([t, data])), 0);
    return Buffer.concat([len, t, data, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // RGB
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const rawRows: Buffer[] = [];
  for (let y = 0; y < height; y++) {
    const row = Buffer.alloc(1 + width * 3);
    row[0] = 0; // filter none
    for (let x = 0; x < width; x++) {
      // Soft diagonal gradient so seeded visuals look clean and distinct
      const factor = (x + y) / (width + height);
      row[1 + x * 3] = Math.min(255, Math.round(r * (0.75 + 0.35 * factor)));
      row[2 + x * 3] = Math.min(255, Math.round(g * (0.75 + 0.35 * factor)));
      row[3 + x * 3] = Math.min(255, Math.round(b * (0.75 + 0.35 * factor)));
    }
    rawRows.push(row);
  }
  const idat = zlib.deflateSync(Buffer.concat(rawRows));
  const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  return Buffer.concat([sig, chunk('IHDR', ihdr), chunk('IDAT', idat), chunk('IEND', Buffer.alloc(0))]);
}

// Deterministic UUID v4-like generator for idempotent seeding
function detUuid(tag: string): string {
  const h = crypto.createHash('sha256').update(`zoomle-demo-v1:${tag}`).digest('hex');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

const DEMO_PROFILES = [
  { handle: 'aarav_sharma', name: 'Aarav Sharma', email: 'aarav.demo@zoomlefly.local', lang: 'en', bio: 'Photographer & explorer based in Pokhara, Nepal.', role: 'standard_user' },
  { handle: 'aditi_thapa', name: 'Aditi Thapa', email: 'aditi.demo@zoomlefly.local', lang: 'ne', bio: 'Digital creator & Premium learner from Kathmandu.', role: 'standard_user', premium: true },
  { handle: 'rohan_verma', name: 'Rohan Verma', email: 'rohan.demo@zoomlefly.local', lang: 'hi', bio: 'Street filmmaker & channel host from Jabalpur, India.', role: 'standard_user' },
  { handle: 'saanvi_gurung', name: 'Saanvi Gurung', email: 'saanvi.demo@zoomlefly.local', lang: 'en', bio: 'Lead photography & mobile filmmaking instructor.', role: 'standard_user' },
  { handle: 'aditya_singh', name: 'Aditya Singh', email: 'aditya.demo@zoomlefly.local', lang: 'hi', bio: 'CS student learning design & full-stack dev.', role: 'standard_user' },
  { handle: 'anisha_karki', name: 'Anisha Karki', email: 'anisha.demo@zoomlefly.local', lang: 'ne', bio: 'Community lead for Pokhara Trekkers & Creators.', role: 'standard_user' },
  { handle: 'kabir_mehta', name: 'Kabir Mehta', email: 'kabir.demo@zoomlefly.local', lang: 'en', bio: 'Tech & culture event organizer across Mumbai & Pune.', role: 'standard_user' },
  { handle: 'priya_joshi', name: 'Priya Joshi', email: 'priya.demo@zoomlefly.local', lang: 'hi', bio: 'Travel writer documenting hidden lanes in India.', role: 'standard_user', isPrivate: true },
  { handle: 'bikash_rai', name: 'Bikash Rai', email: 'bikash.demo@zoomlefly.local', lang: 'ne', bio: 'Mountain cyclist & trekking guide in Annapurna.', role: 'standard_user' },
  { handle: 'meera_nair', name: 'Meera Nair', email: 'meera.demo@zoomlefly.local', lang: 'en', bio: 'UI designer & visual storyteller from Kochi.', role: 'standard_user' },
  { handle: 'suman_lama', name: 'Suman Lama', email: 'suman.demo@zoomlefly.local', lang: 'ne', bio: 'Coffee roaster sharing brewing guides.', role: 'standard_user' },
  { handle: 'neha_patel', name: 'Neha Patel', email: 'neha.demo@zoomlefly.local', lang: 'hi', bio: 'Food & lifestyle blogger from Ahmedabad.', role: 'standard_user' },
  { handle: 'arjun_thakur', name: 'Arjun Thakur', email: 'arjun.demo@zoomlefly.local', lang: 'en', bio: 'Indie musician & acoustic guitar teacher.', role: 'standard_user' },
  { handle: 'kriti_shrestha', name: 'Kriti Shrestha', email: 'kriti.demo@zoomlefly.local', lang: 'ne', bio: 'Architecture enthusiast in Patan Durbar Square.', role: 'standard_user' },
  { handle: 'dev_kulkarni', name: 'Dev Kulkarni', email: 'dev.demo@zoomlefly.local', lang: 'en', bio: 'Quiz master & daily puzzle designer.', role: 'standard_user' },
  { handle: 'ishita_roy', name: 'Ishita Roy', email: 'ishita.demo@zoomlefly.local', lang: 'en', bio: 'Literature lover & book club moderator.', role: 'standard_user' },
  { handle: 'prakash_bhatta', name: 'Prakash Bhatta', email: 'prakash.demo@zoomlefly.local', lang: 'ne', bio: 'Software engineer building tools for Nepal.', role: 'standard_user' },
  { handle: 'tanvi_desai', name: 'Tanvi Desai', email: 'tanvi.demo@zoomlefly.local', lang: 'hi', bio: 'Wellness coach & morning yoga enthusiast.', role: 'standard_user' },
  { handle: 'nischal_kc', name: 'Nischal KC', email: 'nischal.demo@zoomlefly.local', lang: 'ne', bio: 'Wildlife photographer in Chitwan National Park.', role: 'standard_user' },
  { handle: 'ritika_gupta', name: 'Ritika Gupta', email: 'ritika.demo@zoomlefly.local', lang: 'hi', bio: 'Digital marketer & social strategy mentor.', role: 'standard_user' },
  { handle: 'kiran_tamang', name: 'Kiran Tamang', email: 'kiran.demo@zoomlefly.local', lang: 'ne', bio: 'Short-form filmmaker capturing Himalayan culture.', role: 'standard_user' },
  { handle: 'vikram_rao', name: 'Vikram Rao', email: 'vikram.demo@zoomlefly.local', lang: 'en', bio: 'Mobile app architect in Bengaluru.', role: 'standard_user' },
  { handle: 'sneha_choudhary', name: 'Sneha Choudhary', email: 'sneha.demo@zoomlefly.local', lang: 'hi', bio: 'Artisan craft collector from Jaipur.', role: 'standard_user' },
  { handle: 'dipak_magar', name: 'Dipak Magar', email: 'dipak.demo@zoomlefly.local', lang: 'ne', bio: 'Eco-tourism volunteer in Mustang.', role: 'standard_user' },
  { handle: 'aanya_bose', name: 'Aanya Bose', email: 'aanya.demo@zoomlefly.local', lang: 'en', bio: 'Filmmaker & visual essayist from Kolkata.', role: 'standard_user' },
  { handle: 'himalayan_digital', name: 'Himalayan Digital', email: 'adv.himalayan@zoomlefly.local', lang: 'en', bio: 'Approved travel & hospitality advertiser (Nepal).', role: 'advertiser', businessName: 'Himalayan Digital Pvt Ltd', countryCode: 'NP', approvalStatus: 'approved' },
  { handle: 'ktm_crafts_adv', name: 'Kathmandu Crafts', email: 'adv.ktmcrafts@zoomlefly.local', lang: 'ne', bio: 'Pending handicraft advertiser (Nepal).', role: 'advertiser', businessName: 'Kathmandu Heritage Crafts', countryCode: 'NP', approvalStatus: 'pending' },
  { handle: 'deccan_roasters', name: 'Deccan Roasters', email: 'adv.deccan@zoomlefly.local', lang: 'en', bio: 'Approved coffee brand advertiser (India).', role: 'advertiser', businessName: 'Deccan Coffee Co.', countryCode: 'IN', approvalStatus: 'approved' },
  { handle: 'demo_moderator', name: 'Riya Moderator', email: 'mod.demo@zoomlefly.local', lang: 'en', bio: 'Content moderation staff (Demo).', role: 'admin_staff', adminRole: 'moderator' },
  { handle: 'demo_super_admin', name: 'Zoomle Super Admin', email: 'admin.demo@zoomlefly.local', lang: 'en', bio: 'Demo Super Administrator with MFA.', role: 'admin_staff', adminRole: 'super_admin' },
];

const POST_BODIES = [
  'We got there before the boats left the shore at Phewa Lake. #pokhara #nepal #morninglight',
  'Short street photography lesson from this morning in Jabalpur — follow the sandstone shadows! #photography #india',
  'सुबह की पहली चाय और पहाड़ों की शांत हवा। #nepal #morning',
  'नया रील एडिटिंग ट्यूटोरियल अब चैनल पर उपलब्ध है! #filmmaking #hindi',
  'Annapurna Base Camp trail update: clear skies and crisp air above 3,000m. #trekking #himalayas',
  'Just completed Module 1 of Mobile Photography Basics on Zoomle Fly Learn! #learning',
  'Weekend meetup at Lakeside Pokhara — RSVP inside Events before seats fill up! #community #events',
  'Who solved today’s Section 14A Nepal Geography Quiz with a full score? #quiz #challenge',
  'Testing vertical framing with manual exposure on my morning commute in Mumbai. #streetphoto',
  'काठमाडौँको पाटन दरबार स्क्वायरमा बिहानको घाम। #patan #heritage #nepal',
  'Tips for keeping your 1:1 chats private using Messaging Lock on Zoomle Fly. #privacy',
  'Brewing pour-over with single-origin Gulmi beans today. ☕ #coffee #nepal',
];

async function main() {
  const randHex = () => crypto.randomBytes(32).toString('hex');
  const config = loadConfig({
    ...process.env,
    DATABASE_URL:
      process.env.DATABASE_URL ??
      'postgresql://zoomle:zoomle_local_pass@localhost:5439/zoomle_dev?schema=public',
    REDIS_URL: process.env.REDIS_URL ?? 'redis://localhost:6379',
    OBJECT_STORAGE_ACCESS_KEY: process.env.OBJECT_STORAGE_ACCESS_KEY ?? 'local_s3_key',
    OBJECT_STORAGE_SECRET_KEY: process.env.OBJECT_STORAGE_SECRET_KEY ?? 'local_s3_secret',
    AUTH_CUSTOMER_ACCESS_SECRET: process.env.AUTH_CUSTOMER_ACCESS_SECRET ?? randHex(),
    AUTH_CUSTOMER_REFRESH_SECRET: process.env.AUTH_CUSTOMER_REFRESH_SECRET ?? randHex(),
    AUTH_ADMIN_ACCESS_SECRET: process.env.AUTH_ADMIN_ACCESS_SECRET ?? randHex(),
    AUTH_ADMIN_REFRESH_SECRET: process.env.AUTH_ADMIN_REFRESH_SECRET ?? randHex(),
    AUTH_ADVERTISER_ACCESS_SECRET: process.env.AUTH_ADVERTISER_ACCESS_SECRET ?? randHex(),
    AUTH_ADVERTISER_REFRESH_SECRET: process.env.AUTH_ADVERTISER_REFRESH_SECRET ?? randHex(),
    DATA_ENCRYPTION_KEY: process.env.DATA_ENCRYPTION_KEY ?? '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
  });

  const credsOut = '/Users/ayush/Documents/Zoomlefly/uat-development/.demo-credentials.local.json';
  let savedCreds: { demoPassword?: string; adminTotpSecret?: string } = {};
  try {
    savedCreds = JSON.parse(await fs.readFile(credsOut, 'utf8')) as { demoPassword?: string; adminTotpSecret?: string };
  } catch {
    // First run — generate fresh random demo credentials
  }
  const demoPassword =
    process.env.DEMO_USER_PASSWORD ?? savedCreds.demoPassword ?? `ZfDemo!${crypto.randomBytes(6).toString('hex')}`;
  const adminTotpSecret =
    process.env.DEMO_ADMIN_TOTP_SECRET ?? savedCreds.adminTotpSecret ?? generateTotpSecret();
  const passwordHash = await hashPassword(demoPassword);
  const { prisma, pool } = createPrismaClient(config.DATABASE_URL);

  const mediaDir = path.resolve(process.cwd(), '../../apps/api/.local-media-store');
  await fs.mkdir(mediaDir, { recursive: true });

  // Generate 6 distinct gradient PNG images for posts & stories
  const palette: Array<[number, number, number]> = [
    [23, 86, 209],
    [16, 185, 129],
    [245, 158, 11],
    [139, 92, 246],
    [239, 68, 68],
    [14, 165, 233],
  ];
  const sampleMediaIds: string[] = [];

  try {
    // 1. System Settings (AdMob, AI quotas, Ad packages)
    const settings = [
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
          bannerScreens: ['home', 'explore', 'videos', 'communities'],
          rewardedTiers: [
            { id: 'basic', name: 'Basic (Pending Approval)', requiredAds: 2, durationMinutes: 10 },
            { id: 'standard', name: 'Standard (Pending Approval)', requiredAds: 3, durationMinutes: 20 },
            { id: 'premium_reward', name: 'Premium Reward (Pending Approval)', requiredAds: 5, durationMinutes: 30 },
          ],
          dailyAdFreeCapMinutes: 120,
        },
        description: 'All 18 contractual Google AdMob controls',
      },
      {
        key: 'ai.dalle.quotas',
        value: { freeDailyPrompts: 15, premiumDailyPrompts: 150, maxOutputTokens: 600 },
        description: 'Dalle Text AI Assistant tier limits',
      },
      {
        key: 'ads.packages',
        value: {
          feed_basic_7d: { name: 'Feed Promotion (7 Days)', priceInrPaisa: 99900, priceNprPaisa: 160000 },
          reels_boost_14d: { name: 'Reels Boost (14 Days)', priceInrPaisa: 249900, priceNprPaisa: 400000 },
          banner_spotlight_30d: { name: 'Banner Spotlight (30 Days)', priceInrPaisa: 499900, priceNprPaisa: 800000 },
        },
        description: 'Authoritative INR/NPR custom ad package pricing',
      },
    ];
    for (const s of settings) {
      await prisma.systemSetting.upsert({ where: { key: s.key }, update: { value: s.value }, create: s });
    }

    // 2. Subscription Plans
    const plans = [
      { code: 'free', name: 'Zoomle Free', billingCycle: 'monthly', priceInrPaisa: 0, priceNprPaisa: 0, isActive: true },
      { code: 'premium_monthly', name: 'Zoomle Premium (Monthly)', billingCycle: 'monthly', priceInrPaisa: 14900, priceNprPaisa: 24000, isActive: true },
      { code: 'premium_yearly', name: 'Zoomle Premium (Yearly)', billingCycle: 'yearly', priceInrPaisa: 119900, priceNprPaisa: 192000, isActive: true },
    ];
    for (const p of plans) {
      await prisma.subscriptionPlan.upsert({ where: { code: p.code }, update: { name: p.name, priceInrPaisa: p.priceInrPaisa, priceNprPaisa: p.priceNprPaisa }, create: p });
    }

    // 3. 30 Demo Users
    const userIds = new Map<string, string>();
    for (const u of DEMO_PROFILES) {
      const id = detUuid(`user:${u.handle}`);
      const existing = await prisma.user.findUnique({ where: { email: u.email } });
      if (existing) {
        await prisma.user.update({ where: { id: existing.id }, data: { passwordHash } });
        if (u.adminRole) {
          await prisma.adminUser.updateMany({
            where: { userId: existing.id },
            data: { totpSecretEnc: encryptSecret(adminTotpSecret, config.DATA_ENCRYPTION_KEY), mfaEnabled: true, isActive: true },
          });
        }
        userIds.set(u.handle, existing.id);
        continue;
      }
      await prisma.user.create({
        data: {
          id,
          email: u.email,
          emailVerifiedAt: new Date(),
          passwordHash,
          role: u.role,
          preferredLanguage: u.lang,
          status: 'active',
          profile: {
            create: {
              handle: u.handle,
              displayName: u.name,
              bio: u.bio,
              themePreference: u.handle === 'demo_super_admin' ? 'dark' : 'system',
            },
          },
          privacySettings: {
            create: {
              isPrivate: Boolean(u.isPrivate),
              showOnlineStatus: true,
              messagingLockMode: u.role === 'admin_staff' ? 'locked' : 'everyone',
            },
          },
          ...(u.adminRole
            ? {
                adminUser: {
                  create: {
                    adminRole: u.adminRole,
                    totpSecretEnc: encryptSecret(adminTotpSecret, config.DATA_ENCRYPTION_KEY),
                    mfaEnabled: true,
                    isActive: true,
                  },
                },
              }
            : {}),
          ...(u.businessName
            ? {
                advertiserAccount: {
                  create: {
                    businessName: u.businessName,
                    countryCode: u.countryCode ?? 'NP',
                    approvalStatus: u.approvalStatus ?? 'pending',
                  },
                },
              }
            : {}),
        },
      });
      userIds.set(u.handle, id);

      if (u.premium) {
        await prisma.subscriptionEntitlement.upsert({
          where: { providerPurchaseId: `demo_ent_${u.handle}` },
          update: {},
          create: {
            userId: id,
            planCode: 'premium_monthly',
            provider: 'demo_uat_seed',
            providerPurchaseId: `demo_ent_${u.handle}`,
            status: 'active',
            expiresAt: new Date(Date.now() + 90 * 86_400_000),
          },
        });
      }
    }

    const aaravId = userIds.get('aarav_sharma')!;
    const aditiId = userIds.get('aditi_thapa')!;
    const rohanId = userIds.get('rohan_verma')!;
    const saanviId = userIds.get('saanvi_gurung')!;
    const adityaId = userIds.get('aditya_singh')!;
    const anishaId = userIds.get('anisha_karki')!;
    const kabirId = userIds.get('kabir_mehta')!;
    const priyaId = userIds.get('priya_joshi')!;

    // 4. Real photorealistic JPEG assets (feed photos + matched portraits)
    const photosDir = path.resolve(process.cwd(), '../../apps/api/demo-media/photos');
    let feedPhotoFiles: string[] = [];
    try {
      feedPhotoFiles = (await fs.readdir(photosDir)).filter((f) => f.startsWith('feed_') && f.endsWith('.jpg')).sort();
    } catch {
      feedPhotoFiles = [];
    }

    if (feedPhotoFiles.length > 0) {
      for (let i = 0; i < feedPhotoFiles.length; i++) {
        const f = feedPhotoFiles[i]!;
        const id = detUuid(`media:photo:feed:${f}`);
        const buf = await fs.readFile(path.join(photosDir, f));
        await fs.writeFile(path.join(mediaDir, `${id}.jpeg`), buf);
        await prisma.mediaAsset.upsert({
          where: { id },
          update: { byteSize: buf.length, mimeType: 'image/jpeg', status: 'ready' },
          create: {
            id,
            ownerUserId: aaravId,
            bucket: config.OBJECT_STORAGE_BUCKET,
            objectKey: `${aaravId}/${id}.jpeg`,
            mediaKind: 'image',
            mimeType: 'image/jpeg',
            byteSize: buf.length,
            visibility: 'public',
            status: 'ready',
          },
        });
        sampleMediaIds.push(id);
      }
    } else {
      for (let i = 0; i < palette.length; i++) {
        const id = detUuid(`media:img:${i}`);
        const [r, g, b] = palette[i]!;
        const png = makeSolidPng(r, g, b, 64, 48);
        await fs.writeFile(path.join(mediaDir, `${id}.png`), png);
        await prisma.mediaAsset.upsert({
          where: { id },
          update: {},
          create: {
            id,
            ownerUserId: aaravId,
            bucket: config.OBJECT_STORAGE_BUCKET,
            objectKey: `${aaravId}/${id}.png`,
            mediaKind: 'image',
            mimeType: 'image/png',
            byteSize: png.length,
            visibility: 'public',
            status: 'ready',
          },
        });
        sampleMediaIds.push(id);
      }
    }

    // Matched editorial portraits assigned to real user profiles (no mismatched genders/roles)
    const avatarMap: Record<string, string> = {
      aarav_sharma: 'avatar_03_rohan.jpg',   // B&W photographer w/ vintage twin-lens camera
      aditi_thapa: 'avatar_02_aditi.jpg',    // Golden backlit woman portrait
      rohan_verma: 'avatar_04_saanvi.jpg',   // Mountain hiker silhouette
      saanvi_gurung: 'avatar_01_aarav.jpg',  // Soft daylight woman w/ flowers
      anisha_karki: 'feed_05_coffee.jpg',    // Minimalist cafe creator vibe
      kabir_mehta: 'avatar_05_anisha.jpg',   // Moody ocean hoodie portrait
      priya_joshi: 'feed_01_pokhara.jpg',
      bikash_rai: 'feed_04_ridge.jpg',
      meera_nair: 'feed_06_desk.jpg',
      suman_lama: 'feed_08_camera.jpg',
    };
    const avatarAssetIds: string[] = [];
    for (const fname of Object.values(avatarMap)) {
      const fpath = path.join(photosDir, fname);
      try {
        const buf = await fs.readFile(fpath);
        const aid = detUuid(`media:avatar:${fname}`);
        await fs.writeFile(path.join(mediaDir, `${aid}.jpeg`), buf);
        await prisma.mediaAsset.upsert({
          where: { id: aid },
          update: { byteSize: buf.length, mimeType: 'image/jpeg', status: 'ready' },
          create: {
            id: aid,
            ownerUserId: aaravId,
            bucket: config.OBJECT_STORAGE_BUCKET,
            objectKey: `${aaravId}/${aid}.jpeg`,
            mediaKind: 'image',
            mimeType: 'image/jpeg',
            byteSize: buf.length,
            visibility: 'public',
            status: 'ready',
          },
        });
        avatarAssetIds.push(aid);
      } catch {
        // Optional avatar file missing
      }
    }
    const handlesList = DEMO_PROFILES.map((u) => u.handle);
    for (let i = 0; i < handlesList.length; i++) {
      const handle = handlesList[i]!;
      const uid = userIds.get(handle);
      if (!uid || avatarAssetIds.length === 0) continue;
      const mapped = avatarMap[handle];
      const aid = mapped ? detUuid(`media:avatar:${mapped}`) : avatarAssetIds[i % avatarAssetIds.length]!;
      await prisma.userProfile.updateMany({ where: { userId: uid }, data: { avatarAssetId: aid } });
    }

    // Check for pre-generated playable demo MP4s if present in apps/api/demo-media/
    const demoMp4Dir = path.resolve(process.cwd(), '../../apps/api/demo-media');
    const mp4Ids: string[] = [];
    try {
      const files = (await fs.readdir(demoMp4Dir)).filter((f) => f.endsWith('.mp4')).sort();
      for (const f of files) {
        const id = detUuid(`media:mp4:${f}`);
        const buf = await fs.readFile(path.join(demoMp4Dir, f));
        await fs.writeFile(path.join(mediaDir, `${id}.mp4`), buf);
        await prisma.mediaAsset.upsert({
          where: { id },
          update: { byteSize: buf.length, status: 'ready' },
          create: {
            id,
            ownerUserId: rohanId,
            bucket: config.OBJECT_STORAGE_BUCKET,
            objectKey: `${rohanId}/${id}.mp4`,
            mediaKind: 'video',
            mimeType: 'video/mp4',
            byteSize: buf.length,
            visibility: 'public',
            status: 'ready',
          },
        });
        mp4Ids.push(id);
      }
    } catch {
      // No pre-generated MP4s yet — video rows will still seed cleanly without broken file links
    }

    // 5. Follows (Aarav follows 14 users; 12 demo users follow Aarav back for genuine counters)
    const customerHandles = DEMO_PROFILES.filter((u) => u.role === 'standard_user').map((u) => u.handle);
    for (let i = 1; i < Math.min(16, customerHandles.length); i++) {
      const target = userIds.get(customerHandles[i]!)!;
      const isPrivateReq = customerHandles[i] === 'priya_joshi';
      await prisma.follow.upsert({
        where: { followerId_followingId: { followerId: aaravId, followingId: target } },
        update: {},
        create: { followerId: aaravId, followingId: target, status: isPrivateReq ? 'pending' : 'accepted' },
      });
      if (i <= 12 && !isPrivateReq) {
        await prisma.follow.upsert({
          where: { followerId_followingId: { followerId: target, followingId: aaravId } },
          update: {},
          create: { followerId: target, followingId: aaravId, status: 'accepted' },
        });
      }
    }
    await prisma.follow.upsert({
      where: { followerId_followingId: { followerId: adityaId, followingId: priyaId } },
      update: {},
      create: { followerId: adityaId, followingId: priyaId, status: 'pending' },
    });

    // 6. 60 Social Posts (Instagram-style: rich photo posts right at the top!) + Comments + Likes
    for (let i = 0; i < 60; i++) {
      const id = detUuid(`post:${i}`);
      const authorHandle = i < 9 ? (i % 3 === 0 ? 'aarav_sharma' : customerHandles[i % 6]!) : customerHandles[i % 20]!;
      const authorId = userIds.get(authorHandle)!;
      const body = POST_BODIES[i % POST_BODIES.length]!;
      const hasMedia = i < 30 || i % 2 === 0;
      const freshTime = new Date(Date.now() - i * 1_080_000 + 60_000);
      await prisma.post.upsert({
        where: { id },
        update: {
          authorId,
          contentType: hasMedia ? 'image' : 'text',
          body: `${body}`,
          createdAt: freshTime,
        },
        create: {
          id,
          authorId,
          contentType: hasMedia ? 'image' : 'text',
          body: `${body}`,
          hashtags: ['zoomlefly', i % 2 === 0 ? 'nepal' : 'india'],
          visibility: 'public',
          likesCount: 24 + ((i * 17) % 380),
          commentsCount: 2,
          repostsCount: 3 + (i % 19),
          createdAt: freshTime,
        },
      });
      if (hasMedia && sampleMediaIds.length > 0) {
        await prisma.postMedia.deleteMany({ where: { postId: id } });
        await prisma.postMedia.create({
          data: { postId: id, mediaAssetId: sampleMediaIds[i % sampleMediaIds.length]!, sortOrder: 0 },
        });
      }
      for (let c = 0; c < 2; c++) {
        const cid = detUuid(`comment:${i}:${c}`);
        await prisma.postComment.upsert({
          where: { id: cid },
          update: {},
          create: {
            id: cid,
            postId: id,
            authorId: userIds.get(customerHandles[(i + c + 1) % 20]!)!,
            body: c === 0 ? 'Clean frame! Love the light here.' : 'Saved for my next trip!',
          },
        });
      }
    }

    // Recompute genuine cached profile counts from real database rows
    for (const handle of customerHandles) {
      const uid = userIds.get(handle)!;
      const [postsCount, followersCount, followingCount] = await Promise.all([
        prisma.post.count({ where: { authorId: uid, status: 'published', deletedAt: null } }),
        prisma.follow.count({ where: { followingId: uid, status: 'accepted' } }),
        prisma.follow.count({ where: { followerId: uid, status: 'accepted' } }),
      ]);
      await prisma.userProfile.updateMany({
        where: { userId: uid },
        data: { postsCount, followersCount, followingCount },
      });
    }

    // 7. 20 Active 24h Stories
    for (let i = 0; i < 20; i++) {
      const id = detUuid(`story:${i}`);
      await prisma.story.upsert({
        where: { id },
        update: {
          mediaAssetId: sampleMediaIds[i % sampleMediaIds.length]!,
          expiresAt: new Date(Date.now() + 22 * 3_600_000),
          createdAt: new Date(Date.now() - i * 300_000 + 60_000),
        },
        create: {
          id,
          authorId: userIds.get(customerHandles[i % 20]!)!,
          mediaAssetId: sampleMediaIds[i % sampleMediaIds.length]!,
          caption: `Moment #${i + 1} · Exploring Nepal & India`,
          visibility: 'public',
          expiresAt: new Date(Date.now() + 22 * 3_600_000),
          viewsCount: 12 + i * 3,
        },
      });
    }

    // 8. 6 Channels + 20 Reels + 10 Long Videos
    const channelDefs = [
      { handle: 'travel_nepal', name: 'Travel Nepal', owner: aaravId },
      { handle: 'jabalpur_lens', name: 'Jabalpur Lens', owner: rohanId },
      { handle: 'zoomle_learn', name: 'Zoomle Learn Studio', owner: saanviId },
      { handle: 'himalaya_trails', name: 'Himalaya Trails', owner: anishaId },
      { handle: 'chai_and_code', name: 'Chai & Code', owner: adityaId },
      { handle: 'events_southasia', name: 'Events South Asia', owner: kabirId },
    ];
    const chIds: string[] = [];
    for (const ch of channelDefs) {
      const cid = detUuid(`channel:${ch.handle}`);
      const existing = await prisma.channel.findUnique({ where: { handle: ch.handle } });
      if (existing) {
        chIds.push(existing.id);
      } else {
        await prisma.channel.create({ data: { id: cid, ownerUserId: ch.owner, handle: ch.handle, name: ch.name, description: `Official ${ch.name} channel.` } });
        chIds.push(cid);
      }
    }
    const reelTitles = [
      'Morning light at Phewa Lake', 'Jabalpur sandstone lanes', 'Pour-over coffee in Pokhara',
      'Patan Durbar Square walk', 'Editing Reels on mobile', 'Annapurna sunrise timelapse',
      'Mumbai coastal road sunset', 'Kathmandu street food stop', 'Quick framing tip #1',
      'Chitwan misty morning', 'Acoustic riff in G major', 'Jaipur pink arches',
      'Yoga flow at dawn', 'Packing light for treks', 'Night lights in Thamel',
      'Rule of thirds in 30s', 'Local bazaar colors', 'Tea estates of Darjeeling',
      'Cycling Begnas Lake loop', 'Golden hour silhouettes',
    ];
    for (let i = 0; i < 20; i++) {
      const id = detUuid(`reel:${i}`);
      const mediaAssetId = mp4Ids.length ? mp4Ids[i % mp4Ids.length]! : sampleMediaIds[i % sampleMediaIds.length]!;
      await prisma.video.upsert({
        where: { id },
        update: { mediaAssetId },
        create: {
          id,
          authorId: i % 2 === 0 ? rohanId : aaravId,
          channelId: chIds[i % chIds.length]!,
          mediaAssetId,
          kind: 'reel',
          title: reelTitles[i]!,
          description: 'Demo Reel on Zoomle Fly — real streaming playback test asset.',
          category: i % 3 === 0 ? 'travel' : i % 3 === 1 ? 'photography' : 'lifestyle',
          durationSeconds: 18 + (i % 30),
          viewsCount: 150 + i * 37,
          likesCount: 24 + i * 9,
          processingStatus: 'ready',
          status: 'published',
        },
      });
    }
    for (let i = 0; i < 10; i++) {
      const id = detUuid(`video:long:${i}`);
      const mediaAssetId = mp4Ids.length ? mp4Ids[i % mp4Ids.length]! : sampleMediaIds[i % sampleMediaIds.length]!;
      await prisma.video.upsert({
        where: { id },
        update: { mediaAssetId },
        create: {
          id,
          authorId: saanviId,
          channelId: chIds[i % chIds.length]!,
          mediaAssetId,
          kind: 'long',
          title: `Zoomle Guide #${i + 1}: Mastering Mobile Storytelling`,
          description: 'Full-length demo lesson & creator walkthrough.',
          category: i % 2 === 0 ? 'education' : 'travel',
          durationSeconds: 240 + i * 60,
          viewsCount: 400 + i * 85,
          likesCount: 65 + i * 11,
          processingStatus: 'ready',
          status: 'published',
        },
      });
    }

    // 9. 10 Direct Message Conversations (1 locked!) + 100 Messages
    const lockPinHash = await hashPassword('2468');
    for (let i = 0; i < 10; i++) {
      const peerId = userIds.get(customerHandles[i + 1]!)!;
      const [userAId, userBId] = [aaravId, peerId].sort() as [string, string];
      const existing = await prisma.conversation.findUnique({ where: { userAId_userBId: { userAId, userBId } } });
      const convId = existing?.id ?? detUuid(`conv:${i}`);
      const isLocked = i === 1; // 2nd conversation locked with demo PIN 2468
      await prisma.conversation.upsert({
        where: { userAId_userBId: { userAId, userBId } },
        update: {},
        create: {
          id: convId,
          userAId,
          userBId,
          isLocked,
          lockPinHash: isLocked ? lockPinHash : null,
          lastMessageAt: new Date(Date.now() - i * 1800_000),
        },
      });
      for (let m = 0; m < 10; m++) {
        const msgId = detUuid(`msg:${i}:${m}`);
        await prisma.message.upsert({
          where: { id: msgId },
          update: {},
          create: {
            id: msgId,
            conversationId: convId,
            senderId: m % 2 === 0 ? aaravId : peerId,
            clientMsgId: `seed_${i}_${m}`,
            body: isLocked ? `Private locked note #${m + 1}` : `Hey! Demo message #${m + 1} regarding our upcoming meetup.`,
            createdAt: new Date(Date.now() - (i * 1800_000 + (10 - m) * 60_000)),
          },
        });
      }
    }

    // 10. 8 Communities + Posts
    const commNames = [
      ['pokhara-trekkers', 'Pokhara Trekkers', 'public'],
      ['india-photographers', 'India Photographers', 'public'],
      ['nepal-developers', 'Nepal Developers', 'public'],
      ['digital-learners', 'Digital Learners Hub', 'public'],
      ['mumbai-creators', 'Mumbai Creators Circle', 'private'],
      ['coffee-enthusiasts', 'Himalayan Coffee Lovers', 'public'],
      ['weekend-cyclists', 'Weekend Cyclists', 'public'],
      ['book-readers-club', 'South Asia Book Club', 'public'],
    ] as const;
    for (const [slug, name, visibility] of commNames) {
      const existing = await prisma.community.findUnique({ where: { slug } });
      const cid = existing?.id ?? detUuid(`comm:${slug}`);
      if (!existing) {
        await prisma.community.create({
          data: {
            id: cid,
            ownerUserId: anishaId,
            slug,
            name,
            description: `Active Zoomle Fly community for ${name}.`,
            rules: 'Be respectful, no spam, keep discussions constructive.',
            visibility,
            membersCount: 1,
          },
        });
        await prisma.communityMember.create({ data: { communityId: cid, userId: anishaId, role: 'owner', status: 'active' } });
      }
      const cpid = detUuid(`commpost:${slug}`);
      await prisma.communityPost.upsert({
        where: { id: cpid },
        update: {},
        create: { id: cpid, communityId: cid, authorId: anishaId, body: `Welcome to ${name}! Introduce yourself below.` },
      });
    }

    // 11. 6 LMS Courses + 24 Lessons
    const courseTitles = [
      ['Mobile Photography Basics', 'photography', false],
      ['Short-Form Storytelling', 'filmmaking', false],
      ['Advanced Color Grading', 'filmmaking', true],
      ['Social Media Growth Guide', 'marketing', false],
      ['TypeScript & API Fundamentals', 'tech', true],
      ['Mindful Digital Habits', 'wellness', false],
    ] as const;
    for (let i = 0; i < courseTitles.length; i++) {
      const [title, category, isPremium] = courseTitles[i]!;
      const cid = detUuid(`course:${i}`);
      await prisma.course.upsert({
        where: { id: cid },
        update: {},
        create: {
          id: cid,
          instructorId: saanviId,
          title,
          description: `Structured Zoomle Fly LMS course covering ${title}.`,
          category,
          isPremium,
          status: 'published',
        },
      });
      for (let l = 0; l < 4; l++) {
        const lid = detUuid(`lesson:${i}:${l}`);
        await prisma.courseLesson.upsert({
          where: { id: lid },
          update: {},
          create: {
            id: lid,
            courseId: cid,
            title: `Lesson ${l + 1}: Core Concepts`,
            contentType: 'text',
            body: `Detailed study notes for ${title} — Lesson ${l + 1}. Practice with your phone camera or notebook today.`,
            sortOrder: l,
          },
        });
      }
    }

    // 12. 8 Upcoming Events
    const eventDefs = [
      ['Pokhara Sunrise Photo Walk', 'Lakeside Hall, Pokhara', 'Asia/Kathmandu', 40],
      ['Kathmandu JS & Mobile Meetup', 'Jhamsikhel Tech Space', 'Asia/Kathmandu', 60],
      ['Mumbai Street Photo Session', 'Bandra Fort, Mumbai', 'Asia/Kolkata', 30],
      ['Jabalpur Creators Summit', 'Civic Centre Hall', 'Asia/Kolkata', 80],
      ['Chitwan Conservation Talk', 'Online / Sauraha', 'Asia/Kathmandu', 100],
      ['Design Tokens Workshop', 'Bengaluru Studio', 'Asia/Kolkata', 25],
      ['Himalayan Coffee Tasting', 'Patan, Lalitpur', 'Asia/Kathmandu', 20],
      ['Quiz Night Live (In-Person)', 'Thamel Cafe, Kathmandu', 'Asia/Kathmandu', 50],
    ] as const;
    for (let i = 0; i < eventDefs.length; i++) {
      const [title, venue, timezone, capacity] = eventDefs[i]!;
      const eid = detUuid(`event:${i}`);
      await prisma.event.upsert({
        where: { id: eid },
        update: {},
        create: {
          id: eid,
          organizerId: kabirId,
          title,
          description: `Join fellow Zoomle Fly members for ${title}.`,
          venue,
          timezone,
          capacity,
          registeredCount: 3 + i,
          startsAt: new Date(Date.now() + (i + 2) * 86_400_000),
          endsAt: new Date(Date.now() + (i + 2) * 86_400_000 + 7_200_000),
          status: 'published',
        },
      });
    }

    // 13. 15 Puzzles, Tasks & Quizzes (Section 14A)
    for (let i = 0; i < 15; i++) {
      const kind = i % 3 === 0 ? 'quiz' : i % 3 === 1 ? 'puzzle' : 'task';
      const cid = detUuid(`challenge:${i}`);
      const exists = await prisma.challenge.findUnique({ where: { id: cid } });
      if (!exists) {
        await prisma.challenge.create({
          data: {
            id: cid,
            kind,
            title: kind === 'quiz' ? `South Asia Trivia #${i + 1}` : kind === 'puzzle' ? `Daily Word & Logic Puzzle #${i + 1}` : `Daily Community Task #${i + 1}`,
            description: `Non-cash Zoomle Fly ${kind} challenge (Section 14A).`,
            maxAttempts: 3,
            status: 'published',
            questions: {
              create: [
                {
                  prompt: kind === 'quiz' ? 'Which city hosts Phewa Lake?' : kind === 'puzzle' ? 'If 2 photographers shoot 2 scenes in 2 min, how many scenes do 4 shoot in 2 min?' : 'Share a thoughtful comment on a friend’s post today!',
                  options: kind === 'quiz' ? ['Pokhara', 'Jaipur', 'Kochi', 'Pune'] : kind === 'puzzle' ? ['2', '4', '6', '8'] : ['Completed', 'Not yet'],
                  correctOption: kind === 'quiz' ? 'Pokhara' : kind === 'puzzle' ? '4' : 'Completed',
                  points: 10,
                  sortOrder: 0,
                },
                {
                  prompt: 'Which country uses NPR currency?',
                  options: ['India', 'Nepal', 'Bhutan'],
                  correctOption: 'Nepal',
                  points: 10,
                  sortOrder: 1,
                },
              ],
            },
          },
        });
      }
    }

    // 14. Custom Ad Campaigns (from seeded advertisers)
    const himalayanUser = userIds.get('himalayan_digital')!;
    const himalayanAdv = await prisma.advertiserAccount.findUnique({ where: { userId: himalayanUser } });
    const deccanUser = userIds.get('deccan_roasters')!;
    const deccanAdv = await prisma.advertiserAccount.findUnique({ where: { userId: deccanUser } });
    const camps = [
      { adv: himalayanAdv?.id, title: 'Pokhara Lakeside Retreat', desc: 'Weekend stay packages starting NPR 4,500.', placement: 'feed', cc: 'NP', status: 'active', imp: 1420, clk: 84 },
      { adv: himalayanAdv?.id, title: 'Everest Trek Gear Sale', desc: '20% off jackets for Zoomle members.', placement: 'banner', cc: 'NP', status: 'submitted', imp: 0, clk: 0 },
      { adv: deccanAdv?.id, title: 'Monsoon Arabica Roast', desc: 'Freshly roasted beans shipped across India.', placement: 'feed', cc: 'IN', status: 'active', imp: 2180, clk: 129 },
      { adv: deccanAdv?.id, title: 'Cold Brew Starter Kit', desc: 'Brew cafe-grade coffee at home.', placement: 'reels', cc: 'IN', status: 'paused', imp: 510, clk: 19 },
    ];
    for (let i = 0; i < camps.length; i++) {
      const c = camps[i]!;
      if (!c.adv) continue;
      await prisma.adCampaign.upsert({
        where: { id: detUuid(`camp:${i}`) },
        update: {},
        create: {
          id: detUuid(`camp:${i}`),
          advertiserId: c.adv,
          title: c.title,
          description: c.desc,
          placement: c.placement,
          countryCode: c.cc,
          category: 'local',
          mediaAssetId: sampleMediaIds[i % sampleMediaIds.length]!,
          status: c.status,
          impressions: c.imp,
          clicks: c.clk,
        },
      });
    }

    // 15. 30 Notifications for Aarav
    for (let i = 0; i < 30; i++) {
      const nid = detUuid(`notif:${i}`);
      await prisma.notification.upsert({
        where: { id: nid },
        update: {},
        create: {
          id: nid,
          recipientId: aaravId,
          actorId: userIds.get(customerHandles[(i + 1) % 20]!)!,
          type: i % 3 === 0 ? 'like' : i % 3 === 1 ? 'comment' : 'follow',
          entityType: i % 3 === 2 ? 'user' : 'post',
          entityId: i % 3 === 2 ? aaravId : detUuid(`post:${i % 10}`),
          createdAt: new Date(Date.now() - i * 1200_000),
        },
      });
    }

    // Save local-only gitignored credentials reference outside repo (NEVER printed in reports)
    await fs.writeFile(
      credsOut,
      JSON.stringify(
        {
          warning: 'LOCAL UAT ONLY — DO NOT COMMIT OR SHARE IN PUBLIC LOGS',
          primaryCustomerEmail: 'aarav.demo@zoomlefly.local',
          premiumCustomerEmail: 'aditi.demo@zoomlefly.local',
          advertiserEmail: 'adv.himalayan@zoomlefly.local',
          superAdminEmail: 'admin.demo@zoomlefly.local',
          demoPassword,
          lockedChatPin: '2468',
          adminTotpSecret,
          generatedAt: new Date().toISOString(),
        },
        null,
        2,
      ),
      { mode: 0o600 },
    );

    console.log(
      JSON.stringify({
        status: 'DEMO_SEED_OK',
        users: DEMO_PROFILES.length,
        posts: 60,
        stories: 20,
        channels: chIds.length,
        reels: 20,
        longVideos: 10,
        mp4AssetsLoaded: mp4Ids.length,
        conversations: 10,
        messages: 100,
        communities: commNames.length,
        courses: courseTitles.length,
        events: eventDefs.length,
        challenges: 15,
        notifications: 30,
      }),
    );
    void aditiId;
  } finally {
    await prisma.$disconnect();
    await pool.end();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

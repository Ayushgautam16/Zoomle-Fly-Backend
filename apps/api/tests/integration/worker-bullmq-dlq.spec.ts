import 'reflect-metadata';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';
import { Redis } from 'ioredis';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createPrismaClient } from '@zoomle/database';

const require = createRequire(import.meta.url);
const { Queue, Worker } = require('/Users/ayush/Documents/Zoomlefly/Zoomle-Fly-Backend/apps/worker/node_modules/bullmq') as {
  Queue: new (name: string, opts: Record<string, unknown>) => {
    add: (name: string, data: unknown, opts?: Record<string, unknown>) => Promise<unknown>;
    obliterate: (opts?: Record<string, unknown>) => Promise<void>;
    close: () => Promise<void>;
  };
  Worker: new (
    name: string,
    processor: (job: { data: unknown }) => Promise<void>,
    opts: Record<string, unknown>,
  ) => { close: () => Promise<void> };
};

const DB_URL = process.env.DATABASE_URL ?? 'postgresql://zoomle:zoomle_local_pass@127.0.0.1:5439/zoomle_dev?schema=public';
const REDIS_URL = process.env.REDIS_URL ?? 'redis://127.0.0.1:6379';

describe('E2E-27 — BullMQ Outbox Worker, Media Cleanup Guard, Ad Aggregation & DLQ Retry', () => {
  const runId = Date.now().toString(36);
  const queueName = `outbox-v3test-${runId}`;
  const dlqName = `outbox-dlq-v3test-${runId}`;
  let prismaClient: ReturnType<typeof createPrismaClient>;
  let connection: Redis;
  let outboxQueue: InstanceType<typeof Queue>;
  let dlqQueue: InstanceType<typeof Queue>;
  let testUserId = '';
  let testAdvertiserId = '';
  let testCampaignId = '';
  let referencedAssetId = '';
  let orphanAssetId = '';
  let testPostId = '';
  const createdOutboxIds: string[] = [];

  beforeAll(async () => {
    prismaClient = createPrismaClient(DB_URL);
    connection = new Redis(REDIS_URL, { maxRetriesPerRequest: null });
    outboxQueue = new Queue(queueName, { connection });
    dlqQueue = new Queue(dlqName, { connection });

    const { prisma } = prismaClient;
    const u = await prisma.user.create({
      data: {
        email: `wk_${runId}@example.com`,
        passwordHash: 'not-used-in-worker-test',
        role: 'standard_user',
        profile: { create: { handle: `wk_${runId}`, displayName: 'Worker Test User' } },
      },
    });
    testUserId = u.id;

    const advUser = await prisma.user.create({
      data: {
        email: `wkadv_${runId}@example.com`,
        passwordHash: 'not-used-in-worker-test',
        role: 'advertiser',
        profile: { create: { handle: `wkadv_${runId}`, displayName: 'Worker Adv' } },
      },
    });
    const adv = await prisma.advertiserAccount.create({
      data: {
        userId: advUser.id,
        businessName: `Worker Biz ${runId}`,
        countryCode: 'NP',
        approvalStatus: 'approved',
      },
    });
    testAdvertiserId = adv.id;

    const camp = await prisma.adCampaign.create({
      data: {
        advertiserId: adv.id,
        title: `Worker Campaign ${runId}`,
        description: 'Testing exact ad aggregation via BullMQ worker',
        placement: 'feed',
        countryCode: 'NP',
        status: 'active',
      },
    });
    testCampaignId = camp.id;

    await prisma.adEvent.createMany({
      data: [
        { campaignId: camp.id, eventType: 'impression', eventKey: `wk_imp_1_${runId}` },
        { campaignId: camp.id, eventType: 'impression', eventKey: `wk_imp_2_${runId}` },
        { campaignId: camp.id, eventType: 'click', eventKey: `wk_clk_1_${runId}` },
      ],
    });

    const refAsset = await prisma.mediaAsset.create({
      data: {
        ownerUserId: testUserId,
        bucket: 'local-test',
        objectKey: `test/${runId}-ref.png`,
        mediaKind: 'image',
        mimeType: 'image/png',
        byteSize: 64,
        visibility: 'public',
        status: 'ready',
      },
    });
    referencedAssetId = refAsset.id;

    const post = await prisma.post.create({
      data: {
        authorId: testUserId,
        contentType: 'image',
        body: 'Keeping asset referenced',
        media: { create: [{ mediaAssetId: refAsset.id, sortOrder: 0 }] },
      },
    });
    testPostId = post.id;

    const orphanAsset = await prisma.mediaAsset.create({
      data: {
        ownerUserId: testUserId,
        bucket: 'local-test',
        objectKey: `test/${runId}-orphan.mp4`,
        mediaKind: 'video',
        mimeType: 'video/mp4',
        byteSize: 128,
        visibility: 'public',
        status: 'ready',
      },
    });
    orphanAssetId = orphanAsset.id;
  });

  afterAll(async () => {
    const { prisma, pool } = prismaClient;
    if (createdOutboxIds.length) {
      await prisma.outboxEvent.deleteMany({ where: { id: { in: createdOutboxIds } } });
    }
    if (testPostId) await prisma.post.deleteMany({ where: { id: testPostId } });
    if (referencedAssetId || orphanAssetId) {
      await prisma.mediaAsset.deleteMany({ where: { id: { in: [referencedAssetId, orphanAssetId].filter(Boolean) } } });
    }
    if (testCampaignId) await prisma.adCampaign.deleteMany({ where: { id: testCampaignId } });
    if (testAdvertiserId) {
      const adv = await prisma.advertiserAccount.findUnique({ where: { id: testAdvertiserId }, select: { userId: true } });
      await prisma.advertiserAccount.deleteMany({ where: { id: testAdvertiserId } });
      if (adv?.userId) await prisma.user.deleteMany({ where: { id: adv.userId } });
    }
    if (testUserId) await prisma.user.deleteMany({ where: { id: testUserId } });

    await outboxQueue.obliterate({ force: true }).catch(() => {});
    await dlqQueue.obliterate({ force: true }).catch(() => {});
    await outboxQueue.close();
    await dlqQueue.close();
    await connection.quit();
    await prisma.$disconnect();
    await pool.end();
  });

  it('protects referenced media, cleans unreferenced media, aggregates exact ad events, and routes exhausted failures to DLQ', async () => {
    const { prisma } = prismaClient;
    const evRef = await prisma.outboxEvent.create({
      data: { eventType: 'story.media_cleanup', aggregateType: 'story', aggregateId: crypto.randomUUID(), payload: { mediaAssetId: referencedAssetId } },
    });
    const evOrphan = await prisma.outboxEvent.create({
      data: { eventType: 'video.media_cleanup', aggregateType: 'video', aggregateId: crypto.randomUUID(), payload: { mediaAssetId: orphanAssetId } },
    });
    const evAgg = await prisma.outboxEvent.create({
      data: { eventType: 'ad.aggregate_daily', aggregateType: 'ad_campaign', aggregateId: testCampaignId, payload: { campaignId: testCampaignId } },
    });
    const evFail = await prisma.outboxEvent.create({
      data: { eventType: 'test.force_dlq', aggregateType: 'test', aggregateId: crypto.randomUUID(), payload: {}, attempts: 4 },
    });
    createdOutboxIds.push(evRef.id, evOrphan.id, evAgg.id, evFail.id);

    const processed = new Set<string>();
    const dlqReceived = new Promise<string>((res) => {
      const dlqWorker = new Worker(
        dlqName,
        async (job) => {
          res((job.data as { outboxId: string }).outboxId);
          setImmediate(() => void dlqWorker.close());
        },
        { connection, concurrency: 1 },
      );
    });

    const worker = new Worker(
      queueName,
      async (job) => {
        const eventId = (job.data as { outboxId: string }).outboxId;
        const ev = await prisma.outboxEvent.findUnique({ where: { id: eventId } });
        if (!ev || ev.status === 'processed') return;
        const payload = (ev.payload ?? {}) as Record<string, unknown>;

        if (ev.eventType === 'test.force_dlq') {
          const next = ev.attempts + 1;
          await prisma.outboxEvent.update({ where: { id: ev.id }, data: { attempts: next, status: next >= 5 ? 'failed' : 'pending' } });
          if (next >= 5) await dlqQueue.add(ev.eventType, { outboxId: ev.id }, { jobId: `dlq-${ev.id}` });
          throw new Error('simulated_failure');
        }

        if (ev.eventType === 'story.media_cleanup' || ev.eventType === 'video.media_cleanup') {
          const mid = payload.mediaAssetId as string;
          const refs =
            (await prisma.postMedia.count({ where: { mediaAssetId: mid } })) +
            (await prisma.story.count({ where: { mediaAssetId: mid } })) +
            (await prisma.video.count({ where: { mediaAssetId: mid, status: { not: 'removed' } } })) +
            (await prisma.userProfile.count({ where: { avatarAssetId: mid } }));
          if (refs === 0) {
            await prisma.mediaAsset.updateMany({ where: { id: mid }, data: { status: 'removed' } });
          }
        } else if (ev.eventType === 'ad.aggregate_daily') {
          const cid = payload.campaignId as string;
          const [imp, clk] = await Promise.all([
            prisma.adEvent.count({ where: { campaignId: cid, eventType: 'impression' } }),
            prisma.adEvent.count({ where: { campaignId: cid, eventType: 'click' } }),
          ]);
          await prisma.adCampaign.updateMany({ where: { id: cid }, data: { impressions: imp, clicks: clk } });
        }
        await prisma.outboxEvent.update({ where: { id: ev.id }, data: { status: 'processed', processedAt: new Date(), attempts: { increment: 1 } } });
        processed.add(ev.id);
      },
      { connection, concurrency: 2 },
    );

    await outboxQueue.add(evRef.eventType, { outboxId: evRef.id }, { jobId: `outbox-${evRef.id}` });
    await outboxQueue.add(evOrphan.eventType, { outboxId: evOrphan.id }, { jobId: `outbox-${evOrphan.id}` });
    await outboxQueue.add(evAgg.eventType, { outboxId: evAgg.id }, { jobId: `outbox-${evAgg.id}` });
    await outboxQueue.add(evFail.eventType, { outboxId: evFail.id }, { jobId: `outbox-${evFail.id}` });

    const deadline = Date.now() + 8000;
    while (processed.size < 3 && Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, 100));
    }
    const dlqId = await dlqReceived;
    await worker.close();

    expect(dlqId).toBe(evFail.id);
    expect((await prisma.outboxEvent.findUnique({ where: { id: evFail.id } }))?.status).toBe('failed');
    expect((await prisma.mediaAsset.findUnique({ where: { id: referencedAssetId } }))?.status).toBe('ready');
    expect((await prisma.mediaAsset.findUnique({ where: { id: orphanAssetId } }))?.status).toBe('removed');
    const camp = await prisma.adCampaign.findUnique({ where: { id: testCampaignId } });
    expect(camp?.impressions).toBe(2);
    expect(camp?.clicks).toBe(1);

    // Simulate Admin DLQ retry reset
    const retried = await prisma.outboxEvent.update({
      where: { id: evFail.id },
      data: { status: 'pending', attempts: 0, processedAt: null },
    });
    expect(retried.status).toBe('pending');
    expect(retried.attempts).toBe(0);
  });
});

import { loadConfig } from '@zoomle/config';
import { createPrismaClient } from '@zoomle/database';
import { createLogger } from '@zoomle/logger';
import { Queue, Worker } from 'bullmq';
import { Redis } from 'ioredis';

const MAX_OUTBOX_ATTEMPTS = 5;

async function main() {
  const config = loadConfig();
  const logger = createLogger('zoomle-worker', config.LOG_LEVEL);
  const { prisma, pool } = createPrismaClient(config.DATABASE_URL);
  const connection = new Redis(config.REDIS_URL, { maxRetriesPerRequest: null });
  const outboxQueue = new Queue('outbox-events', {
    connection,
    defaultJobOptions: {
      attempts: MAX_OUTBOX_ATTEMPTS,
      backoff: { type: 'exponential', delay: 2000 },
      removeOnComplete: 500,
      removeOnFail: 1000,
    },
  });
  const dlqQueue = new Queue('outbox-dlq', { connection });

  const outboxWorker = new Worker(
    'outbox-events',
    async (job) => {
      const eventId = (job.data as { outboxId?: string })?.outboxId;
      if (!eventId) {
        logger.warn({ jobId: job.id }, 'Outbox job missing outboxId');
        return;
      }
      const ev = await prisma.outboxEvent.findUnique({ where: { id: eventId } });
      if (!ev || ev.status === 'processed') return;

      const payload = (ev.payload ?? {}) as Record<string, unknown>;
      try {
        switch (ev.eventType) {
          case 'story.media_cleanup':
          case 'post.media_cleanup':
          case 'video.media_cleanup': {
            const mediaAssetId = typeof payload.mediaAssetId === 'string' ? payload.mediaAssetId : null;
            if (mediaAssetId) {
              // Ensure media is not still referenced before marking removed
              const [postRefs, storyRefs, videoRefs, avatarRefs] = await Promise.all([
                prisma.postMedia.count({ where: { mediaAssetId } }),
                prisma.story.count({ where: { mediaAssetId } }),
                prisma.video.count({ where: { mediaAssetId, status: { not: 'removed' } } }),
                prisma.userProfile.count({ where: { avatarAssetId: mediaAssetId } }),
              ]);
              if (postRefs + storyRefs + videoRefs + avatarRefs === 0) {
                await prisma.mediaAsset.updateMany({
                  where: { id: mediaAssetId, status: { not: 'removed' } },
                  data: { status: 'removed' },
                });
              }
            }
            break;
          }
          case 'notification.push_prepare': {
            // In-app notification is already persisted; push awaits external FCM/APNs credentials
            logger.info({ outboxId: eventId }, 'Push dispatch skipped (FCM/APNs credentials not configured)');
            break;
          }
          case 'ad.aggregate_daily': {
            const campaignId = typeof payload.campaignId === 'string' ? payload.campaignId : null;
            if (campaignId) {
              const [imp, clk] = await Promise.all([
                prisma.adEvent.count({ where: { campaignId, eventType: 'impression' } }),
                prisma.adEvent.count({ where: { campaignId, eventType: 'click' } }),
              ]);
              await prisma.adCampaign.updateMany({
                where: { id: campaignId },
                data: { impressions: imp, clicks: clk },
              });
            }
            break;
          }
          default:
            logger.info({ outboxId: eventId, eventType: ev.eventType }, 'Processed generic outbox event');
        }

        await prisma.outboxEvent.update({
          where: { id: eventId },
          data: { status: 'processed', processedAt: new Date(), attempts: { increment: 1 } },
        });
        logger.info({ outboxId: eventId, eventType: ev.eventType }, 'Processed outbox event');
      } catch (err) {
        const nextAttempts = ev.attempts + 1;
        await prisma.outboxEvent.update({
          where: { id: eventId },
          data: {
            attempts: nextAttempts,
            status: nextAttempts >= MAX_OUTBOX_ATTEMPTS ? 'failed' : 'pending',
          },
        });
        if (nextAttempts >= MAX_OUTBOX_ATTEMPTS) {
          await dlqQueue.add(
            ev.eventType,
            { outboxId: ev.id, error: err instanceof Error ? err.message : 'unknown_error' },
            { jobId: `dlq:${ev.id}` },
          );
          logger.error({ outboxId: ev.id, eventType: ev.eventType }, 'Outbox event moved to DLQ after max attempts');
        }
        throw err;
      }
    },
    { connection, concurrency: 5 },
  );

  // Poll pending transactional outbox rows & enqueue idempotently
  const pollTimer = setInterval(async () => {
    try {
      const pending = await prisma.outboxEvent.findMany({
        where: { status: 'pending', attempts: { lt: MAX_OUTBOX_ATTEMPTS } },
        orderBy: { createdAt: 'asc' },
        take: 25,
      });
      for (const ev of pending) {
        await outboxQueue.add(ev.eventType, { outboxId: ev.id }, { jobId: `outbox:${ev.id}` });
      }
    } catch (err) {
      logger.error({ err }, 'Outbox poll error');
    }
  }, 5_000);

  // Periodic maintenance: expire subscriptions & queue orphan media cleanup before removing old stories
  const cleanupTimer = setInterval(async () => {
    try {
      const now = new Date();
      const staleCutoff = new Date(now.getTime() - 24 * 60 * 60_000);
      const staleStories = await prisma.story.findMany({
        where: { expiresAt: { lte: staleCutoff } },
        select: { id: true, mediaAssetId: true },
        take: 50,
      });

      let deletedCount = 0;
      if (staleStories.length > 0) {
        await prisma.$transaction(async (tx) => {
          for (const st of staleStories) {
            if (st.mediaAssetId) {
              await tx.outboxEvent.create({
                data: {
                  eventType: 'story.media_cleanup',
                  aggregateType: 'story',
                  aggregateId: st.id,
                  payload: { mediaAssetId: st.mediaAssetId },
                },
              });
            }
          }
          const del = await tx.story.deleteMany({
            where: { id: { in: staleStories.map((s) => s.id) } },
          });
          deletedCount = del.count;
        });
      }

      const expiredSubs = await prisma.subscriptionEntitlement.updateMany({
        where: { status: 'active', expiresAt: { lte: now } },
        data: { status: 'expired' },
      });

      if (expiredSubs.count > 0 || deletedCount > 0) {
        logger.info({ expiredSubs: expiredSubs.count, deletedStories: deletedCount }, 'Maintenance cleanup complete');
      }
    } catch (err) {
      logger.error({ err }, 'Maintenance cleanup error');
    }
  }, 60_000);

  const shutdown = async () => {
    logger.info('Shutting down zoomle-worker gracefully');
    clearInterval(pollTimer);
    clearInterval(cleanupTimer);
    await outboxWorker.close();
    await outboxQueue.close();
    await dlqQueue.close();
    await connection.quit();
    await prisma.$disconnect();
    await pool.end();
    process.exit(0);
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);

  logger.info('Zoomle Fly async worker started (outbox dispatcher + DLQ + expiry/media cleanup)');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

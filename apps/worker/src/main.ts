import { loadConfig } from '@zoomle/config';
import { createPrismaClient } from '@zoomle/database';
import { createLogger } from '@zoomle/logger';
import { Queue, Worker } from 'bullmq';
import { Redis } from 'ioredis';

async function main() {
  const config = loadConfig();
  const logger = createLogger('zoomle-worker', config.LOG_LEVEL);
  const { prisma, pool } = createPrismaClient(config.DATABASE_URL);
  const connection = new Redis(config.REDIS_URL, { maxRetriesPerRequest: null });
  const outboxQueue = new Queue('outbox-events', { connection });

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

      await prisma.outboxEvent.update({
        where: { id: eventId },
        data: { status: 'processed', processedAt: new Date(), attempts: { increment: 1 } },
      });
      logger.info({ outboxId: eventId, eventType: ev.eventType }, 'Processed outbox event');
    },
    { connection, concurrency: 5 },
  );

  // Poll pending transactional outbox rows & run periodic maintenance (expiry cleanup)
  const pollTimer = setInterval(async () => {
    try {
      const pending = await prisma.outboxEvent.findMany({
        where: { status: 'pending', attempts: { lt: 5 } },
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

  const cleanupTimer = setInterval(async () => {
    try {
      const now = new Date();
      const [expiredSubs, deletedStories] = await Promise.all([
        prisma.subscriptionEntitlement.updateMany({
          where: { status: 'active', expiresAt: { lte: now } },
          data: { status: 'expired' },
        }),
        prisma.story.deleteMany({
          where: { expiresAt: { lte: new Date(now.getTime() - 24 * 60 * 60_000) } },
        }),
      ]);
      if (expiredSubs.count > 0 || deletedStories.count > 0) {
        logger.info({ expiredSubs: expiredSubs.count, deletedStories: deletedStories.count }, 'Maintenance cleanup complete');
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
    await connection.quit();
    await prisma.$disconnect();
    await pool.end();
    process.exit(0);
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);

  logger.info('Zoomle Fly async worker started (outbox dispatcher + expiry maintenance)');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

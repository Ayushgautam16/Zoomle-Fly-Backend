import { loadConfig } from '@zoomle/config';
import { createPrismaClient } from '@zoomle/database';
import { createLogger } from '@zoomle/logger';
import { Worker } from 'bullmq';
import { Redis } from 'ioredis';

async function main() {
  const config = loadConfig();
  const logger = createLogger('zoomle-worker', config.LOG_LEVEL);
  const { prisma, pool } = createPrismaClient(config.DATABASE_URL);
  const connection = new Redis(config.REDIS_URL, { maxRetriesPerRequest: null });

  const outboxWorker = new Worker(
    'outbox-events',
    async (job) => {
      logger.info({ jobId: job.id, name: job.name }, 'Processing outbox event');
    },
    { connection, concurrency: 5 },
  );

  const shutdown = async () => {
    logger.info('Shutting down zoomle-worker gracefully');
    await outboxWorker.close();
    await connection.quit();
    await prisma.$disconnect();
    await pool.end();
    process.exit(0);
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);

  logger.info('Zoomle Fly async worker started');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

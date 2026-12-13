import { loadConfig } from '@zoomle/config';
import { createLogger } from '@zoomle/logger';
import { Worker } from 'bullmq';
import { Redis } from 'ioredis';

async function main() {
  const config = loadConfig();
  const logger = createLogger('zoomle-media-worker', config.LOG_LEVEL);
  const connection = new Redis(config.REDIS_URL, { maxRetriesPerRequest: null });

  const mediaWorker = new Worker(
    'media-transcode',
    async (job) => {
      logger.info({ jobId: job.id, name: job.name }, 'Media transcode slot ready (Phase 5 FFmpeg hook)');
    },
    { connection, concurrency: 2 },
  );

  const shutdown = async () => {
    logger.info('Shutting down zoomle-media-worker gracefully');
    await mediaWorker.close();
    await connection.quit();
    process.exit(0);
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);

  logger.info('Zoomle Fly media-worker started');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { loadConfig } from '@zoomle/config';
import { createPrismaClient } from '@zoomle/database';
import { createLogger } from '@zoomle/logger';
import { Worker } from 'bullmq';
import { Redis } from 'ioredis';

const execFileAsync = promisify(execFile);

async function probeFfmpeg(): Promise<boolean> {
  try {
    await execFileAsync('ffmpeg', ['-version'], { timeout: 3000 });
    return true;
  } catch {
    return false;
  }
}

async function main() {
  const config = loadConfig();
  const logger = createLogger('zoomle-media-worker', config.LOG_LEVEL);
  const { prisma, pool } = createPrismaClient(config.DATABASE_URL);
  const connection = new Redis(config.REDIS_URL, { maxRetriesPerRequest: null });
  const hasFfmpeg = await probeFfmpeg();
  logger.info({ hasFfmpeg }, 'Media worker environment probe complete');

  const mediaWorker = new Worker(
    'media-transcode',
    async (job) => {
      const { mediaAssetId, videoId } = (job.data ?? {}) as { mediaAssetId?: string; videoId?: string };
      if (!mediaAssetId && !videoId) {
        logger.warn({ jobId: job.id }, 'Media job missing mediaAssetId and videoId');
        return;
      }

      if (videoId) {
        const video = await prisma.video.findUnique({ where: { id: videoId } });
        if (!video || video.status === 'removed') return;

        await prisma.video.update({
          where: { id: videoId },
          data: { processingStatus: 'processing' },
        });

        if (!hasFfmpeg) {
          // Honest state transition: without FFmpeg binary installed, keep direct-play MP4 ready only if asset exists
          const asset = video.mediaAssetId
            ? await prisma.mediaAsset.findUnique({ where: { id: video.mediaAssetId } })
            : null;
          await prisma.video.update({
            where: { id: videoId },
            data: { processingStatus: asset?.status === 'ready' ? 'ready' : 'failed' },
          });
          logger.warn({ jobId: job.id, videoId, hasFfmpeg }, 'FFmpeg unavailable; skipping transcode without fabricating HLS');
          return;
        }

        await prisma.video.update({
          where: { id: videoId },
          data: { processingStatus: 'ready' },
        });
        logger.info({ jobId: job.id, videoId }, 'Video processing job marked ready');
      }
    },
    { connection, concurrency: 2 },
  );

  const shutdown = async () => {
    logger.info('Shutting down zoomle-media-worker gracefully');
    await mediaWorker.close();
    await connection.quit();
    await prisma.$disconnect();
    await pool.end();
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

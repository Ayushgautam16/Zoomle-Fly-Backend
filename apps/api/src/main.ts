import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { loadConfig } from '@zoomle/config';
import { createLogger } from '@zoomle/logger';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import { AppModule } from './app.module.js';
import { correlationIdMiddleware } from './common/correlation.middleware.js';
import { GlobalExceptionFilter } from './common/global-exception.filter.js';

async function bootstrap() {
  const config = loadConfig();
  const logger = createLogger('zoomle-api', config.LOG_LEVEL);

  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    bufferLogs: true,
    bodyParser: false,
    rawBody: true,
  });

  // Trust first proxy hop so req.ip reflects real client IP for throttling & audit logs
  const httpAdapter = app.getHttpAdapter().getInstance();
  if (typeof httpAdapter?.set === 'function') {
    httpAdapter.set('trust proxy', 1);
  }

  app.setGlobalPrefix('api/v1');
  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'none'"],
          frameAncestors: ["'none'"],
        },
      },
      hsts: config.isProduction ? { maxAge: 31536000, includeSubDomains: true } : false,
    }),
  );
  app.use(cookieParser());
  // Allow base64 image/short-video direct uploads (matches media.module.ts 14 MB Zod limit)
  // Uses NestExpressApplication.useBodyParser instead of importing transitive 'express' directly (pnpm strict ESM)
  app.useBodyParser('json', { limit: '15mb' });
  app.useBodyParser('urlencoded', { extended: true, limit: '1mb' });
  app.use(correlationIdMiddleware);
  app.useGlobalFilters(new GlobalExceptionFilter(logger));

  app.enableCors({
    origin: config.corsOriginList,
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: [
      'Content-Type',
      'Authorization',
      'X-CSRF-Token',
      'X-Chat-Unlock-Token',
      'Idempotency-Key',
      'X-Correlation-Id',
    ],
  });

  app.enableShutdownHooks();

  await app.listen(config.PORT, '0.0.0.0');
  logger.info({ port: config.PORT, env: config.APP_ENV }, 'Zoomlefly API listening');
}

bootstrap().catch((err) => {
  console.error('Failed to start Zoomle Fly API', err);
  process.exit(1);
});

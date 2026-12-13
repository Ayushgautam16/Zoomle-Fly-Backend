import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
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

  const app = await NestFactory.create(AppModule, {
    bufferLogs: true,
  });

  app.setGlobalPrefix('api/v1');
  app.use(helmet());
  app.use(cookieParser());
  app.use(correlationIdMiddleware);
  app.useGlobalFilters(new GlobalExceptionFilter(logger));

  app.enableCors({
    origin: config.corsOriginList,
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'X-CSRF-Token', 'Idempotency-Key', 'X-Correlation-Id'],
  });

  app.enableShutdownHooks();

  await app.listen(config.PORT);
  logger.info({ port: config.PORT, env: config.APP_ENV }, 'Zoomle Fly API listening');
}

bootstrap().catch((err) => {
  console.error('Failed to start Zoomle Fly API', err);
  process.exit(1);
});

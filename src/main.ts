import 'reflect-metadata';
import { ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import * as compression from 'compression';
import { json, urlencoded } from 'express';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { AppModule } from './app.module';
import { AppConfigService } from './config/config.service';
import { HttpExceptionFilter } from './common/filters/http-exception.filter';
import { createRequestLoggingMiddleware } from './common/middleware/request-logging.middleware';
import { requestIdMiddleware } from './common/middleware/request-id.middleware';
import { MetricsInterceptor } from './observability/metrics.interceptor';
import { MetricsService } from './observability/metrics.service';
import { buildWinstonLogger, WinstonLogger } from './observability/logger';

async function bootstrap() {
  const app = await NestFactory.create(AppModule, {
    bufferLogs: true,
  });

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      transform: true,
      forbidUnknownValues: false,
    }),
  );

  const config = app.get(AppConfigService);
  const winstonCore = buildWinstonLogger(config.server.logLevel);
  const logger = new WinstonLogger(winstonCore);
  app.useLogger(logger);

  app.use(requestIdMiddleware);
  app.use(createRequestLoggingMiddleware(winstonCore));
  app.use(compression());
  app.use(json({ limit: '10mb' }));
  app.use(urlencoded({ extended: true, limit: '10mb' }));

  app.useGlobalFilters(new HttpExceptionFilter(logger));

  const metricsService = app.get(MetricsService);
  app.useGlobalInterceptors(new MetricsInterceptor(metricsService));

  const swaggerConfig = new DocumentBuilder()
    .setTitle('MTN Drive API')
    .setDescription('MTN Drive service with MinIO-backed object storage')
    .setVersion('1.0')
    .addBearerAuth()
    .build();
  const swaggerDoc = SwaggerModule.createDocument(app, swaggerConfig);
  SwaggerModule.setup('docs', app, swaggerDoc);

  app.enableCors({
    origin: config.server.corsOrigins,
    credentials: true,
  });

  await app.listen(config.server.port, config.server.host);
  const url = await app.getUrl();
  logger.log({ message: `API listening at ${url}` });
}

bootstrap().catch((error) => {
  // eslint-disable-next-line no-console
  console.error('Failed to start Nest API', error);
  process.exit(1);
});

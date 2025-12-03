import 'dotenv/config';
import Fastify from 'fastify';
import cors from '@fastify/cors';
import sensible from '@fastify/sensible';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import { loadConfig, type AppConfig } from './config/env.js';
import authPlugin from './plugins/auth.js';
import minioPlugin from './plugins/minio.js';
import authRoutes from './routes/auth.js';
import driveRoutes from './routes/drive.js';

declare module 'fastify' {
  interface FastifyInstance {
    config: AppConfig;
  }
}

const toOrigins = (input: string | undefined): string[] | true => {
  if (!input) return true;
  const values = input
    .split(',')
    .map((value) => value.trim())
    .filter(Boolean);
  return values.length ? values : true;
};

export function buildServer() {
  const config = loadConfig();
  const server = Fastify({
    logger: {
      level: config.server.logLevel,
    },
  });

  server.decorate('config', config);

  server.register(cors, {
    origin: toOrigins(process.env.CORS_ORIGINS ?? process.env.CORS_ORIGIN ?? '*'),
    credentials: true,
  });

  server.register(sensible);
  server.register(authPlugin, { config: config.auth });
  server.register(minioPlugin, { config: config.minio });

  server.get('/health', async (request, reply) => {
    const health: any = {
      status: 'ok',
      timestamp: new Date().toISOString(),
      version: process.env.npm_package_version || '0.1.0'
    };

    try {
      // Test MinIO connectivity by listing objects (minimal test)
      await server.minioService.list('', 1);
      health.minio = {
        status: 'connected',
        endpoint: server.config.minio.endpoint,
        bucket: server.config.minio.bucket
      };
    } catch (error) {
      health.status = 'degraded';
      health.minio = {
        status: 'error',
        error: error instanceof Error ? error.message : 'Unknown error',
        endpoint: server.config.minio.endpoint,
        bucket: server.config.minio.bucket
      };
      reply.code(503);
    }

    return health;
  });

  server.register(authRoutes);
  server.register(driveRoutes);

  return server;
}

export async function start() {
  const server = buildServer();
  const { host, port } = server.config.server;

  try {
    await server.listen({ host, port });
    server.log.info({ host, port }, 'Server started');
  } catch (error) {
    server.log.error({ err: error }, 'Failed to start server');
    process.exit(1);
  }
}

const entryPath = fileURLToPath(import.meta.url);
const isDirectExecution = process.argv[1] ? resolve(process.argv[1]) === entryPath : false;
if (isDirectExecution) {
  start();
}

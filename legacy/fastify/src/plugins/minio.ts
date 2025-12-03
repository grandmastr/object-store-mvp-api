import fp from 'fastify-plugin';
import { Client } from 'minio';
import type { MinioConfig } from '../config/env.js';
import { MinioService } from '../services/minioService.js';

declare module 'fastify' {
  interface FastifyInstance {
    minioService: MinioService;
  }
}

export interface MinioPluginOptions {
  config: MinioConfig;
}

const minioPlugin = fp<MinioPluginOptions>(async (fastify, opts) => {
  const client = new Client({
    endPoint: opts.config.endpoint,
    port: opts.config.port,
    useSSL: opts.config.useSSL,
    accessKey: opts.config.accessKey,
    secretKey: opts.config.secretKey,
  });

  const service = new MinioService(client, opts.config);
  fastify.decorate('minioService', service);
});

export default minioPlugin;

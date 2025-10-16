import type { FastifyPluginAsync } from 'fastify';

interface ListQuery {
  prefix?: string;
  limit?: string | number;
  cursor?: string;
}

interface CreateFolderBody {
  parentPrefix?: string;
  name?: string;
}

interface UploadUrlBody {
  key?: string;
  contentType?: string;
  size?: number;
}

interface FinalizeBody {
  key?: string;
}

interface DownloadQuery {
  key?: string;
  disposition?: string;
}

interface MetadataQuery {
  key?: string;
}

interface DeleteBody {
  key?: string;
  isFolder?: boolean;
}

const clampLimit = (value: number): number => {
  if (Number.isNaN(value) || value <= 0) return 100;
  return Math.min(1000, value);
};

const ensureKey = (fastify: any, key?: string): string => {
  if (!key) {
    throw fastify.httpErrors.badRequest('Object key is required.');
  }
  return key;
};

export const driveRoutes: FastifyPluginAsync = async (fastify) => {
  fastify.get('/drive/list', { preHandler: fastify.verifyAuth }, async (request) => {
    const { prefix = '', limit = 100, cursor } = request.query as ListQuery;
    const parsedLimit = clampLimit(Number(limit));
    return fastify.minioService.list(prefix, parsedLimit, cursor ?? null);
  });

  fastify.post('/drive/create-folder', { preHandler: fastify.verifyAuth }, async (request, reply) => {
    const { parentPrefix = '', name } = request.body as CreateFolderBody;
    if (!name) {
      throw fastify.httpErrors.badRequest('Folder name is required.');
    }
    const folder = await fastify.minioService.createFolder(parentPrefix, name);
    reply.code(201);
    return folder;
  });

  fastify.post('/drive/upload-url', { preHandler: fastify.verifyAuth }, async (request) => {
    const { key, contentType } = request.body as UploadUrlBody;
    const objectKey = ensureKey(fastify, key);
    return fastify.minioService.createUploadUrl(objectKey, contentType);
  });

  fastify.post('/drive/finalize', { preHandler: fastify.verifyAuth }, async (request) => {
    const { key } = request.body as FinalizeBody;
    const objectKey = ensureKey(fastify, key);
    const metadata = await fastify.minioService.finalizeUpload(objectKey);
    return {
      ok: true,
      etag: metadata.etag,
      size: metadata.size,
      updatedAt: metadata.updatedAt,
    };
  });

  fastify.get('/drive/download-url', { preHandler: fastify.verifyAuth }, async (request) => {
    const { key, disposition } = request.query as DownloadQuery;
    const objectKey = ensureKey(fastify, key);
    const mode = disposition === 'attachment' ? 'attachment' : 'inline';
    return fastify.minioService.createDownloadUrl(objectKey, mode);
  });

  fastify.get('/drive/metadata', { preHandler: fastify.verifyAuth }, async (request) => {
    const { key } = request.query as MetadataQuery;
    const objectKey = ensureKey(fastify, key);
    return fastify.minioService.getMetadata(objectKey);
  });

  fastify.post('/drive/delete', { preHandler: fastify.verifyAuth }, async (request) => {
    const { key, isFolder } = request.body as DeleteBody;
    const objectKey = ensureKey(fastify, key);
    return fastify.minioService.deleteItem(objectKey, Boolean(isFolder));
  });
};

export default driveRoutes;

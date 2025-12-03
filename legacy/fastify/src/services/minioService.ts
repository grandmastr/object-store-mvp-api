import type { Client } from 'minio';
import type { MinioConfig } from '../config/env.js';

export interface FolderSummary {
  name: string;
  key: string;
  isFolder: true;
}

export interface ObjectSummary {
  name: string;
  key: string;
  size: number;
  updatedAt: string | null;
}

export interface ListResult {
  prefix: string;
  folders: FolderSummary[];
  objects: ObjectSummary[];
  cursor: string | null;
}

export interface MetadataResult {
  key: string;
  name: string;
  size: number;
  etag: string;
  updatedAt: string | null;
  contentType?: string;
  meta: Record<string, string>;
}

export interface DeleteResult {
  key: string;
  removedObjects: number;
  deleted: boolean;
}

const normalisePrefix = (value: string | undefined): string => {
  if (!value) return '';
  return value.endsWith('/') ? value : `${value}/`;
};

export class MinioService {
  constructor(private readonly client: Client, private readonly config: MinioConfig) {}

  async list(prefix: string | undefined, limit: number, cursor?: string | null): Promise<ListResult> {
    const folders = new Map<string, FolderSummary>();
    const objects: ObjectSummary[] = [];
    let nextCursor: string | null = null;

    const effectivePrefix = normalisePrefix(prefix);

    const stream = this.client.listObjectsV2(
      this.config.bucket,
      effectivePrefix,
      false,
      cursor ?? undefined,
    );

    let processed = 0;
    for await (const entry of stream) {
      const key = entry.name ?? entry.prefix ?? '';
      const isPrefix = Boolean(entry.prefix);

      if (processed >= limit) {
        nextCursor = key || null;
        break;
      }

      if (isPrefix && entry.prefix) {
        const cleanName = entry.prefix
          .slice(effectivePrefix.length)
          .replace(/\/$/, '');
        if (!folders.has(entry.prefix)) {
          folders.set(entry.prefix, {
            name: cleanName,
            key: entry.prefix,
            isFolder: true,
          });
          processed += 1;
        }
      } else if (entry.name) {
        objects.push({
          name: entry.name.split('/').pop() ?? entry.name,
          key: entry.name,
          size: entry.size ?? 0,
          updatedAt: entry.lastModified ? entry.lastModified.toISOString() : null,
        });
        processed += 1;
      }
    }

    return {
      prefix: effectivePrefix,
      folders: Array.from(folders.values()).sort((a, b) => a.name.localeCompare(b.name)),
      objects: objects.sort((a, b) => a.name.localeCompare(b.name)),
      cursor: nextCursor,
    };
  }

  async createFolder(parentPrefix: string | undefined, name: string): Promise<FolderSummary> {
    const trimmed = (name ?? '').trim();
    if (!trimmed) {
      throw new Error('Folder name must not be empty.');
    }
    if (trimmed.includes('/')) {
      throw new Error('Folder name must not contain slashes.');
    }
    const base = normalisePrefix(parentPrefix);
    const key = `${base}${trimmed.replace(/\/+$/, '')}/`;

    await this.client.putObject(
      this.config.bucket,
      key,
      Buffer.alloc(0),
      undefined,
      {
        'Content-Type': 'application/x-directory',
      },
    );

    return {
      name: trimmed,
      key,
      isFolder: true,
    };
  }

  async createUploadUrl(key: string, contentType: string | undefined) {
    const expires = this.config.uploadUrlExpirySeconds;
    const uploadUrl = await this.client.presignedPutObject(
      this.config.bucket,
      key,
      expires,
    );

    const headers: Record<string, string> = {};
    if (contentType) {
      headers['Content-Type'] = contentType;
    }

    return { uploadUrl, headers, expiresIn: expires };
  }

  async finalizeUpload(key: string): Promise<MetadataResult> {
    const stat = await this.client.statObject(this.config.bucket, key);
    return this.toMetadata(key, stat);
  }

  async createDownloadUrl(key: string, disposition: 'inline' | 'attachment' = 'inline') {
    const expires = this.config.downloadUrlExpirySeconds;
    const filename = key.split('/').pop() ?? key;
    const url = await this.client.presignedGetObject(
      this.config.bucket,
      key,
      expires,
      {
        'response-content-disposition': `${disposition}; filename="${filename}"`,
      },
    );

    const stat = await this.client.statObject(this.config.bucket, key);
    const meta = this.toMetadata(key, stat);

    return {
      url,
      expiresIn: expires,
      contentType: meta.contentType,
      contentLength: meta.size,
      etag: meta.etag,
    };
  }

  async getMetadata(key: string): Promise<MetadataResult> {
    const stat = await this.client.statObject(this.config.bucket, key);
    return this.toMetadata(key, stat);
  }

  async deleteItem(key: string, isFolder: boolean): Promise<DeleteResult> {
    if (isFolder) {
      const folderKey = normalisePrefix(key);
      const objectsToRemove: string[] = [];

      const stream = this.client.listObjectsV2(
        this.config.bucket,
        folderKey,
        true,
      );

      for await (const entry of stream) {
        if (entry.name) {
          objectsToRemove.push(entry.name);
        }
      }

      const uniqueKeys = Array.from(new Set(objectsToRemove));

      if (uniqueKeys.length) {
        await this.removeObjects(uniqueKeys);
      }

      try {
        await this.client.removeObject(this.config.bucket, folderKey);
      } catch (error) {
        if (!(error instanceof Error) || (error as { code?: string }).code !== 'NoSuchKey') {
          throw error;
        }
      }

      return {
        key: folderKey,
        removedObjects: uniqueKeys.length,
        deleted: true,
      };
    }

    await this.client.removeObject(this.config.bucket, key);
    return {
      key,
      removedObjects: 1,
      deleted: true,
    };
  }

  private async removeObjects(keys: string[]): Promise<void> {
    if (!keys.length) return;

    await new Promise<void>((resolve, reject) => {
      (this.client as unknown as {
        removeObjects: (bucket: string, objectsList: string[], cb: (error?: Error) => void) => void;
      }).removeObjects(this.config.bucket, keys, (error?: Error) => {
        if (error) {
          reject(error);
        } else {
          resolve();
        }
      });
    });
  }

  private toMetadata(key: string, stat: Awaited<ReturnType<Client['statObject']>>): MetadataResult {
    const name = key.split('/').pop() ?? key;
    const headers = Object.fromEntries(
      Object.entries(stat.metaData ?? {}).map(([k, v]) => [k.toLowerCase(), String(v)]),
    );
    const contentType = headers['content-type'] ?? headers['content_type'];

    return {
      key,
      name,
      size: stat.size,
      etag: stat.etag,
      updatedAt: stat.lastModified ? stat.lastModified.toISOString() : null,
      contentType,
      meta: headers,
    };
  }
}

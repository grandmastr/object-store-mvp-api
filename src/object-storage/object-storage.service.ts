import { Injectable, UnauthorizedException } from '@nestjs/common';
import { Inject } from '@nestjs/common';
import { Client as MinioClient } from 'minio';
import { v4 as uuidv4 } from 'uuid';
import { AppConfigService } from '../config/config.service';
import { OBJECT_STORAGE_CLIENT } from './object-storage.constants';

export interface PresignedUpload {
  uploadUrl: string;
  expiresIn: number;
  headers: Record<string, string>;
}

export interface PresignedDownload {
  url: string;
  expiresIn: number;
  contentType?: string;
  contentLength?: number;
  etag?: string;
}

export interface ObjectMetadata {
  key: string;
  contentType?: string;
  contentLength?: number;
  etag?: string;
  lastModified?: string;
}

const normalisePrefix = (value: string | undefined): string => {
  if (!value) return '';
  return value.endsWith('/') ? value : `${value}/`;
};

@Injectable()
export class ObjectStorageService {
  constructor(
    @Inject(OBJECT_STORAGE_CLIENT) private readonly client: MinioClient,
    private readonly config: AppConfigService,
  ) {}

  private get bucket(): string {
    return this.config.objectStorage.bucket;
  }

  async ping(): Promise<boolean> {
    const exists = await this.client.bucketExists(this.bucket);
    if (!exists) {
      throw new UnauthorizedException('Bucket not accessible');
    }
    return true;
  }

  async list(params: { prefix?: string; limit?: number; cursor?: string | null }) {
    const effectivePrefix = normalisePrefix(params.prefix);
    const folders = new Map<
      string,
      {
        name: string;
        key: string;
        isFolder: true;
      }
    >();
    const objects: any[] = [];
    let nextCursor: string | null = null;
    const stream = this.client.listObjectsV2(this.bucket, effectivePrefix, false, params.cursor ?? undefined);

    let processed = 0;
    const limit = params.limit ?? 100;

    for await (const entry of stream as any) {
      const key = entry.name ?? entry.prefix ?? '';
      const isPrefix = Boolean(entry.prefix);

      if (processed >= limit) {
        nextCursor = key || null;
        break;
      }

      if (isPrefix && entry.prefix) {
        const cleanName = entry.prefix.slice(effectivePrefix.length).replace(/\/$/, '');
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

    const lastKey = objects.length ? objects[objects.length - 1].key : Array.from(folders.keys()).pop() ?? null;
    return {
      prefix: effectivePrefix,
      folders: Array.from(folders.values()).sort((a, b) => a.name.localeCompare(b.name)),
      objects: objects.sort((a, b) => a.name.localeCompare(b.name)),
      cursor: nextCursor ?? lastKey ?? null,
    };
  }

  async createFolder(parentPrefix: string | undefined, name: string) {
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
      this.bucket,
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
      isFolder: true as const,
    };
  }

  async getUploadUrl(params: { key: string; contentType?: string; expiresInSeconds?: number }): Promise<PresignedUpload> {
    const expiresIn = params.expiresInSeconds ?? this.config.objectStorage.uploadUrlExpirySeconds;
    const uploadUrl = await this.client.presignedPutObject(this.bucket, params.key, expiresIn);

    const headers: Record<string, string> = {};
    if (params.contentType) {
      headers['Content-Type'] = params.contentType;
    }

    return { uploadUrl, expiresIn, headers };
  }

  async getDownloadUrl(params: {
    key: string;
    disposition?: 'inline' | 'attachment';
    expiresInSeconds?: number;
    filenameOverride?: string;
  }): Promise<PresignedDownload> {
    const expiresIn = params.expiresInSeconds ?? this.config.objectStorage.downloadUrlExpirySeconds;
    const filename = params.filenameOverride ?? params.key.split('/').pop() ?? params.key;
    const contentDisposition = `${params.disposition ?? 'inline'}; filename="${filename}"`;

    const url = await this.client.presignedGetObject(
      this.bucket,
      params.key,
      expiresIn,
      {
        'response-content-disposition': contentDisposition,
      },
    );
    const meta = await this.headObject(params.key);

    return {
      url,
      expiresIn,
      contentType: meta.contentType,
      contentLength: meta.contentLength,
      etag: meta.etag,
    };
  }

  async headObject(key: string): Promise<ObjectMetadata> {
    const stat = await this.client.statObject(this.bucket, key);
    const contentType = stat.metaData?.['content-type'] ?? stat.metaData?.['content_type'];

    return {
      key,
      contentType,
      contentLength: stat.size,
      etag: stat.etag,
      lastModified: stat.lastModified?.toISOString(),
    };
  }

  async deleteItem(key: string, isFolder: boolean): Promise<{ deleted: boolean; removedObjects: number }> {
    if (!isFolder) {
      await this.client.removeObject(this.bucket, key);
      return { deleted: true, removedObjects: 1 };
    }

    const folderKey = normalisePrefix(key);
    const objectsToDelete: string[] = [];

    const stream = this.client.listObjectsV2(this.bucket, folderKey, true);
    for await (const entry of stream as any) {
      if (entry.name) {
        objectsToDelete.push(entry.name);
      }
    }

    const uniqueKeys = Array.from(new Set(objectsToDelete));
    if (uniqueKeys.length) {
      await this.removeObjects(uniqueKeys);
    }

    try {
      await this.client.removeObject(this.bucket, folderKey);
    } catch (error) {
      // ignore missing folder marker
    }

    return { deleted: true, removedObjects: uniqueKeys.length };
  }

  buildObjectKey(orgId: string, userId: string): string {
    const now = new Date();
    const yyyy = now.getUTCFullYear();
    const mm = `${now.getUTCMonth() + 1}`.padStart(2, '0');
    const dd = `${now.getUTCDate()}`.padStart(2, '0');
    const random = uuidv4();
    return `org/${orgId}/user/${userId}/${yyyy}/${mm}/${dd}/${random}`;
  }

  private async removeObjects(keys: string[]): Promise<void> {
    if (!keys.length) return;
    await this.client.removeObjects(this.bucket, keys);
  }

  buildObjectUrl(key: string): string {
    const endpoint = this.config.objectStorage.endpoint;
    const url = new URL(endpoint);
    return `${url.protocol}//${url.host}/${this.bucket}/${key}`;
  }

  async putObjectStream(key: string, stream: NodeJS.ReadableStream, contentType?: string): Promise<void> {
    await this.client.putObject(
      this.bucket,
      key,
      stream as any,
      undefined,
      contentType ? { 'Content-Type': contentType } : undefined,
    );
  }

  async getObjectStream(key: string): Promise<NodeJS.ReadableStream> {
    return (await this.client.getObject(this.bucket, key)) as any;
  }
}

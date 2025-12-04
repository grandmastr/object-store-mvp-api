import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { ItemType, SharePermission, StorageEventType } from '@prisma/client';
import { AuthUser } from '../common/types/user-context';
import { ObjectStorageService } from '../object-storage/object-storage.service';
import {
  CreateFolderDto,
  CreateUploadSessionDto,
  DownloadDisposition,
  DownloadUrlQueryDto,
  FinalizeUploadDto,
  ListItemsQueryDto,
  ListView,
  UpdateItemDto,
} from './dto/drive.dto';
import { PrismaService } from '../database/prisma.service';
import { RateLimitService } from '../redis/rate-limit.service';
import { AuditService } from '../audit/audit.service';
import { StorageService } from '../storage/storage.service';
import { SharingService } from '../sharing/sharing.service';
import { RedisService } from '../redis/redis.service';
import { ListSharedQueryDto } from './dto/shared.dto';
import { EncryptedUploadDto } from './dto/encrypted-upload.dto';
import { EncryptionService } from '../encryption/encryption.service';
import { PassThrough, Readable } from 'stream';
import { Response } from 'express';
import { Express } from 'express';

const DEFAULT_PAGE_SIZE = 50;
const TRASH_RETENTION_DAYS = 30;
const TRASH_RETENTION_MS = TRASH_RETENTION_DAYS * 24 * 60 * 60 * 1000;
const LIST_CACHE_TTL_SECONDS = 30;
const FOLDER_CACHE_TTL_SECONDS = 60;

@Injectable()
export class DriveService {
  constructor(
    private readonly objectStorage: ObjectStorageService,
    private readonly prisma: PrismaService,
    private readonly rateLimit: RateLimitService,
    private readonly audit: AuditService,
    private readonly storageService: StorageService,
    private readonly sharingService: SharingService,
    private readonly redisService: RedisService,
    private readonly encryptionService: EncryptionService,
  ) {}

  async listItems(query: ListItemsQueryDto, user: AuthUser) {
    const limit = Math.min(query.limit ?? DEFAULT_PAGE_SIZE, 1000);
    const whereBase = {
      orgId: user.orgId,
      isDeleted: false,
      ...(user.role !== 'ADMIN' ? { ownerUserId: user.userId } : {}),
    } as const;

    let orderBy: any = { updatedAt: 'desc' };
    const where: any = { ...whereBase };

    if (query.view === ListView.RECENTS) {
      orderBy = [{ updatedAt: 'desc' }, { id: 'desc' }];
    } else if (query.view === ListView.STARRED) {
      where.isStarred = true;
      orderBy = [{ updatedAt: 'desc' }, { id: 'desc' }];
    } else {
      where.parentId = query.parentId ?? null;
      orderBy = [{ type: 'asc' }, { name: 'asc' }, { id: 'asc' }];
    }

    const cacheKey = this.buildListCacheKey(query, user, limit);
    const client = this.redisService.getClient();
    if (client && cacheKey) {
      const cached = await client.get(cacheKey);
      if (cached) {
        try {
          return JSON.parse(cached);
        } catch {
          // ignore parse errors
        }
      }
    }

    const items = await this.prisma.item.findMany({
      where,
      orderBy,
      take: limit,
      skip: query.cursor ? 1 : 0,
      ...(query.cursor
        ? {
            cursor: { id: query.cursor },
          }
        : {}),
    });

    const hasMore = items.length === limit;
    const nextCursor = hasMore ? items[items.length - 1]?.id ?? null : null;

    const response = {
      items: items.map((item) => ({
        id: item.id,
        name: item.name,
        type: item.type,
        sizeBytes: Number(item.sizeBytes),
        mimeType: item.mimeType,
        storageKey: item.storageKey,
        parentId: item.parentId,
        updatedAt: item.updatedAt,
        isStarred: item.isStarred,
        deletedAt: item.deletedAt,
      })),
      nextCursor,
    };

    if (client && cacheKey) {
      await client.set(cacheKey, JSON.stringify(response), 'EX', LIST_CACHE_TTL_SECONDS);
    }

    return response;
  }

  async listSharedWithMe(query: ListSharedQueryDto, user: AuthUser) {
    const limit = Math.min(query.limit ?? DEFAULT_PAGE_SIZE, 1000);
    return this.sharingService.listSharedWithUser(user, limit, query.cursor);
  }

  async getStats(user: AuthUser) {
    const baseWhere: any = {
      orgId: user.orgId,
      isDeleted: false,
    };
    if (user.role !== 'ADMIN') {
      baseWhere.ownerUserId = user.userId;
    }

    const [files, folders, shared] = await Promise.all([
      this.prisma.item.count({ where: { ...baseWhere, type: ItemType.FILE } }),
      this.prisma.item.count({ where: { ...baseWhere, type: ItemType.FOLDER } }),
      this.prisma.shareLink.count({
        where: {
          orgId: user.orgId,
          createdByUserId: user.userId,
          isRevoked: false,
          OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }],
        },
      }),
    ]);

    return { files, folders, shared };
  }

  async createFolder(body: CreateFolderDto, user: AuthUser) {
    if (body.parentId) {
      await this.ensureItemWritable(body.parentId, user);
    }

    const folder = await this.prisma.item.create({
      data: {
        orgId: user.orgId,
        ownerUserId: user.userId,
        parentId: body.parentId ?? null,
        type: ItemType.FOLDER,
        name: body.name,
      },
    });

    await this.audit.log({
      orgId: user.orgId,
      userId: user.userId,
      action: 'folder.create',
      targetItemId: folder.id,
    });
    await this.bustDriveListCache(user);

    return {
      id: folder.id,
      name: folder.name,
      parentId: folder.parentId,
      type: folder.type,
      createdAt: folder.createdAt,
    };
  }

  async createUploadSession(body: CreateUploadSessionDto, user: AuthUser) {
    await this.rateLimit.assertWithinLimit('upload-session', `${user.orgId}:${user.userId}`, 50, 60);
    if (body.parentId) {
      await this.ensureItemWritable(body.parentId, user);
    }

    if (body.sizeBytes && body.sizeBytes > 0) {
      await this.storageService.assertWithinQuota(user, body.sizeBytes);
    }

    const contentHash = body.contentHash ? body.contentHash.toLowerCase() : null;
    if (contentHash) {
      const duplicate = await this.prisma.item.findFirst({
        where: {
          orgId: user.orgId,
          parentId: body.parentId ?? null,
          type: ItemType.FILE,
          isDeleted: false,
          contentHash,
        },
      });
      if (duplicate) {
        throw new ConflictException('A file with the same content already exists in this folder');
      }
    }

    const storageKey = this.objectStorage.buildObjectKey(user.orgId, user.userId);
    const item = await this.prisma.item.create({
      data: {
        orgId: user.orgId,
        ownerUserId: user.userId,
        parentId: body.parentId ?? null,
        type: ItemType.FILE,
        name: body.fileName,
        mimeType: body.mimeType,
        storageKey,
        contentHash: contentHash ?? undefined,
      },
    });

    const upload = await this.objectStorage.getUploadUrl({
      key: storageKey,
      contentType: body.mimeType,
    });

    await this.audit.log({
      orgId: user.orgId,
      userId: user.userId,
      action: 'file.upload-session',
      targetItemId: item.id,
      metadata: { storageKey },
    });
    await this.bustDriveListCache(user);

    return {
      fileId: item.id,
      storageKey,
      uploadUrl: upload.uploadUrl,
      headers: upload.headers,
      expiresIn: upload.expiresIn,
    };
  }

  async uploadEncrypted(body: EncryptedUploadDto, file: any, user: AuthUser) {
    if (!file || !file.buffer) {
      throw new BadRequestException('File is required');
    }
    if (body.parentId) {
      await this.ensureItemWritable(body.parentId, user);
    }
    if (file.size && file.size > 0) {
      await this.storageService.assertWithinQuota(user, file.size);
    }

    const contentHash = body.contentHash ? body.contentHash.toLowerCase() : null;
    if (contentHash) {
      const duplicate = await this.prisma.item.findFirst({
        where: {
          orgId: user.orgId,
          parentId: body.parentId ?? null,
          type: ItemType.FILE,
          isDeleted: false,
          contentHash,
        },
      });
      if (duplicate) {
        throw new ConflictException('A file with the same content already exists in this folder');
      }
    }

    // encryption setup
    const dek = this.encryptionService.generateDek();
    const wrapped = this.encryptionService.wrapDek(dek);
    const encCtx = this.encryptionService.createFileEncryption(dek);

    const storageKey = this.objectStorage.buildObjectKey(user.orgId, user.userId);
    const uploadStream = new PassThrough();

    // kick off upload to MinIO
    const putPromise = this.objectStorage.putObjectStream(storageKey, uploadStream, file.mimetype);

    // pipe file buffer through cipher to upload
    Readable.from(file.buffer).pipe(encCtx.cipher).pipe(uploadStream);

    await putPromise;
    const fileTag = encCtx.cipher.getAuthTag();

    const item = await this.prisma.item.create({
      data: {
        orgId: user.orgId,
        ownerUserId: user.userId,
        parentId: body.parentId ?? null,
        type: ItemType.FILE,
        name: body.fileName,
        mimeType: body.mimeType ?? file.mimetype,
        storageKey,
        sizeBytes: BigInt(file.size),
        contentHash: contentHash ?? undefined,
        encryptionMode: 'app_envelope',
        encryptedDek: wrapped.encryptedDek,
        dekIv: wrapped.dekIv,
        dekTag: wrapped.dekTag,
        fileIv: encCtx.fileIv,
        fileTag,
        encryptionAlgorithm: wrapped.algorithm,
        encryptionVersion: wrapped.version,
        kekVersion: wrapped.kekVersion,
      },
    });

    await this.prisma.organization.update({
      where: { id: user.orgId },
      data: { usedBytes: { increment: BigInt(file.size) } },
    });

    await this.prisma.storageEvent.create({
      data: {
        orgId: user.orgId,
        userId: user.userId,
        itemId: item.id,
        eventType: StorageEventType.FILE_CREATED,
        sizeDelta: BigInt(file.size),
      },
    });

    await this.audit.log({
      orgId: user.orgId,
      userId: user.userId,
      action: 'file.upload-encrypted',
      targetItemId: item.id,
      metadata: { storageKey },
    });
    await this.bustDriveListCache(user);

    return {
      id: item.id,
      name: item.name,
      parentId: item.parentId,
      sizeBytes: Number(item.sizeBytes),
      mimeType: item.mimeType,
      encryptionMode: item.encryptionMode,
    };
  }

  async downloadEncrypted(id: string, user: AuthUser, res: Response) {
    const item = await this.prisma.item.findUnique({ where: { id } });
    if (!item || item.orgId !== user.orgId || item.isDeleted) {
      throw new NotFoundException('Item not found');
    }
    if (!(await this.isItemAccessibleByUser(item.id, user))) {
      throw new UnauthorizedException('No access to this item');
    }
    if (!item.storageKey) {
      throw new UnauthorizedException('No storage key for item');
    }

    const isEncrypted =
      item.encryptionMode === 'app_envelope' &&
      item.encryptedDek &&
      item.dekIv &&
      item.dekTag &&
      item.fileIv &&
      item.fileTag;

    if (!isEncrypted) {
      // fallback: redirect to presigned URL
      const presign = await this.objectStorage.getDownloadUrl({
        key: item.storageKey,
        disposition: 'attachment',
        filenameOverride: item.name,
      });
      res.redirect(presign.url);
      return;
    }

    const wrapped = {
      encryptedDek: item.encryptedDek as Buffer,
      dekIv: item.dekIv as Buffer,
      dekTag: item.dekTag as Buffer,
      kekVersion: item.kekVersion ?? 1,
      algorithm: item.encryptionAlgorithm ?? 'AES-256-GCM',
      version: item.encryptionVersion ?? 1,
    };
    const dek = this.encryptionService.unwrapDek(wrapped);
    const decipher = this.encryptionService.createFileDecryption(dek, item.fileIv as Buffer, item.fileTag as Buffer);

    const stream = await this.objectStorage.getObjectStream(item.storageKey);
    res.setHeader('Content-Type', item.mimeType ?? 'application/octet-stream');
    res.setHeader('Content-Disposition', `attachment; filename="${item.name}"`);

    stream.on('error', (err) => {
      res.destroy(err);
    });

    stream.pipe(decipher).pipe(res);
  }

  async finalizeUpload(body: FinalizeUploadDto, user: AuthUser) {
    const item = await this.prisma.item.findUnique({
      where: { id: body.fileId },
      include: { org: true },
    });
    if (!item || item.orgId !== user.orgId) {
      throw new NotFoundException('File not found');
    }
    if (!item.storageKey) {
      throw new UnauthorizedException('File missing storage key');
    }

    const meta = await this.objectStorage.headObject(item.storageKey);
    const size = meta.contentLength ?? 0;

    await this.runWithQuotaLock(item.orgId, async () => {
      await this.storageService.assertWithinQuota(user, size);

      await this.prisma.$transaction(async (tx) => {
        await tx.item.update({
          where: { id: item.id },
          data: {
            sizeBytes: BigInt(size),
            mimeType: meta.contentType ?? item.mimeType,
          },
        });

        await tx.organization.update({
          where: { id: item.orgId },
          data: {
            usedBytes: { increment: BigInt(size) },
          },
        });

        await tx.storageEvent.create({
          data: {
            orgId: item.orgId,
            userId: user.userId,
            itemId: item.id,
            eventType: StorageEventType.FILE_CREATED,
            sizeDelta: BigInt(size),
          },
        });
      });
    });

    await this.audit.log({
      orgId: item.orgId,
      userId: user.userId,
      action: 'file.upload-complete',
      targetItemId: item.id,
      metadata: { size },
    });
    await this.bustDriveListCache(user);
    await this.bustMetadataCache(user);

    return {
      ok: true,
      etag: meta.etag,
      size,
      updatedAt: meta.lastModified,
    };
  }

  async createDownloadUrl(id: string, disposition: DownloadUrlQueryDto['disposition'], user: AuthUser) {
    const item = await this.prisma.item.findUnique({ where: { id } });
    if (!item || item.orgId !== user.orgId || item.isDeleted) {
      throw new NotFoundException('Item not found');
    }
    if (!item.storageKey) {
      throw new UnauthorizedException('Item has no storage key');
    }

    const allowed = await this.isItemAccessibleByUser(item.id, user);
    if (!allowed) {
      throw new UnauthorizedException('No access to this item');
    }

    const shareDisposition = await this.sharingService.getDispositionForUser(item.id, user);
    const dispositionFinal = disposition ?? shareDisposition ?? 'inline';

    return this.objectStorage.getDownloadUrl({
      key: item.storageKey,
      disposition: dispositionFinal,
      filenameOverride: item.name,
    });
  }

  async createPreviewUrl(id: string, user: AuthUser) {
    return this.createDownloadUrl(id, DownloadDisposition.INLINE, user);
  }

  async getMetadata(id: string, user: AuthUser) {
    const item = await this.prisma.item.findUnique({ where: { id } });
    if (!item || item.orgId !== user.orgId || item.isDeleted) {
      throw new NotFoundException('Item not found');
    }
    if (!item.storageKey) {
      throw new UnauthorizedException('Item has no storage key');
    }
    const allowed = await this.isItemAccessibleByUser(item.id, user);
    if (!allowed) {
      throw new UnauthorizedException('No access to this item');
    }
    const cacheKey = this.buildMetadataCacheKey(item.storageKey, user);
    const client = this.redisService.getClient();
    if (client && cacheKey) {
      const cached = await client.get(cacheKey);
      if (cached) {
        try {
          return JSON.parse(cached);
        } catch {
          // ignore parse errors
        }
      }
    }

    const meta = await this.objectStorage.headObject(item.storageKey);

    if (client && cacheKey) {
      await client.set(cacheKey, JSON.stringify(meta), 'EX', FOLDER_CACHE_TTL_SECONDS);
    }

    return meta;
  }

  async deleteItem(id: string, isFolder: boolean, user: AuthUser) {
    const item = await this.prisma.item.findUnique({ where: { id } });
    if (!item || item.orgId !== user.orgId || item.isDeleted) {
      throw new NotFoundException('Item not found');
    }
    if (!(await this.canMutateItem(item, user))) {
      throw new UnauthorizedException('No access to this item');
    }

    if (isFolder) {
    await this.prisma.$transaction(async (tx) => {
      await tx.item.update({
        where: { id },
        data: { isDeleted: true, deletedAt: new Date() },
      });
    });
    return { deleted: true, removedObjects: 0 };
  }

    await this.prisma.$transaction(async (tx) => {
      const size = Number(item.sizeBytes ?? 0n);
      await tx.item.update({
        where: { id },
        data: { isDeleted: true, deletedAt: new Date() },
      });
      await tx.organization.update({
        where: { id: item.orgId },
        data: {
          usedBytes: { decrement: BigInt(size) },
        },
      });
      await tx.storageEvent.create({
        data: {
          orgId: item.orgId,
          userId: user.userId,
          itemId: item.id,
          eventType: StorageEventType.FILE_DELETED,
          sizeDelta: BigInt(-size),
        },
      });
    });

    await this.audit.log({
      orgId: item.orgId,
      userId: user.userId,
      action: 'item.delete',
      targetItemId: item.id,
      metadata: { isFolder, storageKey: item.storageKey },
    });
    await this.bustDriveListCache(user);
    await this.bustMetadataCache(user);

    return { deleted: true, removedObjects: 1 };
  }

  async updateItem(id: string, dto: UpdateItemDto, user: AuthUser) {
    const item = await this.prisma.item.findUnique({ where: { id } });
    if (!item || item.orgId !== user.orgId || item.isDeleted) {
      throw new NotFoundException('Item not found');
    }
    if (!(await this.canMutateItem(item, user))) {
      throw new UnauthorizedException('No access to this item');
    }

    if (dto.parentId) {
      await this.ensureItemWritable(dto.parentId, user);
      if (dto.parentId === id) {
        throw new UnauthorizedException('Cannot move item into itself');
      }
    }

    if (dto.name) {
      const conflict = await this.prisma.item.findFirst({
        where: {
          orgId: user.orgId,
          parentId: dto.parentId ?? item.parentId ?? null,
          name: dto.name,
          isDeleted: false,
          id: { not: id },
        },
      });
      if (conflict) {
        throw new UnauthorizedException('Name already exists in target folder');
      }
    }

    const data: any = {};
    if (dto.name !== undefined) data.name = dto.name;
    if (dto.parentId !== undefined) data.parentId = dto.parentId;
    if (dto.isStarred !== undefined) data.isStarred = dto.isStarred;

    const updated = await this.prisma.item.update({
      where: { id },
      data,
    });

    await this.audit.log({
      orgId: user.orgId,
      userId: user.userId,
      action: 'item.update',
      targetItemId: id,
      metadata: data,
    });
    await this.bustDriveListCache(user);
    await this.bustMetadataCache(user);

    return {
      id: updated.id,
      name: updated.name,
      parentId: updated.parentId,
      isStarred: updated.isStarred,
      updatedAt: updated.updatedAt,
    };
  }

  async listTrash(user: AuthUser, limit = DEFAULT_PAGE_SIZE, cursor?: string) {
    const items = await this.prisma.item.findMany({
      where: {
        orgId: user.orgId,
        isDeleted: true,
        ...(user.role !== 'ADMIN' ? { ownerUserId: user.userId } : {}),
      },
      orderBy: [{ deletedAt: 'desc' }, { id: 'desc' }],
      take: limit,
      skip: cursor ? 1 : 0,
      ...(cursor ? { cursor: { id: cursor } } : {}),
    });
    const hasMore = items.length === limit;
    const nextCursor = hasMore ? items[items.length - 1]?.id ?? null : null;
    return {
      items: items.map((i) => ({
        id: i.id,
        name: i.name,
        type: i.type,
        deletedAt: i.deletedAt,
        parentId: i.parentId,
      })),
      nextCursor,
    };
  }

  async restoreItem(id: string, user: AuthUser) {
    const item = await this.prisma.item.findUnique({ where: { id } });
    if (!item || item.orgId !== user.orgId || !item.isDeleted) {
      throw new NotFoundException('Item not found or not deleted');
    }
    if (!(await this.canMutateItem(item, user))) {
      throw new UnauthorizedException('No access to this item');
    }
    const restored = await this.prisma.item.update({
      where: { id },
      data: { isDeleted: false, deletedAt: null },
    });
    await this.audit.log({
      orgId: item.orgId,
      userId: user.userId,
      action: 'item.restore',
      targetItemId: item.id,
    });
    await this.bustDriveListCache(user);
    await this.bustMetadataCache(user);
    return {
      id: restored.id,
      name: restored.name,
      parentId: restored.parentId,
      type: restored.type,
      updatedAt: restored.updatedAt,
    };
  }

  async purgeOldTrash(user: AuthUser) {
    const cutoff = new Date(Date.now() - TRASH_RETENTION_MS);
    const items = await this.prisma.item.findMany({
      where: {
        orgId: user.orgId,
        isDeleted: true,
        deletedAt: { lt: cutoff },
        ...(user.role !== 'ADMIN' ? { ownerUserId: user.userId } : {}),
      },
    });

    for (const item of items) {
      if (item.storageKey) {
        await this.objectStorage.deleteItem(item.storageKey, item.type === ItemType.FOLDER);
      }
      await this.prisma.item.delete({ where: { id: item.id } });
      await this.audit.log({
        orgId: item.orgId,
        userId: user.userId,
        action: 'item.purge',
        targetItemId: item.id,
      });
    }
    await this.bustDriveListCache(user);
    await this.bustMetadataCache(user);
    return { purged: items.length };
  }

  async purgeItem(id: string, user: AuthUser) {
    const item = await this.prisma.item.findUnique({ where: { id } });
    if (!item || item.orgId !== user.orgId || !item.isDeleted) {
      throw new NotFoundException('Item not found or not trashed');
    }
    if (user.role !== 'ADMIN' && item.ownerUserId !== user.userId) {
      throw new UnauthorizedException('No access to purge this item');
    }

    if (item.storageKey) {
      try {
        await this.objectStorage.deleteItem(item.storageKey, item.type === ItemType.FOLDER);
      } catch {
        // ignore storage errors on purge
      }
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.storageEvent.deleteMany({ where: { itemId: item.id } });
      await tx.auditLog.deleteMany({ where: { targetItemId: item.id } });
      await tx.item.delete({ where: { id: item.id } });
    });
    await this.audit.log({
      orgId: item.orgId,
      userId: user.userId,
      action: 'item.purge',
      targetItemId: item.id,
    });
    await this.bustDriveListCache(user);
    await this.bustMetadataCache(user);
    return { purged: 1 };
  }

  private async ensureItemWritable(itemId: string, user: AuthUser) {
    const item = await this.prisma.item.findUnique({ where: { id: itemId } });
    if (!item || item.orgId !== user.orgId || item.isDeleted) {
      throw new NotFoundException('Parent not found');
    }
    if (!(await this.canMutateItem(item, user))) {
      throw new UnauthorizedException('No access to this item');
    }
    return item;
  }

  private async isItemAccessibleByUser(itemId: string, user: AuthUser): Promise<boolean> {
    const item = await this.prisma.item.findUnique({ where: { id: itemId } });
    if (!item || item.orgId !== user.orgId || item.isDeleted) return false;
    if (item.ownerUserId === user.userId || user.role === 'ADMIN') return true;

    const sharePermission = await this.sharingService.getPermissionForUser(itemId, user);
    return Boolean(sharePermission);
  }

  private async canMutateItem(
    item: { ownerUserId: string; id?: string; orgId?: string },
    user: AuthUser,
  ): Promise<boolean> {
    if (user.role === 'ADMIN' || item.ownerUserId === user.userId) return true;
    if (!item.id || !item.orgId) return false;
    const permission = await this.sharingService.getPermissionForUser(item.id, user);
    return permission === SharePermission.EDIT;
  }

  private async runWithQuotaLock(orgId: string, fn: () => Promise<void>) {
    const client = this.redisService.getClient();
    if (!client) {
      await fn();
      return;
    }
    const lockKey = `quota-lock:${orgId}`;
    const lock = await client.set(lockKey, '1', 'PX', 5000, 'NX');
    if (!lock) {
      throw new UnauthorizedException('Concurrent quota update, please retry');
    }
    try {
      await fn();
    } finally {
      await client.del(lockKey);
    }
  }

  private buildListCacheKey(query: ListItemsQueryDto, user: AuthUser, limit: number) {
    const view = query.view ?? ListView.ALL;
    const parent = query.parentId ?? 'root';
    const cursor = query.cursor ?? '';
    return `drive:list:${user.orgId}:${user.userId}:${view}:${parent}:${cursor}:${limit}`;
  }

  private buildMetadataCacheKey(storageKey: string, user: AuthUser) {
    return `drive:meta:${user.orgId}:${user.userId}:${storageKey}`;
  }

  private async bustDriveListCache(user: AuthUser) {
    const client = this.redisService.getClient();
    if (!client) return;
    const pattern = `drive:list:${user.orgId}:${user.userId}:*`;
    const stream = client.scanStream({ match: pattern, count: 100 });
    for await (const keys of stream as AsyncIterable<string[]>) {
      if (keys.length) {
        await client.del(...keys);
      }
    }
  }

  private async bustMetadataCache(user: AuthUser) {
    const client = this.redisService.getClient();
    if (!client) return;
    const pattern = `drive:meta:${user.orgId}:${user.userId}:*`;
    const stream = client.scanStream({ match: pattern, count: 100 });
    for await (const keys of stream as AsyncIterable<string[]>) {
      if (keys.length) {
        await client.del(...keys);
      }
    }
  }
}

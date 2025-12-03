import { Injectable, NotFoundException, UnauthorizedException } from '@nestjs/common';
import { SharePermission } from '@prisma/client';
import { randomBytes } from 'crypto';
import { AuthUser } from '../common/types/user-context';
import { AppConfigService } from '../config/config.service';
import { PrismaService } from '../database/prisma.service';
import { ObjectStorageService } from '../object-storage/object-storage.service';
import { AuditService } from '../audit/audit.service';
import { CreateShareDto, UpdateShareDto } from './dto/sharing.dto';
import { RateLimitService } from '../redis/rate-limit.service';

@Injectable()
export class SharingService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly objectStorage: ObjectStorageService,
    private readonly config: AppConfigService,
    private readonly audit: AuditService,
    private readonly rateLimit: RateLimitService,
  ) {}

  private buildPublicUrl(token: string) {
    if (this.config.publicBaseUrl) {
      return `${this.config.publicBaseUrl.replace(/\/+$/, '')}/public/share/${token}`;
    }
    return `/public/share/${token}`;
  }

  async listByCreator(user: AuthUser) {
    const shares = await this.prisma.shareLink.findMany({
      where: { orgId: user.orgId, createdByUserId: user.userId, isRevoked: false },
      orderBy: { createdAt: 'desc' },
    });

    return shares.map((share) => ({
      id: share.id,
      itemId: share.itemId,
      permission: share.permission,
      expiresAt: share.expiresAt,
      isRevoked: share.isRevoked,
      url: this.buildPublicUrl(share.token),
    }));
  }

  async createShare(dto: CreateShareDto, user: AuthUser) {
    await this.rateLimit.assertWithinLimit('share-create', `${user.orgId}:${user.userId}`, 30, 60);
    const item = await this.prisma.item.findUnique({ where: { id: dto.itemId } });
    if (!item || item.orgId !== user.orgId || item.isDeleted) {
      throw new NotFoundException('Item not found');
    }
    if (!(user.role === 'ADMIN' || item.ownerUserId === user.userId)) {
      throw new UnauthorizedException('Cannot share this item');
    }

    const token = randomBytes(24).toString('base64url');
    const expiresAt = dto.expiresAt ? new Date(dto.expiresAt) : null;

    const share = await this.prisma.shareLink.create({
      data: {
        orgId: user.orgId,
        itemId: item.id,
        createdByUserId: user.userId,
        token,
        permission: dto.permission,
        expiresAt,
      },
    });

    await this.audit.log({
      orgId: user.orgId,
      userId: user.userId,
      action: 'share.create',
      targetItemId: item.id,
      metadata: { permission: dto.permission, expiresAt: expiresAt?.toISOString() ?? null },
    });

    return {
      id: share.id,
      url: this.buildPublicUrl(token),
      permission: share.permission,
      expiresAt: share.expiresAt,
    };
  }

  async updateShare(id: string, dto: UpdateShareDto, user: AuthUser) {
    const share = await this.prisma.shareLink.findUnique({ where: { id } });
    if (!share || share.orgId !== user.orgId) {
      throw new NotFoundException('Share not found');
    }
    if (share.createdByUserId !== user.userId && user.role !== 'ADMIN') {
      throw new UnauthorizedException('Cannot modify this share');
    }

    const data: Record<string, any> = {};
    if (dto.permission) data.permission = dto.permission;
    if (dto.expiresAt !== undefined) data.expiresAt = dto.expiresAt ? new Date(dto.expiresAt) : null;
    if (dto.revoke === true) data.isRevoked = true;

    const updated = await this.prisma.shareLink.update({
      where: { id },
      data,
    });

    await this.audit.log({
      orgId: share.orgId,
      userId: user.userId,
      action: 'share.update',
      targetItemId: share.itemId,
      metadata: { changes: data },
    });

    return {
      id: updated.id,
      itemId: updated.itemId,
      permission: updated.permission,
      expiresAt: updated.expiresAt,
      isRevoked: updated.isRevoked,
      url: this.buildPublicUrl(updated.token),
    };
  }

  async revokeShare(id: string, user: AuthUser) {
    return this.updateShare(id, { revoke: true }, user);
  }

  async resolvePublicShare(token: string) {
    await this.rateLimit.assertWithinLimit('share-public', token, 120, 60);
    const share = await this.prisma.shareLink.findUnique({
      where: { token },
      include: { item: true },
    });

    if (!share || share.isRevoked) {
      throw new NotFoundException('Share not found');
    }

    if (share.expiresAt && share.expiresAt < new Date()) {
      throw new NotFoundException('Share expired');
    }

    const item = share.item;
    if (!item || item.isDeleted) {
      throw new NotFoundException('Item not available');
    }
    if (!item.storageKey) {
      throw new UnauthorizedException('Item not downloadable');
    }

    const disposition = share.permission === SharePermission.VIEW_NO_DOWNLOAD ? 'inline' : 'attachment';
    const download = await this.objectStorage.getDownloadUrl({
      key: item.storageKey,
      disposition,
      filenameOverride: item.name,
    });

    await this.audit.log({
      orgId: share.orgId,
      userId: null,
      action: 'share.resolve',
      targetItemId: item.id,
      metadata: { shareId: share.id, token, permission: share.permission },
    });

    return {
      itemId: item.id,
      name: item.name,
      mimeType: item.mimeType,
      sizeBytes: item.sizeBytes ? Number(item.sizeBytes) : 0,
      permission: share.permission,
      expiresAt: share.expiresAt,
      url: download.url,
    };
  }

  async getDispositionForUser(itemId: string, user: AuthUser): Promise<'inline' | 'attachment' | null> {
    const share = await this.getActiveShare(itemId, user.orgId);
    if (!share) return null;
    return share.permission === SharePermission.VIEW_NO_DOWNLOAD ? 'inline' : 'attachment';
  }

  async cleanupExpiredShares() {
    const now = new Date();
    const expired = await this.prisma.shareLink.findMany({
      where: { expiresAt: { lt: now }, isRevoked: false },
    });
    if (!expired.length) return { revoked: 0 };

    await this.prisma.shareLink.updateMany({
      where: { expiresAt: { lt: now }, isRevoked: false },
      data: { isRevoked: true },
    });

    for (const share of expired) {
      await this.audit.log({
        orgId: share.orgId,
        userId: share.createdByUserId,
        action: 'share.auto-revoke',
        targetItemId: share.itemId,
        metadata: { shareId: share.id, expiredAt: share.expiresAt?.toISOString() ?? null },
      });
    }
    return { revoked: expired.length };
  }

  async getPermissionForUser(itemId: string, orgId: string) {
    const share = await this.getActiveShare(itemId, orgId);
    return share?.permission ?? null;
  }

  private getActiveShare(itemId: string, orgId: string) {
    return this.prisma.shareLink.findFirst({
      where: {
        orgId,
        itemId,
        isRevoked: false,
        OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }],
      },
    });
  }
}

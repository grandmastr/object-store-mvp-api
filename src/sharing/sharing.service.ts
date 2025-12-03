import { Injectable, NotFoundException, UnauthorizedException } from '@nestjs/common';
import { SharePermission, ShareTargetType } from '@prisma/client';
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
      url: share.targetType === ShareTargetType.LINK ? this.buildPublicUrl(share.token) : undefined,
      targetType: share.targetType,
      targetEmail: share.targetEmail,
      targetGroupId: share.targetGroupId,
    }));
  }

  async listSharedWithUser(user: AuthUser, limit: number, cursor?: string | null) {
    const orConditions: any[] = [];
    if (user.email) {
      orConditions.push({ targetType: ShareTargetType.USER, targetEmail: user.email });
    }
    const groupIds = await this.prisma.groupMember.findMany({
      where: { userId: user.userId },
      select: { groupId: true },
    });
    if (groupIds.length) {
      orConditions.push({ targetType: ShareTargetType.GROUP, targetGroupId: { in: groupIds.map((g) => g.groupId) } });
    }
    if (!orConditions.length) {
      return { items: [], nextCursor: null };
    }

    const shares = await this.prisma.shareLink.findMany({
      where: {
        orgId: user.orgId,
        isRevoked: false,
        OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }],
        AND: [{ OR: orConditions }],
        item: { isDeleted: false },
      },
      include: { item: true },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: limit,
      skip: cursor ? 1 : 0,
      ...(cursor ? { cursor: { id: cursor } } : {}),
    });

    const itemsMap = new Map<
      string,
      {
        id: string;
        name: string;
        type: any;
        sizeBytes: number;
        mimeType: string | null;
        storageKey: string | null;
        parentId: string | null;
        updatedAt: Date;
        permission: SharePermission;
        expiresAt: Date | null;
        shareId: string;
        targetType: ShareTargetType;
        targetEmail: string | null;
        targetGroupId: string | null;
      }
    >();

    const permissionRank = {
      [SharePermission.VIEW_NO_DOWNLOAD]: 1,
      [SharePermission.VIEW]: 2,
      [SharePermission.EDIT]: 3,
    };

    for (const share of shares) {
      const item = share.item;
      if (!item) continue;
      const existing = itemsMap.get(item.id);
      const incomingRank = permissionRank[share.permission];
      if (!existing || permissionRank[existing.permission] < incomingRank) {
        itemsMap.set(item.id, {
          id: item.id,
          name: item.name,
          type: item.type,
          sizeBytes: Number(item.sizeBytes ?? 0),
          mimeType: item.mimeType,
          storageKey: item.storageKey,
          parentId: item.parentId,
          updatedAt: item.updatedAt,
          permission: share.permission,
          expiresAt: share.expiresAt,
          shareId: share.id,
          targetType: share.targetType,
          targetEmail: share.targetEmail,
          targetGroupId: share.targetGroupId,
        });
      }
    }

    const deduped = Array.from(itemsMap.values());
    const nextCursor = shares.length === limit ? shares[shares.length - 1]?.id ?? null : null;

    return { items: deduped, nextCursor };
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

    const targetType = dto.targetType ?? ShareTargetType.LINK;
    let targetEmail: string | null = null;
    let targetGroupId: string | null = null;

    if (targetType === ShareTargetType.USER) {
      if (!dto.targetEmail) {
        throw new UnauthorizedException('targetEmail is required for USER share');
      }
      const targetUser = await this.prisma.user.findFirst({
        where: { orgId: user.orgId, email: dto.targetEmail },
      });
      if (!targetUser) {
        throw new NotFoundException('Target user not found in this organization');
      }
      targetEmail = targetUser.email;
    } else if (targetType === ShareTargetType.GROUP) {
      if (!dto.targetGroupId) {
        throw new UnauthorizedException('targetGroupId is required for GROUP share');
      }
      const group = await this.prisma.group.findUnique({ where: { id: dto.targetGroupId } });
      if (!group || group.orgId !== user.orgId) {
        throw new NotFoundException('Target group not found in this organization');
      }
      targetGroupId = group.id;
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
        targetType,
        targetEmail,
        targetGroupId,
      },
    });

    await this.audit.log({
      orgId: user.orgId,
      userId: user.userId,
      action: 'share.create',
      targetItemId: item.id,
      metadata: {
        permission: dto.permission,
        expiresAt: expiresAt?.toISOString() ?? null,
        targetType,
        targetEmail,
        targetGroupId,
      },
    });

    return {
      id: share.id,
      url: targetType === ShareTargetType.LINK ? this.buildPublicUrl(token) : undefined,
      permission: share.permission,
      expiresAt: share.expiresAt,
      targetType: share.targetType,
      targetEmail: share.targetEmail,
      targetGroupId: share.targetGroupId,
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
      url: updated.targetType === ShareTargetType.LINK ? this.buildPublicUrl(updated.token) : undefined,
      targetType: updated.targetType,
      targetEmail: updated.targetEmail,
      targetGroupId: updated.targetGroupId,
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

    if (share.targetType !== ShareTargetType.LINK) {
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
    const share = await this.getActiveShareForUser(itemId, {
      orgId: user.orgId,
      email: user.email,
      userId: user.userId,
    });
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

  async getPermissionForUser(itemId: string, user: AuthUser) {
    const share = await this.getActiveShareForUser(itemId, {
      orgId: user.orgId,
      email: user.email,
      userId: user.userId,
    });
    return share?.permission ?? null;
  }

  private async getActiveShareForUser(
    itemId: string,
    user: { orgId: string; email: string | null; userId: string | null },
  ) {
    const orConditions: any[] = [];
    if (user.email) {
      orConditions.push({ targetType: ShareTargetType.USER, targetEmail: user.email });
    }

    if (user.userId) {
      const groupIds = await this.prisma.groupMember.findMany({
        where: { userId: user.userId },
        select: { groupId: true },
      });
      if (groupIds.length) {
        orConditions.push({ targetType: ShareTargetType.GROUP, targetGroupId: { in: groupIds.map((g) => g.groupId) } });
      }
    }

    if (!orConditions.length) {
      return null;
    }

    return this.prisma.shareLink.findFirst({
      where: {
        orgId: user.orgId,
        itemId,
        isRevoked: false,
        OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }],
        AND: [{ OR: orConditions }],
      },
      orderBy: { createdAt: 'desc' },
    });
  }
}

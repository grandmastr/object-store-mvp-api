import { Injectable, UnauthorizedException } from '@nestjs/common';
import { AuthUser } from '../common/types/user-context';
import { PrismaService } from '../database/prisma.service';
import { RedisService } from '../redis/redis.service';

@Injectable()
export class StorageService {
  private readonly cacheTtlSeconds = 60;

  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
  ) {}

  async getSummary(user: AuthUser) {
    const cacheKey = this.cacheKey(user.orgId, user.userId);
    const client = this.redis.getClient();
    if (client) {
      const cached = await client.get(cacheKey);
      if (cached) {
        try {
          return JSON.parse(cached);
        } catch {
          // ignore parse errors and compute fresh
        }
      }
    }

    const [org, userUsage] = await Promise.all([
      this.prisma.organization.findUnique({ where: { id: user.orgId } }),
      this.prisma.item.aggregate({
        where: { orgId: user.orgId, ownerUserId: user.userId, isDeleted: false },
        _sum: { sizeBytes: true },
      }),
    ]);

    const orgUsedBytes = org?.usedBytes ? Number(org.usedBytes) : 0;
    const orgLimitBytes = org?.storageLimitBytes ? Number(org.storageLimitBytes) : 0;
    const userUsedBytes = Number(userUsage._sum.sizeBytes ?? 0n);

    // In this phase, user limit equals org limit; can be adjusted when per-user quotas are added.
    const userLimitBytes = orgLimitBytes;

    const summary = {
      userUsedBytes,
      userLimitBytes,
      orgUsedBytes,
      orgLimitBytes,
      ok: true,
    };

    if (client) {
      await client.set(cacheKey, JSON.stringify(summary), 'EX', this.cacheTtlSeconds);
    }

    return summary;
  }

  async assertWithinQuota(user: AuthUser, incomingBytes: number) {
    const org = await this.prisma.organization.findUnique({ where: { id: user.orgId } });
    if (!org) {
      throw new UnauthorizedException('Organization not found');
    }

    const orgUsedBytes = org.usedBytes ? Number(org.usedBytes) : 0;
    const orgLimitBytes = org.storageLimitBytes ? Number(org.storageLimitBytes) : 0;

    if (orgLimitBytes > 0 && orgUsedBytes + incomingBytes > orgLimitBytes) {
      throw new UnauthorizedException('Organization storage limit exceeded');
    }
  }

  async reconcileOrgUsage(orgId: string) {
    const sum = await this.prisma.item.aggregate({
      where: { orgId, isDeleted: false, type: 'FILE' },
      _sum: { sizeBytes: true },
    });
    const actual = Number(sum._sum.sizeBytes ?? 0n);
    await this.prisma.organization.update({
      where: { id: orgId },
      data: { usedBytes: BigInt(actual) },
    });
    return { orgId, reconciledBytes: actual };
  }

  private cacheKey(orgId: string, userId: string) {
    return `storage:summary:${orgId}:${userId}`;
  }
}

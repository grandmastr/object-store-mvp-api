import { Injectable, Logger } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { SharingService } from '../sharing/sharing.service';
import { StorageService } from '../storage/storage.service';
import { PrismaService } from '../database/prisma.service';

@Injectable()
export class JobsService {
  private readonly logger = new Logger(JobsService.name);

  constructor(
    private readonly sharingService: SharingService,
    private readonly storageService: StorageService,
    private readonly prisma: PrismaService,
  ) {}

  async runExpiryCleanup() {
    try {
      const result = await this.sharingService.cleanupExpiredShares();
      this.logger.log(`Expired share cleanup revoked=${result.revoked}`);
      return result;
    } catch (error) {
      this.logger.error('Expired share cleanup failed', error as any);
      throw error;
    }
  }

  async reconcileOrg(orgId: string) {
    try {
      const res = await this.storageService.reconcileOrgUsage(orgId);
      this.logger.log(`Reconciled org ${orgId}: bytes=${res.reconciledBytes}`);
      return res;
    } catch (error) {
      this.logger.error(`Reconcile failed for org ${orgId}`, error as any);
      throw error;
    }
  }

  @Cron(CronExpression.EVERY_HOUR)
  async scheduledExpiredShareCleanup() {
    await this.runExpiryCleanup();
  }

  @Cron(CronExpression.EVERY_DAY_AT_1AM)
  async scheduledOrgReconcile() {
    const orgs = await this.prisma.organization.findMany({ select: { id: true } });
    for (const org of orgs) {
      try {
        await this.reconcileOrg(org.id);
      } catch (error) {
        this.logger.error(`Scheduled reconcile failed for org ${org.id}`, error as any);
      }
    }
  }

  @Cron(CronExpression.EVERY_DAY_AT_2AM)
  async scheduledTrashPurge() {
    const cutoff = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
    const orgs = await this.prisma.organization.findMany({ select: { id: true } });
    for (const org of orgs) {
      const items = await this.prisma.item.findMany({
        where: { orgId: org.id, isDeleted: true, deletedAt: { lt: cutoff } },
      });
      for (const item of items) {
        try {
          await this.prisma.item.delete({ where: { id: item.id } });
        } catch (error) {
          this.logger.error(`Trash purge failed for item ${item.id}`, error as any);
        }
      }
      if (items.length) {
        this.logger.log(`Purged ${items.length} trashed items for org ${org.id}`);
      }
    }
  }
}

import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../database/prisma.service';

@Injectable()
export class AuditService {
  constructor(private readonly prisma: PrismaService) {}

  async log(params: {
    orgId: string;
    userId?: string | null;
    action: string;
    targetItemId?: string | null;
    metadata?: Prisma.JsonValue;
  }) {
    await this.prisma.auditLog.create({
      data: {
        orgId: params.orgId,
        userId: params.userId ?? null,
        action: params.action,
        targetItemId: params.targetItemId ?? null,
        metadata: params.metadata ?? {},
      },
    });
  }
}

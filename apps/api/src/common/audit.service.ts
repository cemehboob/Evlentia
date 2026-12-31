import { Injectable } from '@nestjs/common';
import type { Request } from 'express';
import { PrismaService } from './prisma.service';

export interface AuditEntry {
  organizationId?: string | null;
  actorId?: string | null;
  action: string;
  entity: string;
  entityId: string;
  data?: Record<string, unknown>;
  req?: Request;
}

@Injectable()
export class AuditService {
  constructor(private readonly prisma: PrismaService) {}

  async log(entry: AuditEntry) {
    await this.prisma.client.auditLog.create({
      data: {
        organizationId: entry.organizationId ?? null,
        actorId: entry.actorId ?? null,
        action: entry.action,
        entity: entry.entity,
        entityId: entry.entityId,
        data: (entry.data as object | undefined) ?? undefined,
        ip: entry.req?.ip ?? null,
        userAgent: entry.req?.headers['user-agent']?.slice(0, 300) ?? null,
      },
    });
  }
}

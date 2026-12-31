import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import argon2 from 'argon2';
import type { Request } from 'express';
import { containsInsensitive, type PlatformRole, type UserStatus } from '@eventora/db';
import {
  DEFAULT_UI_CONTROLS,
  sanitizeSpreadsheetCell,
  uiControlsSchema,
  type PaymentSettings,
  type PlatformSettings,
  type RegistrationSettings,
  type UpdateEventInput,
} from '@eventora/contracts';
import { PrismaService } from '../common/prisma.service';
import { AuditService } from '../common/audit.service';
import { QueueService } from '../common/queue.service';
import { env } from '../common/env';

@Injectable()
export class AdminService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly queue: QueueService,
  ) {}

  async overview() {
    const [
      orgsTotal,
      orgsPending,
      usersTotal,
      eventsTotal,
      eventsLive,
      eventsSuspended,
      attendeesTotal,
      openReports,
      recentAudit,
      queueStats,
    ] = await Promise.all([
      this.prisma.client.organization.count(),
      this.prisma.client.organization.count({ where: { verificationStatus: 'PENDING' } }),
      this.prisma.client.user.count(),
      this.prisma.client.event.count(),
      this.prisma.client.event.count({ where: { status: { in: ['PUBLISHED', 'SALES_OPEN'] } } }),
      this.prisma.client.event.count({ where: { moderationStatus: 'SUSPENDED' } }),
      this.prisma.client.attendee.count({ where: { status: 'REGISTERED' } }),
      this.prisma.client.moderationReport.count({ where: { status: 'OPEN' } }),
      this.prisma.client.auditLog.findMany({
        take: 10,
        orderBy: { createdAt: 'desc' },
        include: { actor: { select: { name: true, email: true } } },
      }),
      this.queue.stats(),
    ]);

    return {
      counts: {
        orgsTotal,
        orgsPending,
        usersTotal,
        eventsTotal,
        eventsLive,
        eventsSuspended,
        attendeesTotal,
        openReports,
      },
      queue: queueStats,
      recentAudit,
    };
  }

  async listOrganizers(params: {
    page: number;
    pageSize: number;
    q?: string;
    verificationStatus?: string;
    status?: string;
  }) {
    const where: Record<string, unknown> = {};
    if (params.verificationStatus) where.verificationStatus = params.verificationStatus;
    if (params.status) where.status = params.status;
    if (params.q) {
      where.OR = [
        { name: containsInsensitive(params.q) },
        { slug: containsInsensitive(params.q) },
        { contactEmail: containsInsensitive(params.q) },
      ];
    }

    const [total, items] = await Promise.all([
      this.prisma.client.organization.count({ where }),
      this.prisma.client.organization.findMany({
        where,
        include: { _count: { select: { events: true, memberships: true } } },
        orderBy: { createdAt: 'desc' },
        skip: (params.page - 1) * params.pageSize,
        take: params.pageSize,
      }),
    ]);

    return { total, page: params.page, pageSize: params.pageSize, items };
  }

  async decideOrganizer(
    orgId: string,
    actorId: string,
    input: { decision: 'VERIFY' | 'REJECT' | 'SUSPEND' | 'REACTIVATE'; note?: string | null },
    req: Request,
  ) {
    const org = await this.prisma.client.organization.findUnique({ where: { id: orgId } });
    if (!org) throw new NotFoundException('Organization not found');

    const data: Record<string, unknown> = {};
    if (input.decision === 'VERIFY') {
      data.verificationStatus = 'VERIFIED';
      data.verifiedAt = new Date();
      data.verificationNote = input.note ?? null;
    } else if (input.decision === 'REJECT') {
      data.verificationStatus = 'REJECTED';
      data.verificationNote = input.note ?? null;
    } else if (input.decision === 'SUSPEND') {
      data.status = 'SUSPENDED';
    } else if (input.decision === 'REACTIVATE') {
      data.status = 'ACTIVE';
    }

    const updated = await this.prisma.client.organization.update({
      where: { id: orgId },
      data,
    });

    // Email organizer with decision and Admin guidance note
    const recipientEmail = org.contactEmail;
    if (recipientEmail) {
      await this.queue.sendEmail({
        to: recipientEmail,
        subject: `Evlentia Organizer Update: ${org.name} (${input.decision})`,
        text: [
          `Hello ${org.name},`,
          '',
          `A platform administrator updated your organization status: ${input.decision}.`,
          input.note ? `\nAdmin Guidance / Note:\n${input.note}` : '',
          '',
          'Log in to the Evlentia Organizer Portal for details.',
        ]
          .filter(Boolean)
          .join('\n'),
      });
    }

    await this.audit.log({
      organizationId: orgId,
      actorId,
      action: `admin.organization.${input.decision.toLowerCase()}`,
      entity: 'Organization',
      entityId: orgId,
      data: { note: input.note ?? null },
      req,
    });
    return updated;
  }

  async listUsers(params: {
    page: number;
    pageSize: number;
    q?: string;
    status?: string;
    platformRole?: string;
  }) {
    const where: Record<string, unknown> = {};
    if (params.status) where.status = params.status;
    if (params.platformRole) where.platformRole = params.platformRole;
    if (params.q) {
      where.OR = [
        { name: containsInsensitive(params.q) },
        { email: containsInsensitive(params.q) },
      ];
    }

    const [total, items] = await Promise.all([
      this.prisma.client.user.count({ where }),
      this.prisma.client.user.findMany({
        where,
        select: {
          id: true,
          name: true,
          email: true,
          mobile: true,
          status: true,
          platformRole: true,
          mfaEnabled: true,
          emailVerifiedAt: true,
          lastLoginAt: true,
          createdAt: true,
          _count: { select: { memberships: true } },
        },
        orderBy: { createdAt: 'desc' },
        skip: (params.page - 1) * params.pageSize,
        take: params.pageSize,
      }),
    ]);

    return { total, page: params.page, pageSize: params.pageSize, items };
  }

  async updateUser(
    userId: string,
    actorId: string,
    input: { status?: UserStatus; platformRole?: PlatformRole },
    req: Request,
  ) {
    if (userId === actorId && input.status === 'SUSPENDED') {
      throw new ForbiddenException('You cannot suspend your own account');
    }
    const existing = await this.prisma.client.user.findUnique({ where: { id: userId } });
    if (!existing) throw new NotFoundException('User not found');

    const updated = await this.prisma.client.user.update({
      where: { id: userId },
      data: {
        status: input.status ?? existing.status,
        platformRole: input.platformRole ?? existing.platformRole,
      },
      select: {
        id: true,
        name: true,
        email: true,
        status: true,
        platformRole: true,
        mfaEnabled: true,
      },
    });

    if (input.status === 'SUSPENDED') {
      await this.prisma.client.session.updateMany({
        where: { userId, revokedAt: null },
        data: { revokedAt: new Date() },
      });
    }

    await this.audit.log({
      actorId,
      action: 'admin.user.update',
      entity: 'User',
      entityId: userId,
      data: input,
      req,
    });
    return updated;
  }

  async listEvents(params: {
    page: number;
    pageSize: number;
    q?: string;
    moderationStatus?: string;
    status?: string;
  }) {
    const where: Record<string, unknown> = {};
    if (params.moderationStatus) where.moderationStatus = params.moderationStatus;
    if (params.status) where.status = params.status;
    if (params.q) {
      where.OR = [
        { title: containsInsensitive(params.q) },
        { slug: containsInsensitive(params.q) },
      ];
    }

    const [total, items] = await Promise.all([
      this.prisma.client.event.count({ where }),
      this.prisma.client.event.findMany({
        where,
        include: {
          organization: { select: { id: true, name: true, slug: true } },
          _count: { select: { attendees: { where: { status: 'REGISTERED' } }, reports: true } },
        },
        orderBy: { createdAt: 'desc' },
        skip: (params.page - 1) * params.pageSize,
        take: params.pageSize,
      }),
    ]);

    return { total, page: params.page, pageSize: params.pageSize, items };
  }

  async updateEvent(
    eventId: string,
    actorId: string,
    input: UpdateEventInput,
    req: Request,
  ) {
    const existing = await this.prisma.client.event.findUnique({ where: { id: eventId } });
    if (!existing) throw new NotFoundException('Event not found');

    const now = new Date();
    if (existing.status === 'COMPLETED' || existing.endsAt <= now) {
      throw new BadRequestException(
        'Cannot update an event after it has already passed or finished',
      );
    }

    const { accessPassword, registration, payment, startsAt, endsAt, ...rest } = input;
    const nextStartsAt = startsAt ? new Date(startsAt) : existing.startsAt;
    const nextEndsAt = endsAt ? new Date(endsAt) : existing.endsAt;
    if (nextEndsAt <= nextStartsAt) {
      throw new BadRequestException('End date and time must be after start date and time');
    }

    const data: Record<string, unknown> = {
      ...rest,
      ...(startsAt ? { startsAt: nextStartsAt } : {}),
      ...(endsAt ? { endsAt: nextEndsAt } : {}),
    };

    if (accessPassword !== undefined) {
      data.accessPasswordHash = accessPassword
        ? await argon2.hash(accessPassword, { type: argon2.argon2id })
        : null;
    }

    if (input.visibility === 'PASSWORD' && !accessPassword && !existing.accessPasswordHash) {
      throw new BadRequestException('Set an access password before using password visibility');
    }

    if (registration || payment) {
      const currentSettings = (existing.settings ?? {}) as {
        registration?: Partial<RegistrationSettings>;
        payment?: Partial<PaymentSettings>;
      };
      data.settings = {
        ...currentSettings,
        ...(registration
          ? {
              registration: {
                duplicateRule: 'EMAIL',
                requireEmail: true,
                requireMobile: false,
                requireAccount: false,
                maxSessionsPerAttendee: null,
                ...(currentSettings.registration ?? {}),
                ...registration,
              },
            }
          : {}),
        ...(payment
          ? {
              payment: {
                allowCash: true,
                allowOnline: true,
                cashInstructions: 'Pay in cash at the venue desk upon arrival.',
                ...(currentSettings.payment ?? {}),
                ...payment,
              },
            }
          : {}),
      };
    }

    const updated = await this.prisma.client.event.update({
      where: { id: eventId },
      data,
    });

    await this.audit.log({
      organizationId: existing.organizationId,
      actorId,
      action: 'admin.event.update',
      entity: 'Event',
      entityId: eventId,
      data: { fields: Object.keys(input) },
      req,
    });

    return { ...updated, accessPasswordHash: undefined };
  }

  async moderateEvent(
    eventId: string,
    actorId: string,
    input: { action: 'SUSPEND' | 'RESTORE'; note?: string | null },
    req: Request,
  ) {
    const event = await this.prisma.client.event.findUnique({ where: { id: eventId } });
    if (!event) throw new NotFoundException('Event not found');

    const updated = await this.prisma.client.event.update({
      where: { id: eventId },
      data: {
        moderationStatus: input.action === 'SUSPEND' ? 'SUSPENDED' : 'OK',
        moderationNote: input.note ?? null,
      },
    });

    await this.audit.log({
      organizationId: event.organizationId,
      actorId,
      action: `admin.event.${input.action.toLowerCase()}`,
      entity: 'Event',
      entityId: eventId,
      data: { note: input.note ?? null },
      req,
    });
    return updated;
  }

  async listReports(params: { page: number; pageSize: number; status?: string }) {
    const where: Record<string, unknown> = {};
    if (params.status) where.status = params.status;

    const [total, items] = await Promise.all([
      this.prisma.client.moderationReport.count({ where }),
      this.prisma.client.moderationReport.findMany({
        where,
        include: {
          event: { select: { id: true, title: true, slug: true, moderationStatus: true } },
          reporter: { select: { name: true, email: true } },
          resolvedBy: { select: { name: true, email: true } },
        },
        orderBy: { createdAt: 'desc' },
        skip: (params.page - 1) * params.pageSize,
        take: params.pageSize,
      }),
    ]);
    return { total, page: params.page, pageSize: params.pageSize, items };
  }

  async resolveReport(
    reportId: string,
    actorId: string,
    input: { status: 'RESOLVED' | 'DISMISSED'; resolution?: string | null; suspendEvent: boolean },
    req: Request,
  ) {
    const report = await this.prisma.client.moderationReport.findUnique({
      where: { id: reportId },
    });
    if (!report) throw new NotFoundException('Report not found');

    const updated = await this.prisma.client.moderationReport.update({
      where: { id: reportId },
      data: {
        status: input.status,
        resolution: input.resolution ?? null,
        resolvedById: actorId,
        resolvedAt: new Date(),
      },
    });

    if (input.suspendEvent) {
      await this.moderateEvent(
        report.eventId,
        actorId,
        { action: 'SUSPEND', note: input.resolution ?? 'Suspended from moderation report' },
        req,
      );
    }

    await this.audit.log({
      actorId,
      action: `admin.report.${input.status.toLowerCase()}`,
      entity: 'ModerationReport',
      entityId: reportId,
      data: { suspendEvent: input.suspendEvent },
      req,
    });
    return updated;
  }

  async getSettings() {
    const row = await this.prisma.client.platformSetting.findUnique({
      where: { key: 'platform' },
    });
    if (!row?.value) return null;
    const raw = row.value as Record<string, unknown>;
    const parsedUi = uiControlsSchema.safeParse(raw.uiControls ?? DEFAULT_UI_CONTROLS);
    return {
      ...raw,
      uiControls: parsedUi.success ? parsedUi.data : DEFAULT_UI_CONTROLS,
    };
  }

  async updateSettings(actorId: string, value: PlatformSettings, req: Request) {
    const row = await this.prisma.client.platformSetting.upsert({
      where: { key: 'platform' },
      update: { value: value as object },
      create: { key: 'platform', value: value as object },
    });
    await this.audit.log({
      actorId,
      action: 'admin.settings.update',
      entity: 'PlatformSetting',
      entityId: 'platform',
      data: value as unknown as Record<string, unknown>,
      req,
    });
    return row.value;
  }

  async listFlags() {
    return this.prisma.client.featureFlag.findMany({ orderBy: { key: 'asc' } });
  }

  async upsertFlag(
    actorId: string,
    input: { key: string; description?: string | null; enabled: boolean },
    req: Request,
  ) {
    const flag = await this.prisma.client.featureFlag.upsert({
      where: { key: input.key },
      update: { description: input.description ?? undefined, enabled: input.enabled },
      create: { key: input.key, description: input.description ?? null, enabled: input.enabled },
    });
    await this.audit.log({
      actorId,
      action: 'admin.flag.upsert',
      entity: 'FeatureFlag',
      entityId: flag.key,
      data: { enabled: flag.enabled },
      req,
    });
    return flag;
  }

  async listAnnouncements() {
    return this.prisma.client.announcement.findMany({ orderBy: { createdAt: 'desc' } });
  }

  async createAnnouncement(
    actorId: string,
    input: {
      title: string;
      body: string;
      audience: string;
      active: boolean;
      startsAt?: string | null;
      endsAt?: string | null;
    },
    req: Request,
  ) {
    const row = await this.prisma.client.announcement.create({
      data: {
        title: input.title,
        body: input.body,
        audience: input.audience,
        active: input.active,
        startsAt: input.startsAt ? new Date(input.startsAt) : null,
        endsAt: input.endsAt ? new Date(input.endsAt) : null,
      },
    });
    await this.audit.log({
      actorId,
      action: 'admin.announcement.create',
      entity: 'Announcement',
      entityId: row.id,
      req,
    });
    return row;
  }

  async deleteAnnouncement(id: string, actorId: string, req: Request) {
    await this.prisma.client.announcement.delete({ where: { id } }).catch(() => {
      throw new NotFoundException('Announcement not found');
    });
    await this.audit.log({
      actorId,
      action: 'admin.announcement.delete',
      entity: 'Announcement',
      entityId: id,
      req,
    });
    return { ok: true };
  }

  async listAudit(params: { page: number; pageSize: number; action?: string; entity?: string }) {
    const where: Record<string, unknown> = {};
    if (params.action) where.action = containsInsensitive(params.action);
    if (params.entity) where.entity = params.entity;

    const [total, items] = await Promise.all([
      this.prisma.client.auditLog.count({ where }),
      this.prisma.client.auditLog.findMany({
        where,
        include: {
          actor: { select: { id: true, name: true, email: true } },
          organization: { select: { id: true, name: true } },
        },
        orderBy: { createdAt: 'desc' },
        skip: (params.page - 1) * params.pageSize,
        take: params.pageSize,
      }),
    ]);
    return { total, page: params.page, pageSize: params.pageSize, items };
  }

  async forceLogoutUser(userId: string, actorId: string, req: Request) {
    const res = await this.prisma.client.session.updateMany({
      where: { userId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    await this.audit.log({
      actorId,
      action: 'admin.user.force_logout',
      entity: 'User',
      entityId: userId,
      data: { revokedSessions: res.count },
      req,
    });
    return { ok: true, revokedSessions: res.count };
  }

  async exportAuditCsv() {
    const rows = await this.prisma.client.auditLog.findMany({
      include: { actor: { select: { email: true } } },
      orderBy: { createdAt: 'desc' },
      take: 2000,
    });
    const header = ['Timestamp', 'Action', 'Entity', 'EntityId', 'Actor', 'IP'].join(',');
    const lines = rows.map((r) =>
      [
        r.createdAt.toISOString(),
        r.action,
        r.entity,
        r.entityId,
        r.actor?.email ?? 'anonymous',
        r.ip ?? '',
      ]
        .map((v) => `"${sanitizeSpreadsheetCell(v).replace(/"/g, '""')}"`)
        .join(','),
    );
    return [header, ...lines].join('\n');
  }

  async listDataRequests() {
    return this.prisma.client.dataRequest.findMany({
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
  }

  async retryDeadLetterJob(jobId: string, actorId: string, req: Request) {
    const job = await this.queue.retryDeadLetter(jobId);
    await this.audit.log({
      actorId,
      action: 'admin.outbox.retry',
      entity: 'OutboxJob',
      entityId: job.id,
      data: { topic: job.topic },
      req,
    });
    return { ok: true, id: job.id };
  }

  async health() {
    const start = Date.now();
    await this.prisma.client.$queryRaw`SELECT 1`;
    const dbLatencyMs = Date.now() - start;
    const queue = await this.queue.stats();
    return {
      status: 'ok',
      uptimeSeconds: Math.round(process.uptime()),
      dbLatencyMs,
      queue,
      adapters: {
        email: env.emailProvider,
        sms: env.smsProvider,
        storage: 'local',
        maps: 'plain',
      },
      timestamp: new Date().toISOString(),
    };
  }
}

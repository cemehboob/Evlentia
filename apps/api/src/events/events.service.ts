import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import argon2 from 'argon2';
import sharp from 'sharp';
import type { Request } from 'express';
import { containsInsensitive, type EventStatus } from '@eventora/db';
import {
  canTransition,
  formatMoney,
  formatRange,
  slugify,
  type CreateEventInput,
  type CustomFieldInput,
  type PaymentSettings,
  type RegistrationSettings,
  type SessionInput,
  type TicketCategoryInput,
  type UpdateEventInput,
} from '@eventora/contracts';
import { buildIcs } from '@eventora/adapters';
import { PrismaService } from '../common/prisma.service';
import { AdaptersService } from '../common/adapters.service';
import { QueueService } from '../common/queue.service';
import { AuditService } from '../common/audit.service';
import { OrganizationsService } from '../organizations/organizations.service';
import { signPassAccessToken } from '../common/crypto';
import { env } from '../common/env';

@Injectable()
export class EventsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly adapters: AdaptersService,
    private readonly queue: QueueService,
    private readonly audit: AuditService,
    private readonly orgs: OrganizationsService,
  ) {}

  private bannerUrl(key?: string | null) {
    if (!key) return null;
    return key.startsWith('data:') ? key : `${env.apiUrl}/api/v1/media/${key}`;
  }

  async list(orgId: string, params: { page: number; pageSize: number; q?: string; status?: string }) {
    const where: Record<string, unknown> = { organizationId: orgId };
    if (params.status) where.status = params.status;
    if (params.q) {
      where.OR = [
        { title: containsInsensitive(params.q) },
        { city: containsInsensitive(params.q) },
      ];
    }

    const [total, items] = await Promise.all([
      this.prisma.client.event.count({ where }),
      this.prisma.client.event.findMany({
        where,
        include: {
          _count: {
            select: {
              sessions: true,
              attendees: { where: { status: 'REGISTERED' } },
            },
          },
        },
        orderBy: [{ createdAt: 'desc' }],
        skip: (params.page - 1) * params.pageSize,
        take: params.pageSize,
      }),
    ]);

    return {
      total,
      page: params.page,
      pageSize: params.pageSize,
      items: items.map((e) => ({
        ...e,
        accessPasswordHash: undefined,
        hasPassword: Boolean(e.accessPasswordHash),
        bannerUrl: this.bannerUrl(e.bannerKey),
      })),
    };
  }

  async create(orgId: string, actorId: string, input: CreateEventInput, req: Request) {
    const startsAt = new Date(input.startsAt);
    const endsAt = new Date(input.endsAt);
    if (endsAt <= startsAt) {
      throw new BadRequestException('Event end time must be after start time');
    }

    await this.orgs.checkCountryAndCurrency(null, input.currency);

    const base = slugify(input.title) || 'event';
    let slug = base;
    for (let i = 1; i < 100; i++) {
      const exists = await this.prisma.client.event.findUnique({ where: { slug } });
      if (!exists) break;
      slug = `${base}-${i + 1}`;
    }

    const event = await this.prisma.client.event.create({
      data: {
        organizationId: orgId,
        title: input.title,
        slug,
        summary: input.summary ?? null,
        category: input.category,
        timezone: input.timezone,
        currency: input.currency,
        startsAt,
        endsAt,
        visibility: 'PRIVATE',
        status: 'DRAFT',
        settings: {
          registration: {
            duplicateRule: 'EMAIL',
            requireEmail: true,
            requireMobile: false,
            requireAccount: false,
            maxSessionsPerAttendee: null,
          },
        },
        sessions: {
          create: {
            name: 'Main session',
            startsAt,
            endsAt,
            position: 0,
          },
        },
      },
      include: { sessions: { orderBy: { position: 'asc' } }, customFields: { orderBy: { position: 'asc' } } },
    });

    await this.audit.log({
      organizationId: orgId,
      actorId,
      action: 'event.create',
      entity: 'Event',
      entityId: event.id,
      data: { title: event.title, slug: event.slug },
      req,
    });

    return { ...event, accessPasswordHash: undefined, hasPassword: false, bannerUrl: null };
  }

  async getById(orgId: string, eventId: string) {
    const event = await this.prisma.client.event.findFirst({
      where: { id: eventId, organizationId: orgId },
      include: {
        sessions: {
          orderBy: { position: 'asc' },
          include: { _count: { select: { registrations: true } } },
        },
        ticketCategories: {
          orderBy: { priceMinor: 'asc' },
        },
        customFields: { orderBy: { position: 'asc' } },
        _count: {
          select: { attendees: { where: { status: 'REGISTERED' } } },
        },
      },
    });
    if (!event) throw new NotFoundException('Event not found');

    const address = [event.venueName, event.addressLine, event.city, event.region, event.country]
      .filter(Boolean)
      .join(', ');

    return {
      ...event,
      accessPasswordHash: undefined,
      hasPassword: Boolean(event.accessPasswordHash),
      bannerUrl: this.bannerUrl(event.bannerKey),
      gallery: Array.isArray((event.settings as { gallery?: unknown } | null)?.gallery)
        ? ((event.settings as { gallery: string[] }).gallery)
            .map((g) => this.bannerUrl(g))
            .filter(Boolean)
        : [],
      mapUrl: this.adapters.maps.link({
        latitude: event.latitude,
        longitude: event.longitude,
        address: address || null,
      }),
    };
  }

  async update(
    orgId: string,
    eventId: string,
    actorId: string,
    input: UpdateEventInput,
    req: Request,
  ) {
    const existing = await this.prisma.client.event.findFirst({
      where: { id: eventId, organizationId: orgId },
    });
    if (!existing) throw new NotFoundException('Event not found');

    const now = new Date();
    if (existing.status === 'COMPLETED' || existing.endsAt <= now) {
      throw new BadRequestException('Cannot update an event after it has passed or finished');
    }

    const { accessPassword, registration, payment, startsAt, endsAt, ...rest } = input;
    const isEditingCoreDetails =
      Object.keys(rest).length > 0 ||
      startsAt !== undefined ||
      endsAt !== undefined ||
      accessPassword !== undefined;

    if (isEditingCoreDetails) {
      const confirmedOrders = await this.prisma.client.order.count({
        where: { eventId: existing.id, status: { in: ['PAID', 'PENDING_CASH'] } },
      });
      if (!['DRAFT', 'PUBLISHED', 'POSTPONED'].includes(existing.status) || confirmedOrders > 0) {
        throw new ForbiddenException(
          'Organizers can only update core event details before registration opens and before any orders are confirmed. Contact an administrator for changes.',
        );
      }
    }

    await this.orgs.checkCountryAndCurrency(input.country, input.currency);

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

    await this.prisma.client.event.update({
      where: { id: existing.id },
      data,
    });

    await this.audit.log({
      organizationId: orgId,
      actorId,
      action: 'event.update',
      entity: 'Event',
      entityId: existing.id,
      data: { fields: Object.keys(input) },
      req,
    });

    return this.getById(orgId, eventId);
  }

  async uploadBanner(
    orgId: string,
    eventId: string,
    actorId: string,
    file: { buffer: Buffer; size: number; mimetype?: string } | undefined,
    req: Request,
  ) {
    const existing = await this.prisma.client.event.findFirst({
      where: { id: eventId, organizationId: orgId },
    });
    if (!existing) throw new NotFoundException('Event not found');

    if (!file || !file.buffer?.length) {
      throw new BadRequestException('Choose an image file to upload');
    }
    if (file.size > 5 * 1024 * 1024) {
      throw new BadRequestException('Poster image must be 5 MB or smaller');
    }

    const isServerless = process.env.VERCEL === '1';
    let processed: Buffer;
    try {
      processed = await sharp(file.buffer)
        .rotate()
        .resize({
          width: isServerless ? 1200 : 1600,
          height: isServerless ? 750 : 900,
          fit: 'inside',
          withoutEnlargement: true,
        })
        .webp({ quality: isServerless ? 78 : 84 })
        .toBuffer();
    } catch {
      throw new BadRequestException('Unsupported or corrupted image file. Use PNG, JPG or WebP.');
    }

    const key = isServerless
      ? `data:image/webp;base64,${processed.toString('base64')}`
      : `events/${orgId}/${eventId}/banner-${Date.now()}.webp`;

    if (!isServerless) {
      await this.adapters.storage.put(key, processed, 'image/webp');
      if (existing.bannerKey && !existing.bannerKey.startsWith('data:')) {
        await this.adapters.storage.delete(existing.bannerKey).catch(() => {});
      }
    }

    await this.prisma.client.event.update({
      where: { id: existing.id },
      data: { bannerKey: key },
    });

    await this.audit.log({
      organizationId: orgId,
      actorId,
      action: 'event.banner.upload',
      entity: 'Event',
      entityId: existing.id,
      req,
    });

    return { bannerKey: key, bannerUrl: this.bannerUrl(key) };
  }

  async uploadGalleryPhoto(
    orgId: string,
    eventId: string,
    actorId: string,
    file: { buffer: Buffer; size: number; mimetype?: string } | undefined,
    req: Request,
  ) {
    const existing = await this.prisma.client.event.findFirst({
      where: { id: eventId, organizationId: orgId },
    });
    if (!existing) throw new NotFoundException('Event not found');
    if (!file || !file.buffer?.length) {
      throw new BadRequestException('Choose an image file to upload');
    }
    if (file.size > 5 * 1024 * 1024) {
      throw new BadRequestException('Photo must be 5 MB or smaller');
    }

    const currentSettings = (existing.settings ?? {}) as Record<string, unknown>;
    const currentGallery = Array.isArray(currentSettings.gallery)
      ? (currentSettings.gallery as string[])
      : [];
    if (currentGallery.length >= 6) {
      throw new BadRequestException('Maximum 6 sample pictures per event');
    }

    let processed: Buffer;
    try {
      processed = await sharp(file.buffer)
        .rotate()
        .resize({ width: 900, height: 600, fit: 'inside', withoutEnlargement: true })
        .webp({ quality: 76 })
        .toBuffer();
    } catch {
      throw new BadRequestException('Unsupported or corrupted image file. Use PNG, JPG or WebP.');
    }

    const isServerless = process.env.VERCEL === '1';
    const itemKey = isServerless
      ? `data:image/webp;base64,${processed.toString('base64')}`
      : `events/${orgId}/${eventId}/gallery-${Date.now()}.webp`;

    if (!isServerless) {
      await this.adapters.storage.put(itemKey, processed, 'image/webp');
    }

    const nextGallery = [...currentGallery, itemKey];
    await this.prisma.client.event.update({
      where: { id: existing.id },
      data: {
        settings: { ...currentSettings, gallery: nextGallery } as object,
      },
    });

    await this.audit.log({
      organizationId: orgId,
      actorId,
      action: 'event.gallery.add',
      entity: 'Event',
      entityId: existing.id,
      data: { count: nextGallery.length },
      req,
    });

    return {
      gallery: nextGallery.map((g) => this.bannerUrl(g)),
    };
  }

  async deleteGalleryPhoto(
    orgId: string,
    eventId: string,
    index: number,
    actorId: string,
    req: Request,
  ) {
    const existing = await this.prisma.client.event.findFirst({
      where: { id: eventId, organizationId: orgId },
    });
    if (!existing) throw new NotFoundException('Event not found');

    const currentSettings = (existing.settings ?? {}) as Record<string, unknown>;
    const currentGallery = Array.isArray(currentSettings.gallery)
      ? (currentSettings.gallery as string[])
      : [];
    if (index < 0 || index >= currentGallery.length) {
      throw new NotFoundException('Gallery photo not found');
    }

    const removed = currentGallery[index];
    if (removed && !removed.startsWith('data:')) {
      await this.adapters.storage.delete(removed).catch(() => {});
    }
    const nextGallery = currentGallery.filter((_, i) => i !== index);
    await this.prisma.client.event.update({
      where: { id: existing.id },
      data: {
        settings: { ...currentSettings, gallery: nextGallery } as object,
      },
    });

    await this.audit.log({
      organizationId: orgId,
      actorId,
      action: 'event.gallery.remove',
      entity: 'Event',
      entityId: existing.id,
      data: { remaining: nextGallery.length },
      req,
    });

    return {
      gallery: nextGallery.map((g) => this.bannerUrl(g)),
    };
  }

  // ───────────── Sessions ─────────────

  private async syncEventBounds(eventId: string) {
    const sessions = await this.prisma.client.eventSession.findMany({
      where: { eventId },
      orderBy: { startsAt: 'asc' },
    });
    if (sessions.length === 0) return;
    const minStart = sessions.reduce(
      (min, s) => (s.startsAt < min ? s.startsAt : min),
      sessions[0].startsAt,
    );
    const maxEnd = sessions.reduce(
      (max, s) => (s.endsAt > max ? s.endsAt : max),
      sessions[0].endsAt,
    );
    await this.prisma.client.event.update({
      where: { id: eventId },
      data: { startsAt: minStart, endsAt: maxEnd },
    });
  }

  async addSession(
    orgId: string,
    eventId: string,
    actorId: string,
    input: SessionInput,
    req: Request,
  ) {
    const event = await this.prisma.client.event.findFirst({
      where: { id: eventId, organizationId: orgId },
    });
    if (!event) throw new NotFoundException('Event not found');

    const count = await this.prisma.client.eventSession.count({ where: { eventId } });
    const session = await this.prisma.client.eventSession.create({
      data: {
        eventId,
        name: input.name,
        startsAt: new Date(input.startsAt),
        endsAt: new Date(input.endsAt),
        capacity: input.capacity ?? null,
        position: count,
      },
    });
    await this.syncEventBounds(eventId);
    await this.audit.log({
      organizationId: orgId,
      actorId,
      action: 'event.session.add',
      entity: 'EventSession',
      entityId: session.id,
      req,
    });
    return session;
  }

  async updateSession(
    orgId: string,
    eventId: string,
    sessionId: string,
    actorId: string,
    input: SessionInput,
    req: Request,
  ) {
    const session = await this.prisma.client.eventSession.findFirst({
      where: { id: sessionId, eventId, event: { organizationId: orgId } },
    });
    if (!session) throw new NotFoundException('Session not found');

    const updated = await this.prisma.client.eventSession.update({
      where: { id: session.id },
      data: {
        name: input.name,
        startsAt: new Date(input.startsAt),
        endsAt: new Date(input.endsAt),
        capacity: input.capacity ?? null,
      },
    });
    await this.syncEventBounds(eventId);
    await this.audit.log({
      organizationId: orgId,
      actorId,
      action: 'event.session.update',
      entity: 'EventSession',
      entityId: session.id,
      req,
    });
    return updated;
  }

  async deleteSession(
    orgId: string,
    eventId: string,
    sessionId: string,
    actorId: string,
    req: Request,
  ) {
    const session = await this.prisma.client.eventSession.findFirst({
      where: { id: sessionId, eventId, event: { organizationId: orgId } },
      include: { _count: { select: { registrations: true } } },
    });
    if (!session) throw new NotFoundException('Session not found');
    if (session._count.registrations > 0) {
      throw new BadRequestException('Cannot delete a session that already has registrations');
    }

    const total = await this.prisma.client.eventSession.count({ where: { eventId } });
    if (total <= 1) {
      throw new BadRequestException('An event must have at least one session');
    }

    await this.prisma.client.eventSession.delete({ where: { id: session.id } });
    await this.syncEventBounds(eventId);
    await this.audit.log({
      organizationId: orgId,
      actorId,
      action: 'event.session.delete',
      entity: 'EventSession',
      entityId: session.id,
      req,
    });
    return { ok: true };
  }

  // ───────────── Custom Fields ─────────────

  async addField(
    orgId: string,
    eventId: string,
    actorId: string,
    input: CustomFieldInput,
    req: Request,
  ) {
    const event = await this.prisma.client.event.findFirst({
      where: { id: eventId, organizationId: orgId },
    });
    if (!event) throw new NotFoundException('Event not found');

    const count = await this.prisma.client.customField.count({ where: { eventId } });
    const field = await this.prisma.client.customField.create({
      data: {
        eventId,
        label: input.label,
        type: input.type,
        required: input.required,
        options: input.options ? (input.options as object) : undefined,
        position: count,
      },
    });
    await this.audit.log({
      organizationId: orgId,
      actorId,
      action: 'event.field.add',
      entity: 'CustomField',
      entityId: field.id,
      req,
    });
    return field;
  }

  async updateField(
    orgId: string,
    eventId: string,
    fieldId: string,
    actorId: string,
    input: CustomFieldInput,
    req: Request,
  ) {
    const field = await this.prisma.client.customField.findFirst({
      where: { id: fieldId, eventId, event: { organizationId: orgId } },
    });
    if (!field) throw new NotFoundException('Question not found');

    const updated = await this.prisma.client.customField.update({
      where: { id: field.id },
      data: {
        label: input.label,
        type: input.type,
        required: input.required,
        options: input.options ? (input.options as object) : undefined,
      },
    });
    await this.audit.log({
      organizationId: orgId,
      actorId,
      action: 'event.field.update',
      entity: 'CustomField',
      entityId: field.id,
      req,
    });
    return updated;
  }

  async deleteField(
    orgId: string,
    eventId: string,
    fieldId: string,
    actorId: string,
    req: Request,
  ) {
    const field = await this.prisma.client.customField.findFirst({
      where: { id: fieldId, eventId, event: { organizationId: orgId } },
    });
    if (!field) throw new NotFoundException('Question not found');

    await this.prisma.client.customField.delete({ where: { id: field.id } });
    await this.audit.log({
      organizationId: orgId,
      actorId,
      action: 'event.field.delete',
      entity: 'CustomField',
      entityId: field.id,
      req,
    });
    return { ok: true };
  }

  async reorderFields(orgId: string, eventId: string, ids: string[]) {
    const event = await this.prisma.client.event.findFirst({
      where: { id: eventId, organizationId: orgId },
    });
    if (!event) throw new NotFoundException('Event not found');

    await this.prisma.client.$transaction(
      ids.map((id, idx) =>
        this.prisma.client.customField.updateMany({
          where: { id, eventId },
          data: { position: idx },
        }),
      ),
    );
    return { ok: true };
  }

  // ───────────── Status lifecycle & Postponement ─────────────

  async changeStatus(
    orgId: string,
    eventId: string,
    actorId: string,
    input: { status: EventStatus; reason?: string | null; newStartsAt?: string; notify: boolean },
    req: Request,
  ) {
    const event = await this.prisma.client.event.findFirst({
      where: { id: eventId, organizationId: orgId },
      include: {
        organization: true,
        sessions: { orderBy: { position: 'asc' } },
      },
    });
    if (!event) throw new NotFoundException('Event not found');
    if (event.moderationStatus === 'SUSPENDED') {
      throw new ForbiddenException('This event has been suspended by platform moderation');
    }

    if (event.status === input.status) {
      return this.getById(orgId, eventId);
    }
    if (!canTransition(event.status, input.status)) {
      throw new BadRequestException(
        `Cannot change event status from ${event.status} to ${input.status}`,
      );
    }

    if (input.status === 'PUBLISHED' || input.status === 'SALES_OPEN') {
      if (event.sessions.length === 0) {
        throw new BadRequestException('Add at least one session before publishing');
      }
      const platform = await this.orgs.getPlatformSettings();
      if (
        platform?.requireOrganizerVerificationToPublish &&
        event.organization.verificationStatus !== 'VERIFIED'
      ) {
        throw new ForbiddenException(
          'Your organization must be verified by the platform before publishing events',
        );
      }
    }

    const updateData: Record<string, unknown> = { status: input.status };
    if ((input.status === 'PUBLISHED' || input.status === 'SALES_OPEN') && !event.publishedAt) {
      updateData.publishedAt = new Date();
    }
    if (input.status === 'CANCELLED') {
      updateData.cancelledReason = input.reason ?? null;
    }

    if (input.status === 'POSTPONED') {
      updateData.postponedFrom = event.startsAt;
      if (input.newStartsAt) {
        const nextStart = new Date(input.newStartsAt);
        const deltaMs = nextStart.getTime() - event.startsAt.getTime();
        await this.prisma.client.$transaction([
          this.prisma.client.event.update({
            where: { id: event.id },
            data: {
              ...updateData,
              startsAt: new Date(event.startsAt.getTime() + deltaMs),
              endsAt: new Date(event.endsAt.getTime() + deltaMs),
            },
          }),
          ...event.sessions.map((s) =>
            this.prisma.client.eventSession.update({
              where: { id: s.id },
              data: {
                startsAt: new Date(s.startsAt.getTime() + deltaMs),
                endsAt: new Date(s.endsAt.getTime() + deltaMs),
              },
            }),
          ),
        ]);
      } else {
        await this.prisma.client.event.update({
          where: { id: event.id },
          data: updateData,
        });
      }

      if (input.notify) {
        await this.notifyPostponement(event.id, input.reason);
      }
    } else {
      await this.prisma.client.event.update({
        where: { id: event.id },
        data: updateData,
      });
    }

    await this.audit.log({
      organizationId: orgId,
      actorId,
      action: `event.status.${input.status.toLowerCase()}`,
      entity: 'Event',
      entityId: event.id,
      data: { from: event.status, to: input.status, reason: input.reason ?? null },
      req,
    });

    return this.getById(orgId, eventId);
  }

  private async notifyPostponement(eventId: string, reason?: string | null) {
    // Try background queue first; if queue is not running, send inline via sandbox adapter
    const jobId = await this.queue.enqueuePostponement({ eventId, reason });
    if (jobId) return;

    const event = await this.prisma.client.event.findUnique({
      where: { id: eventId },
      include: {
        organization: true,
        sessions: { orderBy: { position: 'asc' } },
        attendees: {
          where: { status: 'REGISTERED', email: { not: null } },
          include: { registrations: { include: { session: true } } },
        },
      },
    });
    if (!event) return;

    for (const attendee of event.attendees) {
      if (!attendee.email) continue;
      const ics = buildIcs(
        attendee.registrations.map((r) => ({
          uid: `${attendee.reference}-${r.sessionId}@evlentia`,
          title: `${event.title} — ${r.session.name}`,
          start: r.session.startsAt,
          end: r.session.endsAt,
          location: event.venueName ?? event.onlineUrl ?? undefined,
          organizerName: event.organization.name,
          sequence: 1,
        })),
      );
      await this.queue.sendEmail({
        to: attendee.email,
        subject: `Date updated: ${event.title}`,
        text: [
          `Hello ${attendee.name},`,
          '',
          `${event.title} has been postponed.`,
          `New schedule: ${formatRange(event.startsAt, event.endsAt, event.timezone)}`,
          reason ? `Note from organizer: ${reason}` : '',
          '',
          `Your registration reference (${attendee.reference}) remains valid. An updated calendar file is attached.`,
        ]
          .filter(Boolean)
          .join('\n'),
        attachments: [
          {
            filename: `${event.slug}-updated.ics`,
            contentType: 'text/calendar; charset=utf-8',
            content: Buffer.from(ics, 'utf8').toString('base64'),
          },
        ],
      });
    }
  }

  // ───────────── Attendees (organizer view) ─────────────

  async listAttendees(
    orgId: string,
    eventId: string,
    params: { page: number; pageSize: number; q?: string },
  ) {
    const event = await this.prisma.client.event.findFirst({
      where: { id: eventId, organizationId: orgId },
    });
    if (!event) throw new NotFoundException('Event not found');

    const where: Record<string, unknown> = { eventId };
    if (params.q) {
      where.OR = [
        { name: containsInsensitive(params.q) },
        { email: containsInsensitive(params.q) },
        { reference: containsInsensitive(params.q) },
      ];
    }

    const [total, items] = await Promise.all([
      this.prisma.client.attendee.count({ where }),
      this.prisma.client.attendee.findMany({
        where,
        include: {
          registrations: {
            include: { session: { select: { id: true, name: true, startsAt: true } } },
          },
          tickets: {
            include: {
              category: { select: { name: true, priceMinor: true } },
              orderItem: {
                include: {
                  order: {
                    select: {
                      id: true,
                      status: true,
                      currency: true,
                      totalMinor: true,
                      payments: { select: { id: true, provider: true, status: true, amountMinor: true } },
                    },
                  },
                },
              },
            },
          },
        },
        orderBy: { createdAt: 'desc' },
        skip: (params.page - 1) * params.pageSize,
        take: params.pageSize,
      }),
    ]);

    return { total, page: params.page, pageSize: params.pageSize, items };
  }

  async cancelAttendee(
    orgId: string,
    eventId: string,
    attendeeId: string,
    actorId: string,
    req: Request,
  ) {
    const attendee = await this.prisma.client.attendee.findFirst({
      where: { id: attendeeId, eventId, event: { organizationId: orgId } },
    });
    if (!attendee) throw new NotFoundException('Attendee not found');

    await this.prisma.client.$transaction([
      this.prisma.client.attendee.update({
        where: { id: attendee.id },
        data: { status: 'CANCELLED' },
      }),
      this.prisma.client.registration.deleteMany({
        where: { attendeeId: attendee.id },
      }),
    ]);

    await this.audit.log({
      organizationId: orgId,
      actorId,
      action: 'attendee.cancel',
      entity: 'Attendee',
      entityId: attendee.id,
      req,
    });

    return { ok: true };
  }

  // ───────────── Ticket Categories & Cash Collection ─────────────

  async addCategory(
    orgId: string,
    eventId: string,
    actorId: string,
    input: TicketCategoryInput,
    req: Request,
  ) {
    const event = await this.prisma.client.event.findFirst({
      where: { id: eventId, organizationId: orgId },
      include: { ticketCategories: { select: { id: true, name: true } } },
    });
    if (!event) throw new NotFoundException('Event not found');

    const normalizedName = input.name.trim().toLowerCase();
    const dup = event.ticketCategories.find(
      (c) => c.name.trim().toLowerCase() === normalizedName,
    );
    if (dup) {
      throw new ConflictException(
        `Ticket category "${dup.name}" already exists for this event. Edit the existing category to update its quantity or rate.`,
      );
    }

    const cat = await this.prisma.client.ticketCategory.create({
      data: {
        eventId,
        name: input.name.trim(),
        priceMinor: input.priceMinor,
        capacity: input.capacity,
        sold: 0,
        held: 0,
        admitCount: input.admitCount,
        maxPerOrder: input.maxPerOrder,
        audience: input.audience ?? null,
      },
    });
    await this.audit.log({
      organizationId: orgId,
      actorId,
      action: 'event.category.add',
      entity: 'TicketCategory',
      entityId: cat.id,
      data: { name: cat.name, priceMinor: cat.priceMinor, capacity: cat.capacity },
      req,
    });
    return cat;
  }

  async updateCategory(
    orgId: string,
    eventId: string,
    categoryId: string,
    actorId: string,
    input: Partial<TicketCategoryInput>,
    req: Request,
  ) {
    const cat = await this.prisma.client.ticketCategory.findFirst({
      where: { id: categoryId, eventId, event: { organizationId: orgId } },
      include: {
        event: {
          select: {
            status: true,
            endsAt: true,
            ticketCategories: { select: { id: true, name: true } },
          },
        },
      },
    });
    if (!cat) throw new NotFoundException('Ticket category not found');
    if (cat.event.status === 'COMPLETED' || cat.event.status === 'CANCELLED') {
      throw new BadRequestException('Cannot modify ticket categories after an event has ended or been cancelled');
    }

    const minAllowedCapacity = cat.sold + cat.held;
    if (input.capacity !== undefined && input.capacity < minAllowedCapacity) {
      throw new BadRequestException(
        `Quantity cannot be less than already issued/held tickets (${minAllowedCapacity}).`,
      );
    }

    if (input.name !== undefined) {
      const normalized = input.name.trim().toLowerCase();
      const dup = cat.event.ticketCategories.find(
        (other) => other.id !== cat.id && other.name.trim().toLowerCase() === normalized,
      );
      if (dup) {
        throw new ConflictException(`Another ticket category named "${dup.name}" already exists.`);
      }
    }

    const updated = await this.prisma.client.ticketCategory.update({
      where: { id: cat.id },
      data: {
        ...(input.name !== undefined ? { name: input.name.trim() } : {}),
        ...(input.priceMinor !== undefined ? { priceMinor: input.priceMinor } : {}),
        ...(input.capacity !== undefined ? { capacity: input.capacity } : {}),
        ...(input.maxPerOrder !== undefined ? { maxPerOrder: input.maxPerOrder } : {}),
        ...(input.audience !== undefined ? { audience: input.audience } : {}),
      },
    });

    await this.audit.log({
      organizationId: orgId,
      actorId,
      action: 'event.category.update',
      entity: 'TicketCategory',
      entityId: cat.id,
      data: {
        previousPriceMinor: cat.priceMinor,
        priceMinor: updated.priceMinor,
        previousCapacity: cat.capacity,
        capacity: updated.capacity,
      },
      req,
    });
    return updated;
  }

  async deleteCategory(
    orgId: string,
    eventId: string,
    categoryId: string,
    actorId: string,
    req: Request,
  ) {
    const cat = await this.prisma.client.ticketCategory.findFirst({
      where: { id: categoryId, eventId, event: { organizationId: orgId } },
      include: { _count: { select: { tickets: true } } },
    });
    if (!cat) throw new NotFoundException('Ticket category not found');
    if (cat._count.tickets > 0) {
      throw new BadRequestException('Cannot delete a ticket category that already has issued tickets');
    }
    await this.prisma.client.ticketCategory.delete({ where: { id: cat.id } });
    await this.audit.log({
      organizationId: orgId,
      actorId,
      action: 'event.category.delete',
      entity: 'TicketCategory',
      entityId: cat.id,
      req,
    });
    return { ok: true };
  }

  async markCashPaid(
    orgId: string,
    eventId: string,
    attendeeId: string,
    actorId: string,
    req: Request,
  ) {
    const attendee = await this.prisma.client.attendee.findFirst({
      where: { id: attendeeId, eventId, event: { organizationId: orgId } },
      include: {
        event: true,
        tickets: {
          include: {
            orderItem: { include: { order: { include: { payments: true } } } },
          },
        },
      },
    });
    if (!attendee) throw new NotFoundException('Attendee not found');

    const order = attendee.tickets[0]?.orderItem?.order;
    if (!order) throw new BadRequestException('No order found for this registration');

    await this.prisma.client.$transaction([
      this.prisma.client.order.update({ where: { id: order.id }, data: { status: 'PAID' } }),
      this.prisma.client.payment.updateMany({
        where: { orderId: order.id },
        data: { status: 'PAID' },
      }),
      this.prisma.client.ticket.updateMany({
        where: { attendeeId: attendee.id, status: 'PENDING_PAYMENT' },
        data: { status: 'ACTIVE' },
      }),
    ]);

    const passToken = signPassAccessToken(attendee.reference);
    const passUrl = `${env.webUrl}/pass/${attendee.reference}?t=${encodeURIComponent(passToken)}`;
    const amount = formatMoney(order.totalMinor, order.currency);
    if (attendee.email) {
      await this.queue.sendEmail({
        to: attendee.email,
        subject: `Cash payment received: ${attendee.event.title} (${attendee.reference})`,
        text: `Hello ${attendee.name},\n\nYour cash payment of ${amount} for ${attendee.event.title} has been confirmed. Your QR pass is now ACTIVE.\n\nView your QR pass: ${passUrl}`,
      });
    }
    if (attendee.mobile) {
      await this.queue.sendSms({
        to: attendee.mobile,
        body: `Evlentia: Cash payment (${amount}) received for ${attendee.event.title}. Your QR pass (${attendee.reference}) is now ACTIVE: ${passUrl}`,
      });
    }

    await this.audit.log({
      organizationId: orgId,
      actorId,
      action: 'order.cash_collected',
      entity: 'Order',
      entityId: order.id,
      data: { attendeeId: attendee.id, amountMinor: order.totalMinor, currency: order.currency },
      req,
    });

    return { ok: true, orderId: order.id, status: 'PAID' };
  }
}

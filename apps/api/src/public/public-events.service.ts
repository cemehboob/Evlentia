import crypto from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import argon2 from 'argon2';
import QRCode from 'qrcode';
import type { Request } from 'express';
import {
  formatMoney,
  formatRange,
  maskEmail,
  maskPhone,
  PUBLIC_STATUSES,
  type GuestPassSecurityMode,
  type PaymentMethod,
  type PaymentSettings,
  type RegistrationInput,
  type RegistrationSettings,
} from '@eventora/contracts';
import { containsInsensitive, Prisma } from '@eventora/db';
import { buildIcs } from '@eventora/adapters';
import { PrismaService } from '../common/prisma.service';
import { AdaptersService } from '../common/adapters.service';
import { QueueService } from '../common/queue.service';
import { AuditService } from '../common/audit.service';
import { FxService } from '../commerce/fx.service';
import { LicenseService } from '../commerce/license.service';
import {
  randomOtp,
  randomReference,
  randomToken,
  sha256,
  signMediaToken,
  signPassAccessToken,
  signPassOtpChallenge,
  signPassSessionToken,
  signQrToken,
  signToken,
  verifyPassAccessToken,
  verifyPassOtpChallenge,
  verifyPassSessionToken,
  verifyToken,
} from '../common/crypto';
import { env } from '../common/env';

@Injectable()
export class PublicEventsService {
  // Per-pass cumulative lockout tracker for CONTACT_MATCH (max 5 failed attempts per 30 min)
  private readonly contactFailures = new Map<string, { count: number; windowStart: number; lockedUntil?: number }>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly adapters: AdaptersService,
    private readonly queue: QueueService,
    private readonly audit: AuditService,
    private readonly fx: FxService,
    private readonly licenses: LicenseService,
  ) {}

  private bannerUrl(key?: string | null) {
    if (!key) return null;
    return key.startsWith('data:') ? key : `${env.apiUrl}/api/v1/media/${key}`;
  }

  async explore(params: {
    page: number;
    pageSize: number;
    q?: string;
    category?: string;
    country?: string;
    date?: string;
    sort?: string;
  }) {
    const now = new Date();
    const where: Record<string, unknown> = {
      visibility: 'PUBLIC',
      moderationStatus: 'OK',
      status: { in: PUBLIC_STATUSES },
      organization: { status: 'ACTIVE' },
    };
    if (params.category) where.category = params.category;
    if (params.country) where.country = params.country.toUpperCase();
    if (params.sort === 'family' && !params.category) {
      where.category = { in: ['COMMUNITY', 'EXHIBITION', 'EDUCATION', 'SPORTS', 'OTHER'] };
    }
    if (params.sort === 'ongoing') {
      where.startsAt = { lte: now };
      where.endsAt = { gte: now };
    } else if (params.date && /^\d{4}-\d{2}-\d{2}$/.test(params.date)) {
      const dayStart = new Date(`${params.date}T00:00:00.000Z`);
      const dayEnd = new Date(`${params.date}T23:59:59.999Z`);
      // Include upcoming events starting on that date OR multi-day ongoing events covering that date
      where.startsAt = { lte: dayEnd };
      where.endsAt = { gte: dayStart };
    }
    if (params.q) {
      where.OR = [
        { title: containsInsensitive(params.q, env.dbProvider) },
        { summary: containsInsensitive(params.q, env.dbProvider) },
        { city: containsInsensitive(params.q, env.dbProvider) },
        { venueName: containsInsensitive(params.q, env.dbProvider) },
      ];
    }

    const needMemorySort =
      params.sort === 'price_asc' ||
      params.sort === 'price_desc' ||
      params.sort === 'recommended';

    const [total, rawItems] = await Promise.all([
      this.prisma.client.event.count({ where }),
      this.prisma.client.event.findMany({
        where,
        include: {
          organization: { select: { id: true, name: true, slug: true, verificationStatus: true } },
          ticketCategories: {
            select: { priceMinor: true, capacity: true, sold: true, held: true, audience: true },
          },
          coupons: {
            where: {
              active: true,
              type: 'PERCENT',
              OR: [{ expiresAt: null }, { expiresAt: { gte: now } }],
            },
            select: { value: true },
          },
          _count: { select: { sessions: true, attendees: { where: { status: 'REGISTERED' } } } },
        },
        orderBy: [{ startsAt: 'asc' }],
        skip: needMemorySort ? 0 : (params.page - 1) * params.pageSize,
        take: needMemorySort ? 200 : params.pageSize,
      }),
    ]);

    const mapped = rawItems.map((e) => {
      const cats = e.ticketCategories ?? [];
      const minPriceMinor =
        cats.length > 0 ? Math.min(...cats.map((c) => c.priceMinor)) : 0;
      const allCatsSoldOut =
        cats.length > 0 && cats.every((c) => c.sold + c.held >= c.capacity);
      const isSoldOut = e.status === 'SOLD_OUT' || allCatsSoldOut;
      const isOngoing = e.startsAt <= now && e.endsAt >= now;
      const maxCouponPct =
        e.coupons && e.coupons.length > 0
          ? Math.max(...e.coupons.map((c) => c.value))
          : null;
      const hasSpecialDiscount = cats.some(
        (c) => c.audience === 'EARLY_BIRD' || c.audience === 'STUDENT',
      );

      return {
        id: e.id,
        title: e.title,
        slug: e.slug,
        summary: e.summary,
        category: e.category,
        status: e.status,
        timezone: e.timezone,
        currency: e.currency,
        startsAt: e.startsAt,
        endsAt: e.endsAt,
        capacity: e.capacity,
        registeredCount: e._count.attendees,
        sessionCount: e._count.sessions,
        minPriceMinor,
        isOngoing,
        isSoldOut,
        discountPercent: maxCouponPct,
        hasSpecialDiscount,
        venueName: e.venueName,
        city: e.city,
        country: e.country,
        onlineUrl: e.onlineUrl ? true : false,
        bannerUrl: this.bannerUrl(e.bannerKey),
        organization: e.organization,
      };
    });

    let finalItems = mapped;
    if (params.sort === 'price_asc') {
      finalItems = [...mapped].sort((a, b) => a.minPriceMinor - b.minPriceMinor);
    } else if (params.sort === 'price_desc') {
      finalItems = [...mapped].sort((a, b) => b.minPriceMinor - a.minPriceMinor);
    } else if (params.sort === 'recommended') {
      finalItems = [...mapped].sort(
        (a, b) =>
          b.registeredCount - a.registeredCount ||
          (b.organization.verificationStatus === 'VERIFIED' ? 1 : 0) -
            (a.organization.verificationStatus === 'VERIFIED' ? 1 : 0) ||
          a.startsAt.getTime() - b.startsAt.getTime(),
      );
    }

    if (needMemorySort) {
      const start = (params.page - 1) * params.pageSize;
      finalItems = finalItems.slice(start, start + params.pageSize);
    }

    return {
      total,
      page: params.page,
      pageSize: params.pageSize,
      items: finalItems,
    };
  }

  async activeAnnouncements() {
    const now = new Date();
    return this.prisma.client.announcement.findMany({
      where: {
        active: true,
        OR: [{ startsAt: null }, { startsAt: { lte: now } }],
        AND: [{ OR: [{ endsAt: null }, { endsAt: { gte: now } }] }],
      },
      orderBy: { createdAt: 'desc' },
      take: 5,
    });
  }

  async getSiteConfig() {
    const row = await this.prisma.client.platformSetting.findUnique({
      where: { key: 'platform' },
    });
    const raw = (row?.value ?? {}) as { heroVideoEnabled?: boolean; heroVideoUrl?: string };
    const url =
      typeof raw.heroVideoUrl === 'string' && raw.heroVideoUrl.trim()
        ? raw.heroVideoUrl.trim()
        : '/hero-bg.mp4';
    return {
      heroVideoEnabled: raw.heroVideoEnabled !== false,
      heroVideoUrl: url,
    };
  }

  private hasUnlock(slug: string, unlockToken?: string | null): boolean {
    if (!unlockToken) return false;
    const payload = verifyToken<{ slug: string; purpose: string }>(unlockToken);
    return Boolean(payload && payload.purpose === 'EVENT_UNLOCK' && payload.slug === slug);
  }

  async getBySlug(slug: string, unlockToken?: string | null) {
    const event = await this.prisma.client.event.findUnique({
      where: { slug },
      include: {
        organization: {
          select: {
            id: true,
            name: true,
            slug: true,
            status: true,
            verificationStatus: true,
            contactEmail: true,
            website: true,
          },
        },
        sessions: {
          orderBy: { position: 'asc' },
          include: { _count: { select: { registrations: true } } },
        },
        ticketCategories: {
          orderBy: { priceMinor: 'asc' },
        },
        customFields: { orderBy: { position: 'asc' } },
        _count: { select: { attendees: { where: { status: 'REGISTERED' } } } },
      },
    });

    if (
      !event ||
      event.moderationStatus !== 'OK' ||
      event.organization.status !== 'ACTIVE' ||
      !PUBLIC_STATUSES.includes(event.status)
    ) {
      throw new NotFoundException('Event not found');
    }

    if (event.visibility === 'PRIVATE') {
      throw new NotFoundException('Event not found');
    }

    if (event.visibility === 'PASSWORD' && !this.hasUnlock(slug, unlockToken)) {
      return {
        locked: true,
        slug: event.slug,
        title: event.title,
        category: event.category,
        organization: { name: event.organization.name },
      };
    }

    const address = [event.venueName, event.addressLine, event.city, event.region, event.country]
      .filter(Boolean)
      .join(', ');

    const regSettings = ((event.settings ?? {}) as { registration?: Partial<RegistrationSettings> })
      .registration;
    const paySettings = ((event.settings ?? {}) as { payment?: Partial<PaymentSettings> }).payment;

    return {
      locked: false,
      id: event.id,
      title: event.title,
      slug: event.slug,
      summary: event.summary,
      description: event.description,
      category: event.category,
      visibility: event.visibility,
      status: event.status,
      timezone: event.timezone,
      currency: event.currency,
      startsAt: event.startsAt,
      endsAt: event.endsAt,
      postponedFrom: event.postponedFrom,
      cancelledReason: event.cancelledReason,
      capacity: event.capacity,
      registeredCount: event._count.attendees,
      remainingCapacity:
        event.capacity !== null ? Math.max(0, event.capacity - event._count.attendees) : null,
      venueName: event.venueName,
      addressLine: event.addressLine,
      city: event.city,
      region: event.region,
      postalCode: event.postalCode,
      country: event.country,
      latitude: event.latitude,
      longitude: event.longitude,
      onlineUrl: event.onlineUrl,
      mapUrl: this.adapters.maps.link({
        latitude: event.latitude,
        longitude: event.longitude,
        address: address || null,
      }),
      bannerUrl: this.bannerUrl(event.bannerKey),
      gallery: Array.isArray((event.settings as { gallery?: unknown } | null)?.gallery)
        ? ((event.settings as { gallery: string[] }).gallery).map((g) =>
            g.startsWith('data:') ? g : `${env.apiUrl}/api/v1/media/${g}`,
          )
        : [],
      policies: event.policies,
      seoTitle: event.seoTitle,
      seoDescription: event.seoDescription,
      organization: event.organization,
      registrationSettings: {
        duplicateRule: regSettings?.duplicateRule ?? 'EMAIL',
        requireEmail: regSettings?.requireEmail ?? true,
        requireMobile: regSettings?.requireMobile ?? false,
        requireAccount: regSettings?.requireAccount ?? false,
        maxSessionsPerAttendee: regSettings?.maxSessionsPerAttendee ?? null,
      },
      paymentSettings: {
        allowCash: paySettings?.allowCash ?? true,
        allowOnline: paySettings?.allowOnline ?? true,
        allowBankTransfer: paySettings?.allowBankTransfer ?? true,
        cashInstructions:
          paySettings?.cashInstructions ?? 'Pay in cash at the venue desk upon arrival.',
      },
      ticketCategories: event.ticketCategories.map((c) => ({
        id: c.id,
        name: c.name,
        priceMinor: c.priceMinor,
        capacity: c.capacity,
        sold: c.sold,
        remaining: Math.max(0, c.capacity - c.sold - c.held),
        admitCount: c.admitCount,
        maxPerOrder: c.maxPerOrder,
        audience: c.audience ?? null,
      })),
      sessions: event.sessions.map((s) => ({
        id: s.id,
        name: s.name,
        startsAt: s.startsAt,
        endsAt: s.endsAt,
        capacity: s.capacity,
        registeredCount: s._count.registrations,
        remainingCapacity:
          s.capacity !== null ? Math.max(0, s.capacity - s._count.registrations) : null,
      })),
      customFields: event.customFields,
    };
  }

  async unlock(slug: string, password: string) {
    const event = await this.prisma.client.event.findUnique({ where: { slug } });
    if (!event || event.visibility !== 'PASSWORD' || !event.accessPasswordHash) {
      throw new NotFoundException('Event not found');
    }
    const ok = await argon2.verify(event.accessPasswordHash, password);
    if (!ok) throw new ForbiddenException('Incorrect event password');
    const unlockToken = signToken({ slug, purpose: 'EVENT_UNLOCK' }, 60 * 60);
    return { unlockToken };
  }

  async register(
    slug: string,
    input: RegistrationInput,
    userId: string | null,
    unlockToken: string | null,
    req: Request,
  ) {
    const flag = await this.prisma.client.featureFlag.findUnique({
      where: { key: 'registration.enabled' },
    });
    if (flag && !flag.enabled) {
      throw new ForbiddenException('Registrations are temporarily paused by the platform');
    }

    // Load event metadata first
    const event = await this.prisma.client.event.findUnique({
      where: { slug },
      include: {
        organization: true,
        ticketCategories: { orderBy: { priceMinor: 'asc' } },
        customFields: { orderBy: { position: 'asc' } },
      },
    });
    if (
      !event ||
      event.moderationStatus !== 'OK' ||
      event.organization.status !== 'ACTIVE' ||
      event.visibility === 'PRIVATE'
    ) {
      throw new NotFoundException('Event not found');
    }
    if (event.visibility === 'PASSWORD' && !this.hasUnlock(slug, unlockToken)) {
      throw new ForbiddenException('Enter the event password to register');
    }
    if (!['PUBLISHED', 'SALES_OPEN'].includes(event.status)) {
      throw new BadRequestException(
        event.status === 'SOLD_OUT'
          ? 'This event is currently sold out'
          : 'Registration is not open for this event',
      );
    }

    const regSettings = {
      duplicateRule: 'EMAIL',
      requireEmail: true,
      requireMobile: false,
      requireAccount: false,
      maxSessionsPerAttendee: null,
      ...(((event.settings ?? {}) as { registration?: Partial<RegistrationSettings> })
        .registration ?? {}),
    };

    if (regSettings.requireAccount && !userId) {
      throw new ForbiddenException('Sign in to register for this event');
    }
    if (regSettings.requireEmail && !input.email) {
      throw new BadRequestException({
        message: 'Validation failed',
        fields: { email: 'Email address is required for this event' },
      });
    }
    if (regSettings.requireMobile && !input.mobile) {
      throw new BadRequestException({
        message: 'Validation failed',
        fields: { mobile: 'Mobile number is required for this event' },
      });
    }
    if (
      regSettings.maxSessionsPerAttendee &&
      input.sessionIds.length > regSettings.maxSessionsPerAttendee
    ) {
      throw new BadRequestException(
        `You can select at most ${regSettings.maxSessionsPerAttendee} sessions`,
      );
    }

    // Validate custom fields
    const fieldErrors: Record<string, string> = {};
    const sanitizedAnswers: Record<string, unknown> = {};
    for (const f of event.customFields) {
      const val = input.answers[f.id];
      const empty =
        val === undefined ||
        val === null ||
        val === '' ||
        (Array.isArray(val) && val.length === 0) ||
        (f.type === 'CHECKBOX' && val === false);
      if (f.required && empty) {
        fieldErrors[`answers.${f.id}`] = `${f.label} is required`;
        continue;
      }
      if (!empty) {
        if (f.type === 'SELECT' && Array.isArray(f.options)) {
          if (!(f.options as string[]).includes(String(val))) {
            fieldErrors[`answers.${f.id}`] = `Choose a valid option for ${f.label}`;
            continue;
          }
        }
        if (f.type === 'MULTISELECT' && Array.isArray(f.options)) {
          const arr = Array.isArray(val) ? val : [val];
          if (arr.some((v) => !(f.options as string[]).includes(String(v)))) {
            fieldErrors[`answers.${f.id}`] = `Choose valid options for ${f.label}`;
            continue;
          }
          sanitizedAnswers[f.id] = arr;
          continue;
        }
        sanitizedAnswers[f.id] = val;
      }
    }
    if (Object.keys(fieldErrors).length > 0) {
      throw new BadRequestException({ message: 'Validation failed', fields: fieldErrors });
    }

    const paySettings = {
      allowCash: true,
      allowOnline: true,
      allowBankTransfer: true,
      cashInstructions: 'Pay in cash at the venue desk upon arrival.',
      ...(((event.settings ?? {}) as { payment?: Partial<PaymentSettings> }).payment ?? {}),
    };

    const quantity = input.quantity ?? 1;
    let selectedCategoryId: string | null = input.categoryId ?? null;
    if (!selectedCategoryId && event.ticketCategories.length > 0) {
      selectedCategoryId = event.ticketCategories[0].id;
    }

    const uniqueSessionIds = Array.from(new Set(input.sessionIds));
    const credentialId = crypto.randomUUID();
    const qrToken = signQrToken(credentialId, 1);

    // Perform capacity, category, duplicate checks, order/payment, and ticket issuing
    // inside a row-locked transaction so concurrent bookings can never oversell.
    const txResult = await this.prisma.client.$transaction(async (tx) => {
      // Lock the event row for update (cross-compatible: PostgreSQL & MySQL)
      const lockedEvents =
        env.dbProvider === 'mysql'
          ? await tx.$queryRaw<Array<{ id: string; capacity: number | null; status: string }>>`
              SELECT \`id\`, \`capacity\`, \`status\` FROM \`Event\` WHERE \`id\` = ${event.id} FOR UPDATE`
          : await tx.$queryRaw<Array<{ id: string; capacity: number | null; status: string }>>`
              SELECT "id", "capacity", "status" FROM "Event" WHERE "id" = ${event.id} FOR UPDATE`;
      const lockedEvent = lockedEvents[0];
      if (!lockedEvent || !['PUBLISHED', 'SALES_OPEN'].includes(lockedEvent.status)) {
        throw new BadRequestException('Registration is no longer open for this event');
      }

      // Resolve & lock TicketCategory (or auto-create a free General Admission category)
      let category: {
        id: string;
        name: string;
        priceMinor: number;
        capacity: number;
        sold: number;
        held: number;
        admitCount: number;
        maxPerOrder: number;
      };

      // Build multi-tier cart lines (supports buying Standard + VIP + Student together in one order)
      const requestedMap = new Map<string, number>();
      if (input.items && input.items.length > 0) {
        for (const it of input.items) {
          requestedMap.set(it.categoryId, (requestedMap.get(it.categoryId) ?? 0) + it.quantity);
        }
      } else if (selectedCategoryId) {
        requestedMap.set(selectedCategoryId, quantity);
      }

      const cartLines: { category: typeof category; quantity: number }[] = [];
      if (requestedMap.size > 0) {
        const sortedCatIds = [...requestedMap.keys()].sort();
        const lockedCats =
          env.dbProvider === 'mysql'
            ? await tx.$queryRaw<Array<typeof category>>`
                SELECT \`id\`, \`name\`, \`priceMinor\`, \`capacity\`, \`sold\`, \`held\`, \`admitCount\`, \`maxPerOrder\`
                FROM \`TicketCategory\`
                WHERE \`eventId\` = ${event.id} AND \`id\` IN (${Prisma.join(sortedCatIds)})
                ORDER BY \`id\` ASC
                FOR UPDATE`
            : await tx.$queryRaw<Array<typeof category>>`
                SELECT "id", "name", "priceMinor", "capacity", "sold", "held", "admitCount", "maxPerOrder"
                FROM "TicketCategory"
                WHERE "eventId" = ${event.id} AND "id" = ANY(${sortedCatIds}::text[])
                ORDER BY "id" ASC
                FOR UPDATE`;

        if (lockedCats.length !== sortedCatIds.length) {
          throw new BadRequestException('One or more selected ticket categories do not belong to this event');
        }
        for (const cat of lockedCats) {
          const lineQty = requestedMap.get(cat.id) ?? 1;
          if (lineQty > cat.maxPerOrder) {
            throw new BadRequestException(
              `Maximum ${cat.maxPerOrder} "${cat.name}" ticket(s) per booking`,
            );
          }
          if (cat.sold + cat.held + lineQty > cat.capacity) {
            throw new ConflictException(`Ticket category "${cat.name}" does not have enough tickets left`);
          }
          cartLines.push({ category: cat, quantity: lineQty });
        }
        category = cartLines[0].category;
      } else {
        const createdCat = await tx.ticketCategory.create({
          data: {
            eventId: event.id,
            name: 'General Admission',
            priceMinor: 0,
            capacity: lockedEvent.capacity ?? 100000,
            sold: 0,
            held: 0,
            admitCount: 1,
            maxPerOrder: 10,
          },
        });
        category = createdCat;
        cartLines.push({ category: createdCat, quantity });
      }

      const totalQuantity = cartLines.reduce((s, l) => s + l.quantity, 0);
      const totalAdmitCount = cartLines.reduce((s, l) => s + l.category.admitCount * l.quantity, 0);
      const subtotalMinor = cartLines.reduce((s, l) => s + l.category.priceMinor * l.quantity, 0);
      const passSummaryLabel =
        cartLines.length === 1
          ? cartLines[0].category.name
          : cartLines.map((l) => `${l.quantity}× ${l.category.name}`).join(' + ');
      let paymentMethod: PaymentMethod;
      if (subtotalMinor === 0) {
        paymentMethod = 'FREE';
      } else {
        if (!input.paymentMethod || input.paymentMethod === 'FREE') {
          throw new BadRequestException(
            'Choose a payment method (Cash, Online, or Bank Transfer) for paid tickets',
          );
        }
        if (input.paymentMethod === 'CASH' && !paySettings.allowCash) {
          throw new BadRequestException('Cash payment is not enabled for this event');
        }
        if (input.paymentMethod === 'ONLINE_SANDBOX' && !paySettings.allowOnline) {
          throw new BadRequestException('Online payment is not enabled for this event');
        }
        if (input.paymentMethod === 'BANK_TRANSFER' && !paySettings.allowBankTransfer) {
          throw new BadRequestException('Bank / Wallet transfer is not enabled for this event');
        }
        paymentMethod = input.paymentMethod;
      }

      // Lock requested sessions in deterministic ID order to avoid deadlocks
      const sortedIds = [...uniqueSessionIds].sort();
      const lockedSessions =
        env.dbProvider === 'mysql'
          ? await tx.$queryRaw<
              Array<{ id: string; name: string; capacity: number | null; startsAt: Date; endsAt: Date }>
            >`SELECT \`id\`, \`name\`, \`capacity\`, \`startsAt\`, \`endsAt\`
              FROM \`EventSession\`
              WHERE \`eventId\` = ${event.id} AND \`id\` IN (${Prisma.join(sortedIds)})
              ORDER BY \`id\` ASC
              FOR UPDATE`
          : await tx.$queryRaw<
              Array<{ id: string; name: string; capacity: number | null; startsAt: Date; endsAt: Date }>
            >`SELECT "id", "name", "capacity", "startsAt", "endsAt"
              FROM "EventSession"
              WHERE "eventId" = ${event.id} AND "id" = ANY(${sortedIds}::text[])
              ORDER BY "id" ASC
              FOR UPDATE`;

      if (lockedSessions.length !== uniqueSessionIds.length) {
        throw new BadRequestException('One or more selected sessions do not belong to this event');
      }

      // Duplicate rule check — warn and ask for confirmation unless user already confirmed
      if (!input.confirmDuplicate) {
        const dupRule = regSettings.duplicateRule;
        let dupWhere: Record<string, unknown> | null = null;
        if (dupRule === 'EMAIL' && input.email) {
          dupWhere = { eventId: event.id, status: 'REGISTERED', email: input.email };
        } else if (dupRule === 'MOBILE' && input.mobile) {
          dupWhere = { eventId: event.id, status: 'REGISTERED', mobile: input.mobile };
        } else if (dupRule === 'EMAIL_OR_MOBILE') {
          const or: Record<string, unknown>[] = [];
          if (input.email) or.push({ email: input.email });
          if (input.mobile) or.push({ mobile: input.mobile });
          if (or.length > 0) {
            dupWhere = { eventId: event.id, status: 'REGISTERED', OR: or };
          }
        }

        if (dupWhere) {
          const existing = await tx.attendee.findMany({
            where: dupWhere,
            select: { reference: true },
            orderBy: { createdAt: 'desc' },
          });
          if (existing.length > 0) {
            throw new ConflictException({
              code: 'ALREADY_REGISTERED_CONFIRM',
              message:
                'You are already registered for this event. Do you still want to purchase another ticket?',
              existingReference: existing[0].reference,
              existingCount: existing.length,
            });
          }
        }
      }

      // Event-level capacity check
      if (lockedEvent.capacity !== null) {
        const currentCount = await tx.attendee.count({
          where: { eventId: event.id, status: 'REGISTERED' },
        });
        if (currentCount >= lockedEvent.capacity) {
          throw new ConflictException('This event has reached its capacity');
        }
      }

      // Session-level capacity check
      for (const s of lockedSessions) {
        if (s.capacity !== null) {
          const count = await tx.registration.count({ where: { sessionId: s.id } });
          if (count >= s.capacity) {
            throw new ConflictException(`Session "${s.name}" is full`);
          }
        }
      }

      const reference = randomReference('EVR');
      const attendee = await tx.attendee.create({
        data: {
          eventId: event.id,
          userId,
          reference,
          name: input.name,
          email: input.email ?? null,
          mobile: input.mobile ?? null,
          answers: sanitizedAnswers as object,
          consentAt: new Date(),
          registrations: {
            create: lockedSessions.map((s) => ({ sessionId: s.id })),
          },
        },
        include: {
          registrations: { include: { session: true } },
        },
      });

      // Increment sold count for every ticket category in the cart
      for (const line of cartLines) {
        await tx.ticketCategory.update({
          where: { id: line.category.id },
          data: { sold: { increment: line.quantity } },
        });
      }

      const orderStatus =
        paymentMethod === 'CASH'
          ? 'PENDING_CASH'
          : paymentMethod === 'BANK_TRANSFER'
            ? 'PENDING_VERIFICATION'
            : 'PAID';
      const paymentStatus =
        paymentMethod === 'CASH'
          ? 'PENDING_CASH'
          : paymentMethod === 'BANK_TRANSFER'
            ? 'PENDING'
            : 'PAID';
      const ticketStatus =
        paymentMethod === 'CASH' || paymentMethod === 'BANK_TRANSFER'
          ? 'PENDING_PAYMENT'
          : 'ACTIVE';

      // Promo code / coupon discount
      let couponId: string | null = null;
      let discountMinor = 0;
      if (input.couponCode && subtotalMinor > 0) {
        const coupon = await tx.coupon.findFirst({
          where: { eventId: event.id, code: input.couponCode.trim().toUpperCase() },
        });
        const nowTs = new Date();
        if (
          coupon &&
          coupon.active &&
          (!coupon.startsAt || coupon.startsAt <= nowTs) &&
          (!coupon.expiresAt || coupon.expiresAt >= nowTs) &&
          (coupon.maxUses === null || coupon.used < coupon.maxUses)
        ) {
          couponId = coupon.id;
          discountMinor =
            coupon.type === 'PERCENT'
              ? Math.min(subtotalMinor, Math.round((subtotalMinor * coupon.value) / 100))
              : Math.min(subtotalMinor, coupon.value);
          await tx.coupon.update({
            where: { id: coupon.id },
            data: { used: { increment: 1 } },
          });
        }
      }

      // Consume active 10-minute hold if provided
      if (input.holdId) {
        const hold = await tx.inventoryHold.findUnique({ where: { id: input.holdId } });
        if (hold && !hold.consumedAt && !hold.releasedAt && hold.categoryId === category.id) {
          await tx.inventoryHold.update({
            where: { id: hold.id },
            data: { consumedAt: new Date() },
          });
          await tx.ticketCategory.update({
            where: { id: category.id },
            data: { held: { decrement: Math.min(hold.quantity, category.held) } },
          });
        }
      }

      const finalTotalMinor = Math.max(0, subtotalMinor - discountMinor);
      const fxSnap = await this.fx.convertToUsdMinor(finalTotalMinor, event.currency);
      const cashDeadlineMs = Math.min(
        Date.now() + 48 * 60 * 60 * 1000,
        event.startsAt.getTime(),
      );

      const order = await tx.order.create({
        data: {
          organizationId: event.organizationId,
          eventId: event.id,
          buyerId: userId,
          couponId,
          status: finalTotalMinor === 0 ? 'PAID' : orderStatus,
          currency: event.currency,
          subtotalMinor,
          discountMinor,
          taxMinor: 0,
          feeMinor: 0,
          totalMinor: finalTotalMinor,
          baseUsdMinor: fxSnap.usdMinor,
          exchangeRateUsed: fxSnap.rateFromUsd,
          cashExpiresAt: paymentMethod === 'CASH' && finalTotalMinor > 0 ? new Date(cashDeadlineMs) : null,
          idempotencyKey: `ord-${reference}`,
          items: {
            create: cartLines.map((l) => ({
              categoryId: l.category.id,
              quantity: l.quantity,
              unitPriceMinor: l.category.priceMinor,
            })),
          },
          payments: {
            create: {
              provider: finalTotalMinor === 0 ? 'FREE' : paymentMethod,
              providerRef: `${(finalTotalMinor === 0 ? 'free' : paymentMethod).toLowerCase()}-${reference}`,
              status: finalTotalMinor === 0 ? 'PAID' : paymentStatus,
              amountMinor: finalTotalMinor,
            },
          },
        },
        include: { items: true, payments: true },
      });

      await tx.consentRecord.create({
        data: {
          userId,
          attendeeId: attendee.id,
          purpose: 'REGISTRATION',
          policyVersion: 'v1',
          ipAddress: req.ip ?? null,
          userAgent: req.headers['user-agent']?.slice(0, 250) ?? null,
        },
      });

      // Issue separate tickets per category (different categories like Standard & VIP NEVER merge).
      // Within the same category, honor organizer's ticketIssuanceMode:
      //   - INDIVIDUAL (default): 1 QR ticket per unit purchased
      //   - COLLECTIVE_PER_CATEGORY: 1 group QR ticket per category with admits = admitCount * qty
      const issuanceMode = regSettings.ticketIssuanceMode ?? 'INDIVIDUAL';
      let runningTicketSeq = await tx.ticket.count({ where: { eventId: event.id } });
      const issuedTickets: {
        ticket: { id: string; serial: string; admitCount: number; status: string };
        categoryName: string;
        qrToken: string;
      }[] = [];

      for (let idx = 0; idx < cartLines.length; idx += 1) {
        const line = cartLines[idx];
        const orderItem = order.items[idx] ?? order.items[0];
        const prefix = line.category.name
          .replace(/[^A-Za-z0-9]/g, '')
          .toUpperCase()
          .slice(0, 3)
          .padEnd(2, 'X');

        const ticketsToCreate = issuanceMode === 'COLLECTIVE_PER_CATEGORY' ? 1 : line.quantity;
        const admitPerTicket =
          issuanceMode === 'COLLECTIVE_PER_CATEGORY'
            ? line.category.admitCount * line.quantity
            : line.category.admitCount;

        for (let t = 0; t < ticketsToCreate; t += 1) {
          runningTicketSeq += 1;
          const serial = `${prefix}-${String(runningTicketSeq).padStart(4, '0')}`;
          const credId = crypto.randomUUID();
          const tok = signQrToken(credId, 1);
          const createdTicket = await tx.ticket.create({
            data: {
              eventId: event.id,
              categoryId: line.category.id,
              attendeeId: attendee.id,
              orderItemId: orderItem.id,
              serial,
              admitCount: admitPerTicket,
              reentryPolicy: 'NONE',
              mode: 'STATIC',
              status: ticketStatus,
            },
          });
          await tx.ticketCredential.create({
            data: {
              id: credId,
              ticketId: createdTicket.id,
              tokenHash: sha256(tok),
              version: 1,
            },
          });
          issuedTickets.push({
            ticket: createdTicket,
            categoryName: line.category.name,
            qrToken: tok,
          });
        }
      }

      // Auto-mark event SOLD_OUT if capacity just reached
      if (lockedEvent.capacity !== null) {
        const nextCount = await tx.attendee.count({
          where: { eventId: event.id, status: 'REGISTERED' },
        });
        if (nextCount >= lockedEvent.capacity && lockedEvent.status === 'SALES_OPEN') {
          await tx.event.update({ where: { id: event.id }, data: { status: 'SOLD_OUT' } });
        }
      }

      return {
        attendee,
        order,
        ticket: issuedTickets[0].ticket,
        issuedTickets,
        category: { ...category, name: issuedTickets[0].categoryName },
        totalQuantity,
        paymentMethod,
        paymentStatus,
      };
    }, { maxWait: 10_000, timeout: 20_000 });

    const {
      attendee: result,
      order,
      ticket,
      issuedTickets,
      category,
      totalQuantity,
      paymentMethod,
      paymentStatus,
    } = txResult;

    const awaitingPaymentProof = paymentMethod === 'BANK_TRANSFER' && order.totalMinor > 0;

    // Enforce organizer ticket-count license quota (controlled by Admin).
    // For BANK_TRANSFER orders, credits are consumed atomically when the organizer approves the payment slip.
    if (!awaitingPaymentProof) {
      await this.licenses.consumeTicketsForCheckout(
        event.organizationId,
        totalQuantity,
        order.totalMinor === 0,
        result.reference,
      );
    }

    const passToken = signPassAccessToken(result.reference);
    const passUrl = `${env.webUrl}/pass/${result.reference}?t=${encodeURIComponent(passToken)}`;

    if (awaitingPaymentProof) {
      const amountDisplay = formatMoney(order.totalMinor, order.currency);
      if (result.email) {
        await this.queue.sendEmail({
          to: result.email,
          subject: `Booking Pending Payment Proof: ${event.title} (${result.reference})`,
          text: [
            `Hello ${result.name},`,
            '',
            `Your booking for ${event.title} has been created and is awaiting your payment slip.`,
            `Booking Reference: ${result.reference}`,
            `Amount Due: ${amountDisplay}`,
            `When: ${formatRange(event.startsAt, event.endsAt, event.timezone)}`,
            '',
            'Please upload your bank/wallet transfer slip on the booking page.',
            'Your QR tickets will be issued and emailed as soon as the organizer verifies and approves your payment.',
          ].join('\n'),
        });
      }

      await this.audit.log({
        organizationId: event.organizationId,
        actorId: userId,
        action: 'attendee.register.pending_verification',
        entity: 'Attendee',
        entityId: result.id,
        data: {
          eventId: event.id,
          reference: result.reference,
          paymentMethod,
          totalMinor: order.totalMinor,
        },
        req,
      });

      return {
        reference: result.reference,
        attendeeId: result.id,
        name: result.name,
        email: result.email,
        mobile: result.mobile,
        awaitingPaymentProof: true,
        orderStatus: 'PENDING_VERIFICATION',
        pass: {
          ticketId: ticket.id,
          serial: ticket.serial,
          categoryName: category.name,
          admitCount: ticket.admitCount,
          ticketStatus: ticket.status,
          paymentMethod,
          paymentStatus,
          totalMinor: order.totalMinor,
          currency: order.currency,
          cashInstructions: null,
          qrImageUrl: null,
          qrDataUrl: null,
          passUrl,
          passToken,
        },
        passes: issuedTickets.map((item) => ({
          ticketId: item.ticket.id,
          serial: item.ticket.serial,
          categoryName: item.categoryName,
          admitCount: item.ticket.admitCount,
          ticketStatus: item.ticket.status,
          paymentMethod,
          paymentStatus,
          totalMinor: order.totalMinor,
          currency: order.currency,
          cashInstructions: null,
          qrImageUrl: null,
          qrDataUrl: null,
          passUrl,
        })),
        event: {
          id: event.id,
          title: event.title,
          slug: event.slug,
          timezone: event.timezone,
          startsAt: event.startsAt,
          endsAt: event.endsAt,
          venueName: event.venueName,
          onlineUrl: event.onlineUrl,
        },
        sessions: result.registrations.map((r) => ({
          id: r.session.id,
          name: r.session.name,
          startsAt: r.session.startsAt,
          endsAt: r.session.endsAt,
        })),
      };
    }

    // Generate QR PNG image for EVERY issued ticket
    const passPayloads = await Promise.all(
      issuedTickets.map(async (item) => {
        const png = await QRCode.toBuffer(item.qrToken, {
          type: 'png',
          width: 420,
          margin: 2,
          color: { dark: '#0B2472', light: '#FFFFFF' },
        });
        const key = `passes/${event.id}/${item.ticket.id}.png`;
        await this.adapters.storage.put(key, png, 'image/png').catch(() => {});
        const dataUrl = `data:image/png;base64,${png.toString('base64')}`;
        const imageUrl =
          process.env.VERCEL === '1'
            ? dataUrl
            : `${env.apiUrl}/api/v1/media/${key}?sig=${encodeURIComponent(signMediaToken(key))}`;
        return {
          ticketId: item.ticket.id,
          serial: item.ticket.serial,
          categoryName: item.categoryName,
          admitCount: item.ticket.admitCount,
          ticketStatus: item.ticket.status,
          paymentMethod,
          paymentStatus,
          totalMinor: order.totalMinor,
          currency: order.currency,
          cashInstructions: paymentMethod === 'CASH' ? paySettings.cashInstructions : null,
          qrDataUrl: dataUrl,
          qrImageUrl: imageUrl,
          passUrl,
          pngBuffer: png,
        };
      }),
    );

    const primaryPass = passPayloads[0];
    const qrDataUrl = primaryPass.qrDataUrl;
    const qrImageUrl = primaryPass.qrImageUrl;

    const amountDisplay =
      order.totalMinor > 0 ? formatMoney(order.totalMinor, order.currency) : 'FREE';
    const paymentLine =
      paymentMethod === 'CASH'
        ? `Payment: ${amountDisplay} — CASH DUE AT VENUE (${paySettings.cashInstructions})`
        : paymentMethod === 'ONLINE_SANDBOX'
          ? `Payment: ${amountDisplay} — PAID (Online Sandbox)`
          : 'Payment: FREE';

    // Send confirmation email with ALL QR Pass PNGs and .ics calendar invite
    if (result.email) {
      const ics = buildIcs(
        result.registrations.map((r) => ({
          uid: `${result.reference}-${r.sessionId}@evlentia`,
          title: `${event.title} — ${r.session.name}`,
          start: r.session.startsAt,
          end: r.session.endsAt,
          location: event.venueName ?? event.onlineUrl ?? undefined,
          url: `${env.webUrl}/e/${event.slug}`,
          organizerName: event.organization.name,
        })),
      );
      const ticketSummaryLines = passPayloads.map(
        (p) => `  • ${p.serial} — ${p.categoryName} (Admits ${p.admitCount})`,
      );
      await this.queue.sendEmail({
        to: result.email,
        subject:
          passPayloads.length > 1
            ? `Your ${passPayloads.length} QR Passes: ${event.title} (${result.reference})`
            : `Your QR Pass: ${event.title} (${ticket.serial})`,
        text: [
          `Hello ${result.name},`,
          '',
          passPayloads.length > 1
            ? `Your ${passPayloads.length} separate passes for ${event.title} are ready:`
            : `Your pass for ${event.title} is ready:`,
          ...ticketSummaryLines,
          `Reference: ${result.reference}`,
          paymentLine,
          `When: ${formatRange(event.startsAt, event.endsAt, event.timezone)}`,
          event.venueName ? `Where: ${event.venueName}` : '',
          `Sessions: ${result.registrations.map((r) => r.session.name).join(', ')}`,
          '',
          `Open all your digital QR passes anytime: ${passUrl}`,
          '',
          'Each QR pass image (PNG) and calendar invite (.ics) are attached to this email.',
        ]
          .filter(Boolean)
          .join('\n'),
        attachments: [
          ...passPayloads.map((p) => ({
            filename: `pass-${p.serial}.png`,
            contentType: 'image/png',
            content: p.pngBuffer.toString('base64'),
          })),
          {
            filename: `${event.slug}.ics`,
            contentType: 'text/calendar; charset=utf-8',
            content: Buffer.from(ics, 'utf8').toString('base64'),
          },
        ],
      });
    }

    // Send pass link & serial to mobile via SMS adapter
    if (result.mobile) {
      await this.queue.sendSms({
        to: result.mobile,
        body: `Evlentia Pass (${ticket.serial}) for ${event.title}. ${
          paymentMethod === 'CASH' ? `Cash due: ${amountDisplay}. ` : ''
        }Open your QR pass: ${passUrl}`,
      });
    }

    await this.audit.log({
      organizationId: event.organizationId,
      actorId: userId,
      action: 'attendee.register',
      entity: 'Attendee',
      entityId: result.id,
      data: {
        eventId: event.id,
        reference: result.reference,
        serial: ticket.serial,
        paymentMethod,
        totalMinor: order.totalMinor,
        sessions: uniqueSessionIds.length,
      },
      req,
    });

    return {
      reference: result.reference,
      attendeeId: result.id,
      name: result.name,
      email: result.email,
      mobile: result.mobile,
      pass: {
        ticketId: ticket.id,
        serial: ticket.serial,
        categoryName: category.name,
        admitCount: ticket.admitCount,
        ticketStatus: ticket.status,
        paymentMethod,
        paymentStatus,
        totalMinor: order.totalMinor,
        currency: order.currency,
        cashInstructions: paymentMethod === 'CASH' ? paySettings.cashInstructions : null,
        qrImageUrl,
        qrDataUrl,
        passUrl,
        passToken,
      },
      passes: passPayloads.map(({ pngBuffer: _png, ...rest }) => rest),
      event: {
        id: event.id,
        title: event.title,
        slug: event.slug,
        timezone: event.timezone,
        startsAt: event.startsAt,
        endsAt: event.endsAt,
        venueName: event.venueName,
        onlineUrl: event.onlineUrl,
      },
      sessions: result.registrations.map((r) => ({
        id: r.session.id,
        name: r.session.name,
        startsAt: r.session.startsAt,
        endsAt: r.session.endsAt,
      })),
    };
  }

  private async getGuestPassSecurityConfig(): Promise<{
    mode: GuestPassSecurityMode;
    maskPii: boolean;
  }> {
    const row = await this.prisma.client.platformSetting.findUnique({ where: { key: 'platform' } });
    const val = (row?.value ?? {}) as {
      guestPassSecurityMode?: GuestPassSecurityMode;
      maskGuestPiiOnPass?: boolean;
    };
    const mode: GuestPassSecurityMode =
      val.guestPassSecurityMode === 'OTP_REQUIRED' ||
      val.guestPassSecurityMode === 'CONTACT_MATCH' ||
      val.guestPassSecurityMode === 'SIGNED_LINK_OTP'
        ? val.guestPassSecurityMode
        : 'SIGNED_LINK_OTP';
    const maskPii = val.maskGuestPiiOnPass !== false;
    return { mode, maskPii };
  }

  private normalizeDigits(v: string): string {
    return v.replace(/\D/g, '');
  }

  private contactMatches(
    contact: string,
    attendee: { email: string | null; mobile: string | null },
  ): boolean {
    const trimmed = contact.trim();
    if (!trimmed) return false;
    if (attendee.email && trimmed.toLowerCase() === attendee.email.toLowerCase()) {
      return true;
    }
    if (attendee.mobile) {
      const inputDigits = this.normalizeDigits(trimmed);
      const storedDigits = this.normalizeDigits(attendee.mobile);
      if (inputDigits.length >= 4 && storedDigits.length >= 4) {
        if (inputDigits === storedDigits) return true;
        if (inputDigits.length === 4 && storedDigits.endsWith(inputDigits)) return true;
      }
    }
    return false;
  }

  async getPassByReference(
    reference: string,
    authOptions: {
      userId?: string | null;
      platformRole?: string | null;
      accessToken?: string | null;
      sessionToken?: string | null;
    } = {},
  ) {
    const attendee = await this.prisma.client.attendee.findUnique({
      where: { reference },
      include: {
        event: {
          include: {
            organization: { select: { name: true, verificationStatus: true, logoKey: true } },
          },
        },
        registrations: {
          include: { session: { select: { id: true, name: true, startsAt: true, endsAt: true } } },
        },
        tickets: {
          include: {
            category: { select: { name: true, priceMinor: true } },
            orderItem: {
              include: {
                order: {
                  include: { payments: true },
                },
              },
            },
          },
        },
      },
    });
    if (!attendee) throw new NotFoundException('Pass not found');

    const secCfg = await this.getGuestPassSecurityConfig();
    const ticket = attendee.tickets[0] ?? null;
    const order = ticket?.orderItem?.order ?? null;
    const payment = order?.payments[0] ?? null;

    // Disallow weak CONTACT_MATCH on paid, private, password, or invitation-only events
    const isPaidOrRestricted =
      (order?.totalMinor ?? 0) > 0 ||
      (ticket?.category.priceMinor ?? 0) > 0 ||
      ['PRIVATE', 'INVITATION_ONLY', 'PASSWORD'].includes(attendee.event.visibility);
    const effectiveMode: GuestPassSecurityMode =
      secCfg.mode === 'CONTACT_MATCH' && isPaidOrRestricted ? 'OTP_REQUIRED' : secCfg.mode;

    // 1. Check privileged / authenticated account ownership (owner, org staff, super admin)
    let isPrivileged = false;
    if (authOptions.userId) {
      if (
        authOptions.platformRole === 'SUPER_ADMIN' ||
        (attendee.userId && attendee.userId === authOptions.userId)
      ) {
        isPrivileged = true;
      } else {
        const membership = await this.prisma.client.membership.findUnique({
          where: {
            organizationId_userId: {
              organizationId: attendee.event.organizationId,
              userId: authOptions.userId,
            },
          },
        });
        if (membership) isPrivileged = true;
      }
    }

    // 2. Check verified guest session cookie (valid across all 3 modes)
    const hasVerifiedSession = Boolean(
      authOptions.sessionToken && verifyPassSessionToken(authOptions.sessionToken, reference),
    );

    // 3. Check signed secret link token (only allowed in SIGNED_LINK_OTP mode)
    const hasSignedLink = Boolean(
      effectiveMode === 'SIGNED_LINK_OTP' &&
        authOptions.accessToken &&
        verifyPassAccessToken(authOptions.accessToken, reference),
    );

    if (!isPrivileged && !hasVerifiedSession && !hasSignedLink) {
      const lockRec = this.contactFailures.get(reference);
      const contactLocked = Boolean(lockRec?.lockedUntil && lockRec.lockedUntil > Date.now());
      throw new ForbiddenException({
        code: 'PASS_VERIFICATION_REQUIRED',
        message: 'Verification is required to view this pass.',
        securityMode: contactLocked ? 'OTP_REQUIRED' : effectiveMode,
        hasEmail: Boolean(attendee.email),
        hasMobile: Boolean(attendee.mobile),
        maskedEmail: attendee.email ? maskEmail(attendee.email) : null,
        maskedMobile: attendee.mobile ? maskPhone(attendee.mobile) : null,
      });
    }

    const qrKey = ticket ? `passes/${attendee.eventId}/${ticket.id}.png` : null;
    const paySettings = ((attendee.event.settings ?? {}) as { payment?: Partial<PaymentSettings> })
      .payment;
    const shouldMaskPii = secCfg.maskPii && !isPrivileged;

    return {
      reference: attendee.reference,
      name: attendee.name,
      email: shouldMaskPii && attendee.email ? maskEmail(attendee.email) : attendee.email,
      mobile: shouldMaskPii && attendee.mobile ? maskPhone(attendee.mobile) : attendee.mobile,
      status: attendee.status,
      createdAt: attendee.createdAt,
      securityMode: effectiveMode,
      event: {
        id: attendee.event.id,
        title: attendee.event.title,
        slug: attendee.event.slug,
        timezone: attendee.event.timezone,
        currency: attendee.event.currency,
        startsAt: attendee.event.startsAt,
        endsAt: attendee.event.endsAt,
        venueName: attendee.event.venueName,
        city: attendee.event.city,
        country: attendee.event.country,
        onlineUrl: attendee.event.onlineUrl,
        organization: {
          name: attendee.event.organization.name,
          verificationStatus: attendee.event.organization.verificationStatus,
          logoUrl: attendee.event.organization.logoKey
            ? attendee.event.organization.logoKey.startsWith('data:')
              ? attendee.event.organization.logoKey
              : `${env.apiUrl}/api/v1/media/${attendee.event.organization.logoKey}`
            : null,
        },
      },
      sessions: attendee.registrations.map((r) => r.session),
      orderStatus: order?.status ?? null,
      pass: ticket
        ? {
            ticketId: ticket.id,
            serial: ticket.serial,
            categoryName: ticket.category.name,
            admitCount: ticket.admitCount,
            ticketStatus: ticket.status,
            paymentMethod: payment?.provider ?? 'FREE',
            paymentStatus: payment?.status ?? 'PAID',
            totalMinor: order?.totalMinor ?? 0,
            currency: order?.currency ?? attendee.event.currency,
            cashInstructions:
              payment?.provider === 'CASH'
                ? (paySettings?.cashInstructions ?? 'Pay in cash at the venue desk upon arrival.')
                : null,
            qrImageUrl:
              order?.status === 'PENDING_VERIFICATION'
                ? null
                : qrKey
                  ? `${env.apiUrl}/api/v1/media/${qrKey}?sig=${encodeURIComponent(signMediaToken(qrKey))}`
                  : null,
          }
        : null,
      passes: await Promise.all(
        attendee.tickets.map(async (t) => {
          if (order?.status === 'PENDING_VERIFICATION') {
            return {
              ticketId: t.id,
              serial: t.serial,
              categoryName: t.category.name,
              admitCount: t.admitCount,
              ticketStatus: t.status,
              paymentMethod: payment?.provider ?? 'BANK_TRANSFER',
              paymentStatus: payment?.status ?? 'PENDING',
              totalMinor: order?.totalMinor ?? 0,
              currency: order?.currency ?? attendee.event.currency,
              cashInstructions: null,
              qrImageUrl: null,
            };
          }
          const tQrKey = `passes/${attendee.eventId}/${t.id}.png`;
          let tQrUrl = `${env.apiUrl}/api/v1/media/${tQrKey}?sig=${encodeURIComponent(signMediaToken(tQrKey))}`;
          // On Vercel serverless, regenerate inline QR data URL from the ticket's active credential
          // so QR codes never 404 across ephemeral containers
          if (process.env.VERCEL === '1') {
            const activeCred = await this.prisma.client.ticketCredential.findFirst({
              where: { ticketId: t.id, revokedAt: null },
              orderBy: { version: 'desc' },
            });
            if (activeCred) {
              const tok = signQrToken(activeCred.id, activeCred.version);
              const png = await QRCode.toBuffer(tok, {
                type: 'png',
                width: 420,
                margin: 2,
                color: { dark: '#0B2472', light: '#FFFFFF' },
              });
              tQrUrl = `data:image/png;base64,${png.toString('base64')}`;
            }
          }
          return {
            ticketId: t.id,
            serial: t.serial,
            categoryName: t.category.name,
            admitCount: t.admitCount,
            ticketStatus: t.status,
            paymentMethod: payment?.provider ?? 'FREE',
            paymentStatus: payment?.status ?? 'PAID',
            totalMinor: order?.totalMinor ?? 0,
            currency: order?.currency ?? attendee.event.currency,
            cashInstructions:
              payment?.provider === 'CASH'
                ? (paySettings?.cashInstructions ?? 'Pay in cash at the venue desk upon arrival.')
                : null,
            qrImageUrl: tQrUrl,
          };
        }),
      ),
    };
  }

  async requestPassOtp(
    reference: string,
    input: { channel?: 'email' | 'sms'; contact?: string },
  ) {
    const attendee = await this.prisma.client.attendee.findUnique({
      where: { reference },
      include: { event: { select: { title: true } } },
    });
    if (!attendee) throw new NotFoundException('Pass not found');

    if (input.contact && !this.contactMatches(input.contact, attendee)) {
      throw new ForbiddenException('Email or mobile number does not match this registration');
    }

    const preferSms = input.channel === 'sms' && Boolean(attendee.mobile);
    const channel: 'email' | 'sms' = preferSms
      ? 'sms'
      : attendee.email
        ? 'email'
        : attendee.mobile
          ? 'sms'
          : (() => {
              throw new BadRequestException('No email or mobile number is on file for this pass');
            })();

    const target = channel === 'email' ? attendee.email! : attendee.mobile!;
    const code = randomOtp();
    const challengeToken = signPassOtpChallenge({
      scope: 'pass',
      ref: reference,
      target,
      otpHash: sha256(code),
    });

    if (channel === 'email') {
      await this.queue.sendEmail({
        to: target,
        subject: `Your Evlentia pass verification code (${reference})`,
        text: `Use this 6-digit code to view your Evlentia pass for ${attendee.event.title}: ${code}\n\nThis code expires in 15 minutes. If you did not request it, you can ignore this email.`,
      });
    } else {
      await this.queue.sendSms({
        to: target,
        body: `Evlentia pass code for ${reference}: ${code}. Expires in 15 minutes.`,
      });
    }

    return {
      ok: true,
      challengeToken,
      channel,
      maskedTarget: channel === 'email' ? maskEmail(target) : maskPhone(target),
    };
  }

  async verifyPassOtp(reference: string, input: { challengeToken: string; code: string }) {
    const challenge = verifyPassOtpChallenge(input.challengeToken);
    if (!challenge || challenge.scope !== 'pass' || challenge.ref !== reference) {
      throw new BadRequestException('Verification session expired. Request a new code.');
    }
    const cleanCode = input.code.replace(/\s+/g, '');
    if (sha256(cleanCode) !== challenge.otpHash) {
      throw new ForbiddenException('Invalid verification code');
    }
    const passSessionToken = signPassSessionToken(reference);
    return { ok: true, passSessionToken };
  }

  async verifyPassContact(reference: string, input: { contact: string }) {
    const secCfg = await this.getGuestPassSecurityConfig();
    if (secCfg.mode !== 'CONTACT_MATCH') {
      throw new ForbiddenException('This event requires OTP or signed-link verification');
    }

    const now = Date.now();
    const existingLock = this.contactFailures.get(reference);
    if (existingLock?.lockedUntil && existingLock.lockedUntil > now) {
      throw new ForbiddenException(
        'Too many failed attempts for this pass. Verify using a 6-digit OTP code instead.',
      );
    }

    const attendee = await this.prisma.client.attendee.findUnique({
      where: { reference },
      include: {
        event: { select: { organizationId: true, visibility: true } },
        tickets: {
          include: {
            category: { select: { priceMinor: true } },
            orderItem: { include: { order: { select: { totalMinor: true } } } },
          },
          take: 1,
        },
      },
    });
    if (!attendee) throw new NotFoundException('Pass not found');

    const ticket = attendee.tickets[0];
    const isPaidOrRestricted =
      (ticket?.orderItem?.order?.totalMinor ?? 0) > 0 ||
      (ticket?.category.priceMinor ?? 0) > 0 ||
      ['PRIVATE', 'INVITATION_ONLY', 'PASSWORD'].includes(attendee.event.visibility);
    if (isPaidOrRestricted) {
      throw new ForbiddenException(
        'Contact match is disabled for paid, private, or invitation-only events. Please verify with a 6-digit OTP code.',
      );
    }

    if (!this.contactMatches(input.contact, attendee)) {
      const windowMs = 30 * 60 * 1000;
      const rec =
        existingLock && now - existingLock.windowStart < windowMs
          ? { ...existingLock, count: existingLock.count + 1 }
          : { count: 1, windowStart: now };
      if (rec.count >= 5) {
        rec.lockedUntil = now + windowMs;
        await this.audit.log({
          organizationId: attendee.event.organizationId,
          actorId: null,
          action: 'security.pass_contact_lockout',
          entity: 'Attendee',
          entityId: attendee.id,
          data: { reference, attempts: rec.count },
        });
      }
      this.contactFailures.set(reference, rec);
      throw new ForbiddenException('Email or mobile number does not match this registration');
    }

    this.contactFailures.delete(reference);
    const passSessionToken = signPassSessionToken(reference);
    return { ok: true, passSessionToken };
  }

  async requestPassLookupOtp(input: { contact: string }) {
    const raw = input.contact.trim();
    if (!raw || raw.length < 4) {
      throw new BadRequestException('Enter your registered email address or mobile number');
    }

    const isEmail = raw.includes('@');
    const normalizedEmail = isEmail ? raw.toLowerCase() : null;
    const digits = !isEmail ? this.normalizeDigits(raw) : '';

    const matching = isEmail
      ? await this.prisma.client.attendee.findFirst({
          where: { email: { equals: normalizedEmail!, mode: 'insensitive' } },
          select: { email: true, mobile: true },
        })
      : await this.prisma.client.attendee.findFirst({
          where: { mobile: { contains: digits.slice(-7) } },
          select: { email: true, mobile: true },
        });

    if (!matching) {
      return {
        ok: true,
        challengeToken: null,
        channel: isEmail ? 'email' : 'sms',
        maskedTarget: isEmail ? maskEmail(raw) : maskPhone(raw),
      };
    }

    const channel: 'email' | 'sms' = isEmail ? 'email' : 'sms';
    const target = isEmail ? matching.email! : matching.mobile!;
    const code = randomOtp();
    const challengeToken = signPassOtpChallenge({
      scope: 'lookup',
      target,
      otpHash: sha256(code),
    });

    if (channel === 'email') {
      await this.queue.sendEmail({
        to: target,
        subject: 'Your Evlentia ticket lookup code',
        text: `Use this 6-digit code to view your Evlentia tickets: ${code}\n\nThis code expires in 15 minutes.`,
      });
    } else {
      await this.queue.sendSms({
        to: target,
        body: `Your Evlentia ticket lookup code is ${code}. It expires in 15 minutes.`,
      });
    }

    return {
      ok: true,
      challengeToken,
      channel,
      maskedTarget: channel === 'email' ? maskEmail(target) : maskPhone(target),
    };
  }

  async verifyPassLookupOtp(input: { challengeToken: string; code: string }) {
    const challenge = verifyPassOtpChallenge(input.challengeToken);
    if (!challenge || challenge.scope !== 'lookup') {
      throw new BadRequestException('Verification session expired. Request a new code.');
    }
    const cleanCode = input.code.replace(/\s+/g, '');
    if (sha256(cleanCode) !== challenge.otpHash) {
      throw new ForbiddenException('Invalid verification code');
    }

    const isEmail = challenge.target.includes('@');
    const targetDigits = !isEmail ? this.normalizeDigits(challenge.target) : '';
    const rows = await this.prisma.client.attendee.findMany({
      where: isEmail
        ? { email: { equals: challenge.target, mode: 'insensitive' } }
        : targetDigits.length >= 7
          ? { mobile: { contains: targetDigits.slice(-7) } }
          : { mobile: challenge.target },
      include: {
        event: {
          select: {
            id: true,
            title: true,
            slug: true,
            timezone: true,
            startsAt: true,
            endsAt: true,
            venueName: true,
            city: true,
            organization: { select: { name: true } },
          },
        },
        tickets: {
          include: {
            category: { select: { name: true } },
            orderItem: {
              include: {
                order: {
                  include: {
                    payments: true,
                  },
                },
              },
            },
          },
        },
      },
      orderBy: { createdAt: 'desc' },
      take: 50,
    });

    const orderIds = rows
      .map((r) => r.tickets[0]?.orderItem?.order?.id)
      .filter((id): id is string => Boolean(id));
    const proofs = orderIds.length
      ? await this.prisma.client.paymentProof.findMany({
          where: { orderId: { in: orderIds } },
          orderBy: { createdAt: 'desc' },
        })
      : [];
    const latestProofByOrder = new Map<string, (typeof proofs)[number]>();
    for (const p of proofs) {
      if (p.orderId && !latestProofByOrder.has(p.orderId)) {
        latestProofByOrder.set(p.orderId, p);
      }
    }

    return {
      ok: true,
      items: rows.map((r) => {
        const ticket = r.tickets[0] ?? null;
        const order = ticket?.orderItem?.order ?? null;
        const payment = order?.payments[0] ?? null;
        const latestProof = order ? (latestProofByOrder.get(order.id) ?? null) : null;
        const passToken = signPassAccessToken(r.reference);
        const passSessionToken = signPassSessionToken(r.reference);

        const isRejected =
          latestProof?.status === 'REJECTED' ||
          payment?.status === 'REJECTED' ||
          payment?.status === 'FAILED' ||
          r.status === 'CANCELLED' ||
          ticket?.status === 'CANCELLED' ||
          ticket?.status === 'REVOKED';
        const isPending =
          !isRejected &&
          (order?.status === 'PENDING_VERIFICATION' ||
            order?.status === 'PENDING_CASH' ||
            ticket?.status === 'PENDING_PAYMENT' ||
            payment?.status === 'PENDING' ||
            payment?.status === 'PENDING_CASH' ||
            ['UPLOADED', 'AI_RUNNING', 'PENDING_REVIEW', 'NEEDS_INFO'].includes(
              latestProof?.status ?? '',
            ));
        const summaryStatus: 'ACCEPTED' | 'PENDING' | 'REJECTED' = isRejected
          ? 'REJECTED'
          : isPending
            ? 'PENDING'
            : 'ACCEPTED';

        return {
          reference: r.reference,
          name: r.name,
          status: r.status,
          summaryStatus,
          orderStatus: order?.status ?? null,
          createdAt: r.createdAt,
          passToken,
          passSessionToken,
          passUrl: `${env.webUrl}/pass/${r.reference}?t=${encodeURIComponent(passToken)}`,
          event: r.event,
          paymentProof: latestProof
            ? {
                status: latestProof.status,
                matchResult: latestProof.matchResult,
                enteredReference: latestProof.enteredReference,
                reviewNote: latestProof.reviewNote ?? null,
                reviewedAt: latestProof.reviewedAt ?? null,
              }
            : null,
          pass: ticket
            ? {
                serial: ticket.serial,
                categoryName: ticket.category.name,
                ticketStatus: isRejected && latestProof?.status === 'REJECTED' ? 'REJECTED' : ticket.status,
                paymentMethod: payment?.provider ?? 'FREE',
                paymentStatus:
                  latestProof?.status === 'REJECTED'
                    ? 'REJECTED'
                    : (payment?.status ?? 'PAID'),
                totalMinor: order?.totalMinor ?? 0,
                currency: order?.currency ?? 'USD',
              }
            : null,
        };
      }),
    };
  }

  async reportEvent(
    slug: string,
    input: { reason: string; details?: string | null; email?: string | null },
    reporterId: string | null,
    req: Request,
  ) {
    const event = await this.prisma.client.event.findUnique({ where: { slug } });
    if (!event) throw new NotFoundException('Event not found');

    const report = await this.prisma.client.moderationReport.create({
      data: {
        eventId: event.id,
        reporterId,
        email: input.email ?? null,
        reason: input.reason,
        details: input.details ?? null,
      },
    });
    await this.audit.log({
      organizationId: event.organizationId,
      actorId: reporterId,
      action: 'event.report',
      entity: 'ModerationReport',
      entityId: report.id,
      data: { reason: input.reason },
      req,
    });
    return { id: report.id, ok: true };
  }

  async myRegistrations(userId: string) {
    const rows = await this.prisma.client.attendee.findMany({
      where: { userId },
      include: {
        event: {
          select: {
            id: true,
            title: true,
            slug: true,
            status: true,
            timezone: true,
            startsAt: true,
            endsAt: true,
            venueName: true,
            city: true,
            country: true,
            onlineUrl: true,
            bannerKey: true,
            organization: { select: { name: true } },
          },
        },
        registrations: {
          include: { session: { select: { id: true, name: true, startsAt: true, endsAt: true } } },
        },
        tickets: {
          include: {
            category: { select: { name: true } },
            orderItem: { include: { order: { include: { payments: true } } } },
          },
        },
      },
      orderBy: { createdAt: 'desc' },
    });

    return rows.map((r) => {
      const ticket = r.tickets[0] ?? null;
      const order = ticket?.orderItem?.order ?? null;
      const payment = order?.payments[0] ?? null;
      return {
        id: r.id,
        reference: r.reference,
        name: r.name,
        email: r.email,
        status: r.status,
        createdAt: r.createdAt,
        event: {
          ...r.event,
          bannerUrl: this.bannerUrl(r.event.bannerKey),
        },
        sessions: r.registrations.map((reg) => reg.session),
        pass: ticket
          ? {
              serial: ticket.serial,
              categoryName: ticket.category.name,
              ticketStatus: ticket.status,
              paymentMethod: payment?.provider ?? 'FREE',
              paymentStatus: payment?.status ?? 'PAID',
              totalMinor: order?.totalMinor ?? 0,
              currency: order?.currency ?? 'USD',
              qrImageUrl: `${env.apiUrl}/api/v1/media/passes/${r.event.id}/${ticket.id}.png?sig=${encodeURIComponent(signMediaToken(`passes/${r.event.id}/${ticket.id}.png`))}`,
              passToken: signPassAccessToken(r.reference),
            }
          : null,
      };
    });
  }
}

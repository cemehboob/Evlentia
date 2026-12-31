import crypto from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { Request } from 'express';
import {
  type ApiKeyCreateInput,
  type CampaignCreateInput,
  type DrawCreateInput,
  type OutboundWebhookCreateInput,
  type PromoterLinkCreateInput,
  type ReviewCreateInput,
  type SeatMapUpsertInput,
  type TicketTransferCreateInput,
  type WaitlistJoinInput,
} from '@eventora/contracts';
import { PrismaService } from '../common/prisma.service';
import { AuditService } from '../common/audit.service';
import { QueueService } from '../common/queue.service';
import { env } from '../common/env';
import {
  randomToken,
  sha256,
  signPassAccessToken,
  signQrToken,
} from '../common/crypto';

@Injectable()
export class GrowthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly queue: QueueService,
  ) {}

  private async ensureOrgEvent(orgId: string, eventId: string) {
    const event = await this.prisma.client.event.findFirst({
      where: { id: eventId, organizationId: orgId },
    });
    if (!event) throw new NotFoundException('Event not found');
    return event;
  }

  // ───────────── Waitlist (U-18) ─────────────

  async joinWaitlist(slug: string, input: WaitlistJoinInput, userId?: string) {
    const event = await this.prisma.client.event.findUnique({ where: { slug } });
    if (!event) throw new NotFoundException('Event not found');

    const existing = await this.prisma.client.waitlistEntry.findFirst({
      where: {
        eventId: event.id,
        email: input.email.toLowerCase(),
        categoryId: input.categoryId ?? null,
        status: { in: ['WAITING', 'OFFERED'] },
      },
    });
    if (existing) {
      throw new ConflictException('You are already on the waitlist for this event');
    }

    const entry = await this.prisma.client.waitlistEntry.create({
      data: {
        eventId: event.id,
        categoryId: input.categoryId ?? null,
        userId: userId ?? null,
        name: input.name,
        email: input.email.toLowerCase(),
        mobile: input.mobile ?? null,
        quantity: input.quantity,
        status: 'WAITING',
      },
    });

    await this.queue.sendEmail({
      to: entry.email,
      subject: `Waitlist confirmation — ${event.title}`,
      text: `Hi ${entry.name},\n\nYou are on the waitlist for ${event.title} (${entry.quantity} ticket(s)). We will email you immediately if a spot opens up.\n\n— Evlentia`,
    });

    return entry;
  }

  async listWaitlist(orgId: string, eventId: string) {
    await this.ensureOrgEvent(orgId, eventId);
    const items = await this.prisma.client.waitlistEntry.findMany({
      where: { eventId },
      orderBy: { createdAt: 'asc' },
    });
    return { items };
  }

  async offerWaitlist(
    orgId: string,
    eventId: string,
    entryId: string,
    actorId: string,
    req: Request,
  ) {
    const event = await this.ensureOrgEvent(orgId, eventId);
    const entry = await this.prisma.client.waitlistEntry.findFirst({
      where: { id: entryId, eventId },
    });
    if (!entry) throw new NotFoundException('Waitlist entry not found');

    const offerToken = randomToken(24);
    const offerExpiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000);
    const updated = await this.prisma.client.waitlistEntry.update({
      where: { id: entry.id },
      data: { status: 'OFFERED', offerToken, offerExpiresAt },
    });

    const claimUrl = `${env.webUrl}/e/${event.slug}?waitlist=${offerToken}`;
    await this.queue.sendEmail({
      to: entry.email,
      subject: `A spot opened up for ${event.title}!`,
      text: `Hi ${entry.name},\n\nGood news! A ticket spot is now available for ${event.title}.\nClaim your spot within 24 hours: ${claimUrl}\n\n— Evlentia`,
    });

    await this.audit.log({
      organizationId: orgId,
      actorId,
      action: 'waitlist.offer',
      entity: 'WaitlistEntry',
      entityId: entry.id,
      data: { email: entry.email, offerExpiresAt: offerExpiresAt.toISOString() },
      req,
    });

    return updated;
  }

  // ───────────── Ticket Transfers (U-17) ─────────────

  async createTransfer(
    reference: string,
    input: TicketTransferCreateInput,
    userId: string | undefined,
    req: Request,
  ) {
    const attendee = await this.prisma.client.attendee.findUnique({
      where: { reference },
      include: {
        event: true,
        tickets: { include: { checkIns: { take: 1 } } },
      },
    });
    if (!attendee) throw new NotFoundException('Pass not found');
    if (attendee.status !== 'REGISTERED') {
      throw new BadRequestException('Cancelled passes cannot be transferred');
    }

    const ticket = input.ticketId
      ? attendee.tickets.find((t) => t.id === input.ticketId)
      : attendee.tickets[0];
    if (!ticket) throw new BadRequestException('No transferable ticket found on this pass');
    if (ticket.status !== 'ISSUED' && ticket.status !== 'ACTIVE') {
      throw new BadRequestException('This ticket cannot be transferred in its current state');
    }
    if (ticket.checkIns.length > 0) {
      throw new BadRequestException('Checked-in tickets cannot be transferred');
    }

    const token = randomToken(24);
    const expiresAt = new Date(Date.now() + 48 * 60 * 60 * 1000);
    const transfer = await this.prisma.client.ticketTransfer.create({
      data: {
        ticketId: ticket.id,
        eventId: attendee.eventId,
        fromAttendeeId: attendee.id,
        toName: input.toName,
        toEmail: input.toEmail.toLowerCase(),
        toMobile: input.toMobile ?? null,
        token,
        status: 'PENDING',
        expiresAt,
      },
    });

    const acceptUrl = `${env.webUrl}/pass/${attendee.reference}?transfer=${token}`;
    await this.queue.sendEmail({
      to: transfer.toEmail,
      subject: `${attendee.name} transferred a ticket for ${attendee.event.title}`,
      text: `Hi ${transfer.toName},\n\n${attendee.name} wants to transfer their ticket (${ticket.serial}) for ${attendee.event.title} to you.\nAccept or decline within 48 hours: ${acceptUrl}\n\n— Evlentia`,
    });

    await this.audit.log({
      organizationId: attendee.event.organizationId,
      actorId: userId,
      action: 'ticket.transfer_initiated',
      entity: 'TicketTransfer',
      entityId: transfer.id,
      data: { ticketId: ticket.id, toEmail: transfer.toEmail },
      req,
    });

    return {
      id: transfer.id,
      token: transfer.token,
      status: transfer.status,
      expiresAt: transfer.expiresAt,
      acceptUrl,
    };
  }

  async getTransfer(token: string) {
    const transfer = await this.prisma.client.ticketTransfer.findUnique({ where: { token } });
    if (!transfer) throw new NotFoundException('Transfer link not found');
    const [event, fromAttendee, ticket] = await Promise.all([
      this.prisma.client.event.findUnique({
        where: { id: transfer.eventId },
        select: { title: true, slug: true, startsAt: true, venueName: true },
      }),
      this.prisma.client.attendee.findUnique({
        where: { id: transfer.fromAttendeeId },
        select: { name: true, reference: true },
      }),
      this.prisma.client.ticket.findUnique({
        where: { id: transfer.ticketId },
        select: { serial: true },
      }),
    ]);
    return {
      id: transfer.id,
      status: transfer.status,
      toName: transfer.toName,
      toEmail: transfer.toEmail,
      expiresAt: transfer.expiresAt,
      event,
      fromName: fromAttendee?.name ?? 'Attendee',
      reference: fromAttendee?.reference ?? null,
      serial: ticket?.serial ?? null,
    };
  }

  async respondTransfer(token: string, action: 'ACCEPT' | 'DECLINE', req: Request) {
    const transfer = await this.prisma.client.ticketTransfer.findUnique({ where: { token } });
    if (!transfer) throw new NotFoundException('Transfer link not found');
    if (transfer.status !== 'PENDING') {
      throw new BadRequestException(`Transfer is already ${transfer.status.toLowerCase()}`);
    }
    if (transfer.expiresAt < new Date()) {
      await this.prisma.client.ticketTransfer.update({
        where: { id: transfer.id },
        data: { status: 'EXPIRED' },
      });
      throw new BadRequestException('This transfer link has expired');
    }

    if (action === 'DECLINE') {
      const declined = await this.prisma.client.ticketTransfer.update({
        where: { id: transfer.id },
        data: { status: 'DECLINED', completedAt: new Date() },
      });
      return { status: declined.status };
    }

    // ACCEPT: revoke old QR credentials, issue fresh Ed25519 QR credential, update attendee ownership
    const result = await this.prisma.client.$transaction(async (tx) => {
      const attendee = await tx.attendee.findUnique({
        where: { id: transfer.fromAttendeeId },
        include: { event: true },
      });
      if (!attendee) throw new NotFoundException('Original pass not found');

      const previousEmail = attendee.email;
      const recipientUser = await tx.user.findUnique({
        where: { email: transfer.toEmail },
        select: { id: true },
      });

      const updatedAttendee = await tx.attendee.update({
        where: { id: attendee.id },
        data: {
          name: transfer.toName,
          email: transfer.toEmail,
          mobile: transfer.toMobile ?? attendee.mobile,
          userId: recipientUser?.id ?? null,
        },
      });

      const latestCred = await tx.ticketCredential.findFirst({
        where: { ticketId: transfer.ticketId },
        orderBy: { version: 'desc' },
      });
      const nextVersion = (latestCred?.version ?? 0) + 1;

      await tx.ticketCredential.updateMany({
        where: { ticketId: transfer.ticketId, revokedAt: null },
        data: { revokedAt: new Date() },
      });

      const credId = crypto.randomUUID();
      const qrToken = signQrToken(credId, nextVersion);
      await tx.ticketCredential.create({
        data: {
          id: credId,
          ticketId: transfer.ticketId,
          tokenHash: sha256(qrToken),
          version: nextVersion,
        },
      });

      await tx.ticketTransfer.update({
        where: { id: transfer.id },
        data: { status: 'ACCEPTED', completedAt: new Date() },
      });

      return { attendee: updatedAttendee, event: attendee.event, previousEmail };
    });

    const passAccess = signPassAccessToken(result.attendee.reference);
    const passUrl = `${env.webUrl}/pass/${result.attendee.reference}?k=${passAccess}`;

    await this.queue.sendEmail({
      to: transfer.toEmail,
      subject: `Your transferred pass for ${result.event.title}`,
      text: `Hi ${transfer.toName},\n\nYour ticket transfer is complete and a brand-new QR pass has been issued.\nView your pass: ${passUrl}\n\n— Evlentia`,
    });

    if (result.previousEmail && result.previousEmail !== transfer.toEmail) {
      await this.queue.sendEmail({
        to: result.previousEmail,
        subject: `Ticket transfer completed — ${result.event.title}`,
        text: `Your ticket for ${result.event.title} has been accepted by ${transfer.toName}. Your previous QR code has been revoked.\n\n— Evlentia`,
      });
    }

    await this.audit.log({
      organizationId: result.event.organizationId,
      action: 'ticket.transfer_accepted',
      entity: 'TicketTransfer',
      entityId: transfer.id,
      data: { ticketId: transfer.ticketId, toEmail: transfer.toEmail },
      req,
    });

    return {
      status: 'ACCEPTED',
      reference: result.attendee.reference,
      passUrl,
    };
  }

  // ───────────── Favourites, Follows & Reviews (U-20, U-21) ─────────────

  async setFavorite(userId: string, slug: string, add: boolean) {
    const event = await this.prisma.client.event.findUnique({ where: { slug }, select: { id: true } });
    if (!event) throw new NotFoundException('Event not found');
    if (add) {
      await this.prisma.client.favorite.upsert({
        where: { userId_eventId: { userId, eventId: event.id } },
        update: {},
        create: { userId, eventId: event.id },
      });
    } else {
      await this.prisma.client.favorite.deleteMany({ where: { userId, eventId: event.id } });
    }
    return { favorited: add };
  }

  async listFavorites(userId: string) {
    const favs = await this.prisma.client.favorite.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
    });
    const eventIds = favs.map((f) => f.eventId);
    const events = eventIds.length
      ? await this.prisma.client.event.findMany({
          where: { id: { in: eventIds } },
          select: {
            id: true,
            slug: true,
            title: true,
            startsAt: true,
            city: true,
            country: true,
            currency: true,
            status: true,
          },
        })
      : [];
    return { items: events };
  }

  async setFollow(userId: string, organizationId: string, add: boolean) {
    const org = await this.prisma.client.organization.findUnique({
      where: { id: organizationId },
      select: { id: true },
    });
    if (!org) throw new NotFoundException('Organization not found');
    if (add) {
      await this.prisma.client.organizerFollow.upsert({
        where: { userId_organizationId: { userId, organizationId } },
        update: {},
        create: { userId, organizationId },
      });
    } else {
      await this.prisma.client.organizerFollow.deleteMany({ where: { userId, organizationId } });
    }
    return { following: add };
  }

  async listReviews(slug: string) {
    const event = await this.prisma.client.event.findUnique({ where: { slug }, select: { id: true } });
    if (!event) throw new NotFoundException('Event not found');
    const reviews = await this.prisma.client.review.findMany({
      where: { eventId: event.id, status: 'PUBLISHED' },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
    const userIds = Array.from(new Set(reviews.map((r) => r.userId)));
    const users = userIds.length
      ? await this.prisma.client.user.findMany({
          where: { id: { in: userIds } },
          select: { id: true, name: true },
        })
      : [];
    const nameMap = new Map(users.map((u) => [u.id, u.name]));
    const count = reviews.length;
    const average = count > 0 ? Number((reviews.reduce((s, r) => s + r.rating, 0) / count).toFixed(2)) : 0;
    return {
      average,
      count,
      items: reviews.map((r) => ({
        id: r.id,
        rating: r.rating,
        comment: r.comment,
        authorName: nameMap.get(r.userId) ?? 'Attendee',
        createdAt: r.createdAt,
      })),
    };
  }

  async createReview(userId: string, slug: string, input: ReviewCreateInput) {
    const event = await this.prisma.client.event.findUnique({ where: { slug }, select: { id: true } });
    if (!event) throw new NotFoundException('Event not found');

    const attendee = await this.prisma.client.attendee.findFirst({
      where: { eventId: event.id, userId },
      select: { id: true },
    });

    const review = await this.prisma.client.review.upsert({
      where: { eventId_userId: { eventId: event.id, userId } },
      update: { rating: input.rating, comment: input.comment ?? null, status: 'PUBLISHED' },
      create: {
        eventId: event.id,
        userId,
        attendeeId: attendee?.id ?? null,
        rating: input.rating,
        comment: input.comment ?? null,
      },
    });
    return review;
  }

  // ───────────── Duplicate Event (O-05) ─────────────

  async duplicateEvent(orgId: string, eventId: string, actorId: string, req: Request) {
    const source = await this.prisma.client.event.findFirst({
      where: { id: eventId, organizationId: orgId },
      include: {
        sessions: { orderBy: { position: 'asc' } },
        customFields: { orderBy: { position: 'asc' } },
        ticketCategories: true,
        gates: true,
      },
    });
    if (!source) throw new NotFoundException('Event not found');

    const now = Date.now();
    const shiftMs = source.startsAt.getTime() < now ? now - source.startsAt.getTime() + 7 * 86400_000 : 0;
    const newSlug = `${source.slug.slice(0, 48)}-copy-${crypto.randomBytes(3).toString('hex')}`;

    const cloned = await this.prisma.client.$transaction(async (tx) => {
      const ev = await tx.event.create({
        data: {
          organizationId: orgId,
          title: `${source.title} (Copy)`,
          slug: newSlug,
          summary: source.summary,
          description: source.description,
          category: source.category,
          visibility: 'PRIVATE',
          status: 'DRAFT',
          timezone: source.timezone,
          currency: source.currency,
          startsAt: new Date(source.startsAt.getTime() + shiftMs),
          endsAt: new Date(source.endsAt.getTime() + shiftMs),
          capacity: source.capacity,
          venueName: source.venueName,
          addressLine: source.addressLine,
          city: source.city,
          region: source.region,
          postalCode: source.postalCode,
          country: source.country,
          onlineUrl: source.onlineUrl,
          policies: source.policies,
          refundPolicy: source.refundPolicy,
          translations: source.translations ?? undefined,
          settings: source.settings ?? {},
        },
      });

      for (const s of source.sessions) {
        await tx.eventSession.create({
          data: {
            eventId: ev.id,
            name: s.name,
            startsAt: new Date(s.startsAt.getTime() + shiftMs),
            endsAt: new Date(s.endsAt.getTime() + shiftMs),
            capacity: s.capacity,
            position: s.position,
          },
        });
      }

      for (const f of source.customFields) {
        await tx.customField.create({
          data: {
            eventId: ev.id,
            label: f.label,
            type: f.type,
            required: f.required,
            options: f.options ?? undefined,
            position: f.position,
          },
        });
      }

      for (const c of source.ticketCategories) {
        await tx.ticketCategory.create({
          data: {
            eventId: ev.id,
            name: c.name,
            priceMinor: c.priceMinor,
            capacity: c.capacity,
            sold: 0,
            held: 0,
            admitCount: c.admitCount,
            audience: c.audience,
            maxPerOrder: c.maxPerOrder,
          },
        });
      }

      for (const g of source.gates) {
        await tx.gate.create({
          data: {
            eventId: ev.id,
            name: g.name,
            offlineAllowed: g.offlineAllowed,
          },
        });
      }

      return ev;
    });

    await this.audit.log({
      organizationId: orgId,
      actorId,
      action: 'event.duplicate',
      entity: 'Event',
      entityId: cloned.id,
      data: { sourceEventId: source.id, newSlug: cloned.slug },
      req,
    });

    return cloned;
  }

  // ───────────── Campaigns (O-13) ─────────────

  async listCampaigns(orgId: string, eventId: string) {
    await this.ensureOrgEvent(orgId, eventId);
    const campaigns = await this.prisma.client.campaign.findMany({
      where: { eventId },
      include: {
        template: { select: { name: true, channel: true, body: true } },
        _count: { select: { deliveries: true } },
      },
      orderBy: { createdAt: 'desc' },
    });
    return { items: campaigns };
  }

  async sendCampaign(
    orgId: string,
    eventId: string,
    actorId: string,
    input: CampaignCreateInput,
    req: Request,
  ) {
    const event = await this.ensureOrgEvent(orgId, eventId);

    const suppressions = await this.prisma.client.suppression.findMany({
      where: { organizationId: orgId, channel: input.channel },
      select: { recipient: true },
    });
    const suppressedSet = new Set(suppressions.map((s) => s.recipient.toLowerCase()));

    const attendees = await this.prisma.client.attendee.findMany({
      where: {
        eventId,
        ...(input.segment.status === 'REGISTERED' ? { status: 'REGISTERED' } : {}),
        ...(input.segment.categoryId
          ? { tickets: { some: { categoryId: input.segment.categoryId } } }
          : {}),
        ...(input.segment.status === 'CHECKED_IN'
          ? { tickets: { some: { checkIns: { some: { result: 'VALID' } } } } }
          : {}),
      },
      select: { id: true, name: true, email: true, mobile: true },
    });

    const template = await this.prisma.client.messageTemplate.create({
      data: {
        organizationId: orgId,
        channel: input.channel,
        name: input.name,
        body: input.body,
      },
    });

    const campaign = await this.prisma.client.campaign.create({
      data: {
        eventId,
        templateId: template.id,
        segment: input.segment as object,
        status: 'SENT',
      },
    });

    let queued = 0;
    for (const att of attendees) {
      const recipient = input.channel === 'email' ? att.email : att.mobile;
      if (!recipient) continue;
      if (suppressedSet.has(recipient.toLowerCase())) continue;

      const rendered = input.body
        .replace(/\{\{name\}\}/g, att.name)
        .replace(/\{\{event\}\}/g, event.title);
      const dedupeKey = `camp:${campaign.id}:${att.id}`;

      await this.prisma.client.delivery.create({
        data: {
          campaignId: campaign.id,
          templateId: template.id,
          channel: input.channel,
          recipient,
          status: 'QUEUED',
          dedupeKey,
        },
      });

      if (input.channel === 'email') {
        await this.queue.sendEmail(
          {
            to: recipient,
            subject: input.subject || `${event.title} — ${input.name}`,
            text: rendered,
          },
          dedupeKey,
        );
      } else {
        await this.queue.sendSms({ to: recipient, body: rendered }, dedupeKey);
      }
      queued++;
    }

    await this.audit.log({
      organizationId: orgId,
      actorId,
      action: 'campaign.send',
      entity: 'Campaign',
      entityId: campaign.id,
      data: { channel: input.channel, queued },
      req,
    });

    return { id: campaign.id, status: campaign.status, queued };
  }

  // ───────────── Promoters (O-14) ─────────────

  async listPromoters(orgId: string, eventId: string) {
    await this.ensureOrgEvent(orgId, eventId);
    const links = await this.prisma.client.promoterLink.findMany({
      where: { eventId },
      include: {
        user: { select: { name: true, email: true } },
        orders: { where: { status: 'PAID' }, select: { totalMinor: true } },
        commissions: { select: { amountMinor: true } },
      },
      orderBy: { createdAt: 'desc' },
    });
    return {
      items: links.map((l) => ({
        id: l.id,
        code: l.code,
        commissionBps: l.commissionBps,
        target: l.target,
        allocation: l.allocation,
        user: l.user,
        paidOrders: l.orders.length,
        revenueMinor: l.orders.reduce((s, o) => s + o.totalMinor, 0),
        commissionMinor: l.commissions.reduce((s, c) => s + c.amountMinor, 0),
        createdAt: l.createdAt,
      })),
    };
  }

  async createPromoter(
    orgId: string,
    eventId: string,
    actorId: string,
    input: PromoterLinkCreateInput,
    req: Request,
  ) {
    await this.ensureOrgEvent(orgId, eventId);
    const existing = await this.prisma.client.promoterLink.findUnique({ where: { code: input.code } });
    if (existing) throw new ConflictException('That promoter code is already in use');

    const link = await this.prisma.client.promoterLink.create({
      data: {
        eventId,
        userId: actorId,
        code: input.code,
        commissionBps: input.commissionBps,
        target: input.target ?? null,
        allocation: input.allocation ?? null,
      },
    });

    await this.audit.log({
      organizationId: orgId,
      actorId,
      action: 'promoter.create',
      entity: 'PromoterLink',
      entityId: link.id,
      data: { code: link.code, commissionBps: link.commissionBps },
      req,
    });
    return link;
  }

  async deletePromoter(
    orgId: string,
    eventId: string,
    promoterId: string,
    actorId: string,
    req: Request,
  ) {
    await this.ensureOrgEvent(orgId, eventId);
    await this.prisma.client.promoterLink.deleteMany({ where: { id: promoterId, eventId } });
    await this.audit.log({
      organizationId: orgId,
      actorId,
      action: 'promoter.delete',
      entity: 'PromoterLink',
      entityId: promoterId,
      req,
    });
    return { deleted: true };
  }

  // ───────────── Auditable Prize Draws (O-20) ─────────────

  async listDraws(orgId: string, eventId: string) {
    await this.ensureOrgEvent(orgId, eventId);
    const draws = await this.prisma.client.draw.findMany({
      where: { eventId },
      include: {
        winners: {
          orderBy: { rank: 'asc' },
          include: {
            ticket: {
              select: {
                serial: true,
                attendee: { select: { name: true, email: true, reference: true } },
              },
            },
          },
        },
      },
      orderBy: { createdAt: 'desc' },
    });
    return { items: draws };
  }

  async runDraw(
    orgId: string,
    eventId: string,
    actorId: string,
    input: DrawCreateInput,
    req: Request,
  ) {
    await this.ensureOrgEvent(orgId, eventId);
    const tickets = await this.prisma.client.ticket.findMany({
      where: {
        eventId,
        status: { in: ['ISSUED', 'ACTIVE', 'CHECKED_IN'] },
        ...(input.checkedInOnly ? { checkIns: { some: { result: 'VALID' } } } : {}),
      },
      select: { id: true, serial: true },
      orderBy: { id: 'asc' },
    });
    if (tickets.length === 0) {
      throw new BadRequestException('No eligible tickets found for this prize draw');
    }

    const entrantIds = tickets.map((t) => t.id);
    const entrantHash = sha256(entrantIds.join(','));
    const seed = crypto.randomBytes(32).toString('hex');
    const seedHash = sha256(seed);

    // Deterministic cryptographic ordering from seed + ticketId
    const ranked = tickets
      .map((t) => ({ id: t.id, score: sha256(`${seed}:${t.id}`) }))
      .sort((a, b) => a.score.localeCompare(b.score))
      .slice(0, Math.min(input.winnerCount, tickets.length));

    const draw = await this.prisma.client.$transaction(async (tx) => {
      const created = await tx.draw.create({
        data: {
          eventId,
          seedHash,
          seed,
          entrantHash,
          drawnAt: new Date(),
        },
      });
      for (let i = 0; i < ranked.length; i++) {
        await tx.drawWinner.create({
          data: {
            drawId: created.id,
            ticketId: ranked[i].id,
            rank: i + 1,
          },
        });
      }
      return tx.draw.findUnique({
        where: { id: created.id },
        include: {
          winners: {
            orderBy: { rank: 'asc' },
            include: {
              ticket: {
                select: {
                  serial: true,
                  attendee: { select: { name: true, email: true, reference: true } },
                },
              },
            },
          },
        },
      });
    });

    await this.audit.log({
      organizationId: orgId,
      actorId,
      action: 'draw.run',
      entity: 'Draw',
      entityId: draw!.id,
      data: { eligibleCount: tickets.length, winners: ranked.length, seedHash, entrantHash },
      req,
    });

    return draw;
  }

  // ───────────── Seating & Floor Plan (O-21, U-24) ─────────────

  async getSeatMap(orgId: string, eventId: string) {
    await this.ensureOrgEvent(orgId, eventId);
    const map = await this.prisma.client.seatMap.findUnique({ where: { eventId } });
    if (!map) return { seatMap: null, seats: [] };
    const seats = await this.prisma.client.seat.findMany({
      where: { seatMapId: map.id },
      orderBy: [{ section: 'asc' }, { row: 'asc' }, { number: 'asc' }],
    });
    return { seatMap: map, seats };
  }

  async upsertSeatMap(
    orgId: string,
    eventId: string,
    actorId: string,
    input: SeatMapUpsertInput,
    req: Request,
  ) {
    await this.ensureOrgEvent(orgId, eventId);

    const result = await this.prisma.client.$transaction(async (tx) => {
      const existing = await tx.seatMap.findUnique({ where: { eventId } });
      if (existing) {
        const soldCount = await tx.seat.count({
          where: { seatMapId: existing.id, status: 'SOLD' },
        });
        if (soldCount > 0) {
          throw new BadRequestException('Cannot rebuild seat map after seats have been sold');
        }
        await tx.seat.deleteMany({ where: { seatMapId: existing.id } });
      }

      const map = await tx.seatMap.upsert({
        where: { eventId },
        update: { name: input.name, sections: input.sections as object },
        create: { eventId, name: input.name, sections: input.sections as object },
      });

      const seatRows: {
        seatMapId: string;
        eventId: string;
        section: string;
        row: string;
        number: number;
        label: string;
        categoryId: string | null;
      }[] = [];

      for (const sec of input.sections) {
        for (let r = 0; r < sec.rows; r++) {
          const rowLabel =
            r < 26
              ? String.fromCharCode(65 + r)
              : `${String.fromCharCode(65 + Math.floor(r / 26) - 1)}${String.fromCharCode(65 + (r % 26))}`;
          for (let n = 1; n <= sec.seatsPerRow; n++) {
            seatRows.push({
              seatMapId: map.id,
              eventId,
              section: sec.name,
              row: rowLabel,
              number: n,
              label: `${sec.name}-${rowLabel}${n}`,
              categoryId: sec.categoryId ?? null,
            });
          }
        }
      }

      if (seatRows.length > 5000) {
        throw new BadRequestException('Seat map exceeds 5,000 seat limit per event');
      }

      await tx.seat.createMany({ data: seatRows });
      return { seatMap: map, totalSeats: seatRows.length };
    });

    await this.audit.log({
      organizationId: orgId,
      actorId,
      action: 'seatmap.upsert',
      entity: 'SeatMap',
      entityId: result.seatMap.id,
      data: { totalSeats: result.totalSeats },
      req,
    });

    return result;
  }

  async getPublicSeats(slug: string) {
    const event = await this.prisma.client.event.findUnique({ where: { slug }, select: { id: true } });
    if (!event) throw new NotFoundException('Event not found');
    const map = await this.prisma.client.seatMap.findUnique({ where: { eventId: event.id } });
    if (!map) return { seatMap: null, seats: [] };
    const seats = await this.prisma.client.seat.findMany({
      where: { seatMapId: map.id },
      select: { id: true, section: true, row: true, number: true, label: true, status: true, categoryId: true },
      orderBy: [{ section: 'asc' }, { row: 'asc' }, { number: 'asc' }],
    });
    return { seatMap: map, seats };
  }

  // ───────────── Developer API Keys & Outbound Webhooks (O-22) ─────────────

  async listApiKeys(orgId: string) {
    const items = await this.prisma.client.apiKey.findMany({
      where: { organizationId: orgId },
      select: {
        id: true,
        name: true,
        keyPrefix: true,
        lastUsedAt: true,
        revokedAt: true,
        createdAt: true,
      },
      orderBy: { createdAt: 'desc' },
    });
    return { items };
  }

  async createApiKey(orgId: string, actorId: string, input: ApiKeyCreateInput, req: Request) {
    const rawKey = `evl_live_${randomToken(24)}`;
    const keyPrefix = rawKey.slice(0, 14);
    const created = await this.prisma.client.apiKey.create({
      data: {
        organizationId: orgId,
        name: input.name,
        keyPrefix,
        keyHash: sha256(rawKey),
        createdById: actorId,
      },
    });
    await this.audit.log({
      organizationId: orgId,
      actorId,
      action: 'apikey.create',
      entity: 'ApiKey',
      entityId: created.id,
      data: { name: created.name, keyPrefix },
      req,
    });
    return {
      id: created.id,
      name: created.name,
      keyPrefix,
      apiKey: rawKey, // shown once
      createdAt: created.createdAt,
    };
  }

  async revokeApiKey(orgId: string, keyId: string, actorId: string, req: Request) {
    await this.prisma.client.apiKey.updateMany({
      where: { id: keyId, organizationId: orgId },
      data: { revokedAt: new Date() },
    });
    await this.audit.log({
      organizationId: orgId,
      actorId,
      action: 'apikey.revoke',
      entity: 'ApiKey',
      entityId: keyId,
      req,
    });
    return { revoked: true };
  }

  async listWebhooks(orgId: string) {
    const items = await this.prisma.client.outboundWebhook.findMany({
      where: { organizationId: orgId },
      select: { id: true, url: true, events: true, active: true, createdAt: true },
      orderBy: { createdAt: 'desc' },
    });
    return { items };
  }

  async createWebhook(
    orgId: string,
    actorId: string,
    input: OutboundWebhookCreateInput,
    req: Request,
  ) {
    const secret = `whsec_${randomToken(24)}`;
    const created = await this.prisma.client.outboundWebhook.create({
      data: {
        organizationId: orgId,
        url: input.url,
        secret,
        events: input.events as object,
        active: true,
      },
    });
    await this.audit.log({
      organizationId: orgId,
      actorId,
      action: 'webhook.create',
      entity: 'OutboundWebhook',
      entityId: created.id,
      data: { url: created.url, events: input.events },
      req,
    });
    return {
      id: created.id,
      url: created.url,
      events: created.events,
      secret, // shown once
      active: created.active,
    };
  }

  async deleteWebhook(orgId: string, webhookId: string, actorId: string, req: Request) {
    await this.prisma.client.outboundWebhook.deleteMany({
      where: { id: webhookId, organizationId: orgId },
    });
    await this.audit.log({
      organizationId: orgId,
      actorId,
      action: 'webhook.delete',
      entity: 'OutboundWebhook',
      entityId: webhookId,
      req,
    });
    return { deleted: true };
  }

  // ───────────── Live Occupancy Counter (S-06) ─────────────

  async getLiveOccupancy(orgId: string, eventId: string) {
    const event = await this.ensureOrgEvent(orgId, eventId);
    const [gates, checkIns, totalTickets] = await Promise.all([
      this.prisma.client.gate.findMany({ where: { eventId }, select: { id: true, name: true } }),
      this.prisma.client.checkIn.findMany({
        where: { ticket: { eventId }, result: 'VALID' },
        select: { ticketId: true, gateId: true, direction: true },
      }),
      this.prisma.client.ticket.count({
        where: { eventId, status: { in: ['ISSUED', 'ACTIVE', 'CHECKED_IN'] } },
      }),
    ]);

    const insideSet = new Set<string>();
    const gateCounts = new Map<string, { in: number; out: number }>();
    for (const c of checkIns) {
      if (c.direction === 'OUT') {
        insideSet.delete(c.ticketId);
      } else {
        insideSet.add(c.ticketId);
      }
      const gKey = c.gateId ?? 'unassigned';
      const cur = gateCounts.get(gKey) ?? { in: 0, out: 0 };
      if (c.direction === 'OUT') cur.out++;
      else cur.in++;
      gateCounts.set(gKey, cur);
    }

    const capacity = event.capacity ?? totalTickets;
    const insideCount = insideSet.size;
    const occupancyPct = capacity > 0 ? Math.min(100, Math.round((insideCount / capacity) * 100)) : 0;

    return {
      insideCount,
      totalTickets,
      capacity,
      occupancyPct,
      gates: gates.map((g) => ({
        id: g.id,
        name: g.name,
        entries: gateCounts.get(g.id)?.in ?? 0,
        exits: gateCounts.get(g.id)?.out ?? 0,
      })),
    };
  }
}

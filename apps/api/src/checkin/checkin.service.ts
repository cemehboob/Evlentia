import crypto from 'node:crypto';
import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { Request } from 'express';
import { containsInsensitive } from '@eventora/db';
import type {
  CheckInScanInput,
  CheckInSyncInput,
  GateCreateInput,
  PushTokenInput,
  ScanDeviceRegisterInput,
} from '@eventora/contracts';
import { PrismaService } from '../common/prisma.service';
import { AuditService } from '../common/audit.service';
import { getQrPublicKeyPem, sha256, verifyQrToken } from '../common/crypto';

@Injectable()
export class CheckInService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  private async ensureEvent(orgId: string, eventId: string) {
    const event = await this.prisma.client.event.findFirst({
      where: { id: eventId, organizationId: orgId },
      include: { sessions: { orderBy: { position: 'asc' } } },
    });
    if (!event) throw new NotFoundException('Event not found');
    return event;
  }

  private async ensureDefaultStaffAndDevice(eventId: string, userId: string, deviceId?: string) {
    if (deviceId) {
      const dev = await this.prisma.client.scanDevice.findFirst({
        where: { id: deviceId, eventId, revokedAt: null },
      });
      if (dev) return dev;
    }

    let staff = await this.prisma.client.eventStaff.findFirst({
      where: { eventId, userId },
    });
    if (!staff) {
      staff = await this.prisma.client.eventStaff.create({
        data: { eventId, userId, role: 'GATE' },
      });
    }

    let dev = await this.prisma.client.scanDevice.findFirst({
      where: { eventId, staffId: staff.id, revokedAt: null },
    });
    if (!dev) {
      dev = await this.prisma.client.scanDevice.create({
        data: { eventId, staffId: staff.id, name: 'Web / Default Scanner' },
      });
    }
    return dev;
  }

  // ───────────── Gates CRUD (S-02) ─────────────

  async listGates(orgId: string, eventId: string) {
    await this.ensureEvent(orgId, eventId);
    return this.prisma.client.gate.findMany({
      where: { eventId },
      include: { _count: { select: { checkIns: true } } },
      orderBy: { createdAt: 'asc' },
    });
  }

  async createGate(
    orgId: string,
    eventId: string,
    actorId: string,
    input: GateCreateInput,
    req: Request,
  ) {
    await this.ensureEvent(orgId, eventId);
    const gate = await this.prisma.client.gate.create({
      data: {
        eventId,
        name: input.name,
        offlineAllowed: true,
      },
    });
    await this.audit.log({
      organizationId: orgId,
      actorId,
      action: 'event.gate.create',
      entity: 'Gate',
      entityId: gate.id,
      data: { name: gate.name },
      req,
    });
    return gate;
  }

  async deleteGate(orgId: string, eventId: string, gateId: string, actorId: string, req: Request) {
    await this.ensureEvent(orgId, eventId);
    await this.prisma.client.gate.delete({ where: { id: gateId } });
    await this.audit.log({
      organizationId: orgId,
      actorId,
      action: 'event.gate.delete',
      entity: 'Gate',
      entityId: gateId,
      req,
    });
    return { ok: true };
  }

  // ───────────── Scan Devices (S-03) ─────────────

  async listDevices(orgId: string, eventId: string) {
    await this.ensureEvent(orgId, eventId);
    return this.prisma.client.scanDevice.findMany({
      where: { eventId },
      include: {
        staff: { include: { user: { select: { id: true, name: true, email: true } } } },
        _count: { select: { checkIns: true } },
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  async registerDevice(
    orgId: string,
    eventId: string,
    actorId: string,
    input: ScanDeviceRegisterInput,
    req: Request,
  ) {
    await this.ensureEvent(orgId, eventId);
    let staff = await this.prisma.client.eventStaff.findFirst({
      where: { eventId, userId: actorId },
    });
    if (!staff) {
      staff = await this.prisma.client.eventStaff.create({
        data: { eventId, userId: actorId, role: 'GATE' },
      });
    }
    const device = await this.prisma.client.scanDevice.create({
      data: {
        eventId,
        staffId: staff.id,
        name: input.name,
      },
    });
    await this.audit.log({
      organizationId: orgId,
      actorId,
      action: 'event.device.register',
      entity: 'ScanDevice',
      entityId: device.id,
      data: { name: device.name },
      req,
    });
    return device;
  }

  async revokeDevice(
    orgId: string,
    eventId: string,
    deviceId: string,
    actorId: string,
    req: Request,
  ) {
    await this.ensureEvent(orgId, eventId);
    const updated = await this.prisma.client.scanDevice.update({
      where: { id: deviceId },
      data: { revokedAt: new Date() },
    });
    await this.audit.log({
      organizationId: orgId,
      actorId,
      action: 'event.device.revoke',
      entity: 'ScanDevice',
      entityId: deviceId,
      req,
    });
    return updated;
  }

  // ───────────── Online Atomic Check-In Scan (S-01, S-02) ─────────────

  async scanOnline(
    orgId: string,
    eventId: string,
    actorId: string,
    input: CheckInScanInput,
    req: Request,
  ) {
    const event = await this.ensureEvent(orgId, eventId);
    const sessionId = input.sessionId ?? event.sessions[0]?.id;
    if (!sessionId) {
      throw new BadRequestException('Event has no sessions configured for check-in');
    }

    const device = await this.ensureDefaultStaffAndDevice(eventId, actorId, input.deviceId);
    const clientScanId = input.clientScanId || `scan-${crypto.randomUUID()}`;

    // Idempotent check if same clientScanId was already processed
    const existingScan = await this.prisma.client.checkIn.findUnique({
      where: { clientScanId },
      include: {
        ticket: { include: { attendee: true, category: true } },
      },
    });
    if (existingScan) {
      return {
        result: existingScan.result,
        duplicateRequest: true,
        checkInId: existingScan.id,
        scannedAt: existingScan.scannedAt,
        ticket: {
          id: existingScan.ticket.id,
          serial: existingScan.ticket.serial,
          status: existingScan.ticket.status,
          categoryName: existingScan.ticket.category.name,
        },
        attendee: {
          name: existingScan.ticket.attendee.name,
          reference: existingScan.ticket.attendee.reference,
        },
      };
    }

    // Resolve ticket by Ed25519 QR token, serial, or attendee reference
    let ticket = null as Awaited<ReturnType<typeof this.findTicketForScan>>;
    if (input.qrToken) {
      const verified = verifyQrToken(input.qrToken);
      if (!verified) {
        return {
          result: 'REJECTED' as const,
          reason: 'Invalid or tampered QR signature',
        };
      }
      const cred = await this.prisma.client.ticketCredential.findUnique({
        where: { tokenHash: sha256(input.qrToken) },
        select: { ticketId: true, revokedAt: true },
      });
      if (!cred || cred.revokedAt) {
        return {
          result: 'REJECTED' as const,
          reason: 'Ticket QR credential has been revoked or does not exist',
        };
      }
      ticket = await this.findTicketForScan({ id: cred.ticketId, eventId });
    } else if (input.serial) {
      ticket = await this.findTicketForScan({
        eventId,
        serial: input.serial.trim().toUpperCase(),
      });
    } else if (input.reference) {
      const att = await this.prisma.client.attendee.findFirst({
        where: { eventId, reference: input.reference.trim().toUpperCase() },
        select: { id: true },
      });
      if (att) {
        ticket = await this.findTicketForScan({ eventId, attendeeId: att.id });
      }
    } else {
      throw new BadRequestException('Provide qrToken, serial, or reference');
    }

    if (!ticket) {
      return {
        result: 'REJECTED' as const,
        reason: 'Ticket not found for this event',
      };
    }

    // Check ticket validity status
    if (ticket.status !== 'ACTIVE' && !input.override) {
      const reason =
        ticket.status === 'PENDING_PAYMENT'
          ? 'Cash payment pending — collect cash and mark paid before entry'
          : `Ticket status is ${ticket.status}`;
      return {
        result: 'REJECTED' as const,
        reason,
        ticket: {
          id: ticket.id,
          serial: ticket.serial,
          status: ticket.status,
          categoryName: ticket.category.name,
        },
        attendee: {
          name: ticket.attendee.name,
          reference: ticket.attendee.reference,
        },
      };
    }

    // Check prior IN scan for this session
    const priorIn = await this.prisma.client.checkIn.findFirst({
      where: {
        ticketId: ticket.id,
        sessionId,
        direction: 'IN',
        result: 'ACCEPTED',
      },
      orderBy: { scannedAt: 'asc' },
    });

    const isAlreadyUsed = Boolean(priorIn && input.direction === 'IN' && !input.override);
    const result = isAlreadyUsed ? 'ALREADY_USED' : 'ACCEPTED';

    const checkIn = await this.prisma.client.checkIn.create({
      data: {
        ticketId: ticket.id,
        sessionId,
        gateId: input.gateId ?? null,
        deviceId: device.id,
        direction: input.direction,
        result,
        clientScanId,
        offline: false,
        conflict: isAlreadyUsed,
        scannedAt: new Date(),
      },
    });

    if (input.override) {
      await this.audit.log({
        organizationId: orgId,
        actorId,
        action: 'checkin.manual_override',
        entity: 'CheckIn',
        entityId: checkIn.id,
        data: {
          ticketId: ticket.id,
          serial: ticket.serial,
          reason: input.overrideReason ?? 'Manual gate override',
        },
        req,
      });
    }

    return {
      result,
      checkInId: checkIn.id,
      scannedAt: checkIn.scannedAt,
      firstScannedAt: priorIn?.scannedAt ?? null,
      reason: isAlreadyUsed
        ? `Already checked in at ${priorIn?.scannedAt.toISOString()}`
        : input.override
          ? `Accepted via manual override (${input.overrideReason ?? 'staff override'})`
          : 'Valid ticket — welcome!',
      ticket: {
        id: ticket.id,
        serial: ticket.serial,
        status: ticket.status,
        categoryName: ticket.category.name,
        admitCount: ticket.admitCount,
      },
      attendee: {
        name: ticket.attendee.name,
        reference: ticket.attendee.reference,
      },
    };
  }

  private async findTicketForScan(where: Record<string, unknown>) {
    return this.prisma.client.ticket.findFirst({
      where,
      include: {
        attendee: { select: { id: true, name: true, reference: true, email: true, mobile: true } },
        category: { select: { id: true, name: true } },
      },
    });
  }

  // ───────────── Offline Manifest & Batch Sync (S-04, S-05) ─────────────

  async getOfflineManifest(orgId: string, eventId: string) {
    const event = await this.ensureEvent(orgId, eventId);
    const tickets = await this.prisma.client.ticket.findMany({
      where: { eventId, status: { in: ['ACTIVE', 'PENDING_PAYMENT'] } },
      include: {
        attendee: { select: { name: true, reference: true } },
        category: { select: { name: true } },
        credentials: { where: { revokedAt: null }, take: 1, select: { tokenHash: true, version: true } },
        checkIns: { where: { direction: 'IN', result: 'ACCEPTED' }, take: 1, select: { scannedAt: true } },
      },
    });

    return {
      eventId: event.id,
      eventTitle: event.title,
      generatedAt: new Date().toISOString(),
      publicKeyPem: getQrPublicKeyPem(),
      defaultSessionId: event.sessions[0]?.id ?? null,
      sessions: event.sessions.map((s) => ({ id: s.id, name: s.name })),
      tickets: tickets.map((t) => ({
        ticketId: t.id,
        serial: t.serial,
        reference: t.attendee.reference,
        attendeeName: t.attendee.name,
        categoryName: t.category.name,
        status: t.status,
        admitCount: t.admitCount,
        tokenHash: t.credentials[0]?.tokenHash ?? null,
        alreadyCheckedInAt: t.checkIns[0]?.scannedAt ?? null,
      })),
    };
  }

  async syncOfflineScans(
    orgId: string,
    eventId: string,
    actorId: string,
    input: CheckInSyncInput,
    req: Request,
  ) {
    const event = await this.ensureEvent(orgId, eventId);
    const defaultSessionId = event.sessions[0]?.id;
    if (!defaultSessionId) throw new BadRequestException('Event has no sessions');

    const device = await this.ensureDefaultStaffAndDevice(eventId, actorId, input.deviceId);
    const sorted = [...input.scans].sort(
      (a, b) => new Date(a.scannedAt).getTime() - new Date(b.scannedAt).getTime(),
    );

    const results: Array<{ clientScanId: string; result: string; conflict: boolean }> = [];
    for (const s of sorted) {
      const existing = await this.prisma.client.checkIn.findUnique({
        where: { clientScanId: s.clientScanId },
      });
      if (existing) {
        results.push({
          clientScanId: s.clientScanId,
          result: existing.result,
          conflict: existing.conflict,
        });
        continue;
      }

      const sessionId = s.sessionId ?? defaultSessionId;
      const prior = await this.prisma.client.checkIn.findFirst({
        where: { ticketId: s.ticketId, sessionId, direction: 'IN', result: 'ACCEPTED' },
        orderBy: { scannedAt: 'asc' },
      });
      const conflict = Boolean(prior && s.direction === 'IN');
      const result = conflict ? 'ALREADY_USED' : 'ACCEPTED';

      await this.prisma.client.checkIn.create({
        data: {
          ticketId: s.ticketId,
          sessionId,
          gateId: s.gateId ?? null,
          deviceId: device.id,
          direction: s.direction,
          result,
          clientScanId: s.clientScanId,
          offline: true,
          conflict,
          scannedAt: new Date(s.scannedAt),
        },
      });
      results.push({ clientScanId: s.clientScanId, result, conflict });
    }

    await this.prisma.client.scanDevice.update({
      where: { id: device.id },
      data: { lastSyncAt: new Date() },
    });

    await this.audit.log({
      organizationId: orgId,
      actorId,
      action: 'checkin.offline_sync',
      entity: 'ScanDevice',
      entityId: device.id,
      data: {
        total: results.length,
        conflicts: results.filter((r) => r.conflict).length,
      },
      req,
    });

    return {
      synced: results.length,
      conflicts: results.filter((r) => r.conflict).length,
      results,
    };
  }

  async searchTickets(orgId: string, eventId: string, q: string) {
    await this.ensureEvent(orgId, eventId);
    const clean = q.trim();
    const tickets = await this.prisma.client.ticket.findMany({
      where: {
        eventId,
        ...(clean
          ? {
              OR: [
                { serial: containsInsensitive(clean) },
                { attendee: { name: containsInsensitive(clean) } },
                { attendee: { email: containsInsensitive(clean) } },
                { attendee: { reference: containsInsensitive(clean) } },
              ],
            }
          : {}),
      },
      include: {
        attendee: { select: { name: true, reference: true, email: true, mobile: true } },
        category: { select: { name: true } },
        checkIns: { where: { direction: 'IN', result: 'ACCEPTED' }, take: 1, select: { scannedAt: true } },
      },
      orderBy: { createdAt: 'desc' },
      take: 30,
    });
    return tickets.map((t) => ({
      ticketId: t.id,
      serial: t.serial,
      status: t.status,
      categoryName: t.category.name,
      attendee: t.attendee,
      checkedInAt: t.checkIns[0]?.scannedAt ?? null,
    }));
  }

  // ───────────── Strict Evlentia-Only Ticket Scanner (Organizer & Admin) ─────────────

  async verifyOrScanApplicationTicket(
    params: {
      code: string;
      mode?: 'CHECKIN' | 'VERIFY_ONLY';
      orgId?: string | null; // null = Admin platform-wide scan
      eventId?: string | null;
      actorId: string;
    },
    req: Request,
  ) {
    const raw = (params.code ?? '').trim();
    if (!raw) {
      throw new BadRequestException('Scan a QR code or enter a ticket serial / pass reference');
    }
    const mode = params.mode === 'VERIFY_ONLY' ? 'VERIFY_ONLY' : 'CHECKIN';

    let ticketId: string | null = null;
    let revokedCredential = false;
    let qrVerified = false;

    // 1. Check for Evlentia Ed25519 signed QR token (`ev1.<payload>.<sig>`)
    if (raw.startsWith('ev1.')) {
      const verified = verifyQrToken(raw);
      if (!verified) {
        return {
          valid: false,
          code: 'NOT_EVLENTIA_TICKET',
          severity: 'error',
          message: 'Invalid or tampered QR signature — this ticket was NOT issued by Evlentia.',
          purchaser: null,
          ticket: null,
          event: null,
        };
      }
      const cred = await this.prisma.client.ticketCredential.findFirst({
        where: { OR: [{ tokenHash: sha256(raw) }, { id: verified.c }] },
      });
      if (!cred) {
        return {
          valid: false,
          code: 'NOT_EVLENTIA_TICKET',
          severity: 'error',
          message: 'Unrecognized QR credential — this ticket was NOT issued by Evlentia.',
          purchaser: null,
          ticket: null,
          event: null,
        };
      }
      ticketId = cred.ticketId;
      revokedCredential = Boolean(cred.revokedAt);
      qrVerified = true;
    } else {
      // 2. Check if it's an Evlentia pass URL (e.g. https://.../pass/EVR-XXXXXXXX?...)
      let lookup = raw;
      const passUrlMatch = raw.match(/\/pass\/([A-Za-z0-9_-]+)/i);
      if (passUrlMatch) {
        lookup = passUrlMatch[1];
      } else if (/^https?:\/\//i.test(raw)) {
        // Non-Evlentia URL QR code
        return {
          valid: false,
          code: 'NOT_EVLENTIA_TICKET',
          severity: 'error',
          message: 'External QR code rejected — only tickets issued by Evlentia can be scanned here.',
          purchaser: null,
          ticket: null,
          event: null,
        };
      }

      const found = await this.prisma.client.ticket.findFirst({
        where: {
          OR: [
            { serial: { equals: lookup, mode: 'insensitive' } },
            { attendee: { reference: { equals: lookup, mode: 'insensitive' } } },
          ],
        },
        select: { id: true },
      });
      if (!found) {
        return {
          valid: false,
          code: 'NOT_EVLENTIA_TICKET',
          severity: 'error',
          message: 'Ticket not found — only valid tickets issued by Evlentia are accepted.',
          purchaser: null,
          ticket: null,
          event: null,
        };
      }
      ticketId = found.id;
    }

    const ticket = await this.prisma.client.ticket.findUnique({
      where: { id: ticketId },
      include: {
        attendee: true,
        category: true,
        event: {
          include: {
            organization: { select: { id: true, name: true } },
            sessions: { orderBy: { position: 'asc' }, take: 1 },
          },
        },
        orderItem: {
          include: {
            order: {
              include: {
                buyer: { select: { name: true, email: true, mobile: true } },
                payments: { orderBy: { createdAt: 'desc' }, take: 1 },
              },
            },
          },
        },
        checkIns: {
          where: { direction: 'IN', result: { in: ['ACCEPTED', 'VALID'] } },
          orderBy: { scannedAt: 'asc' },
        },
      },
    });

    if (!ticket) {
      return {
        valid: false,
        code: 'NOT_EVLENTIA_TICKET',
        severity: 'error',
        message: 'Ticket not found in Evlentia records.',
        purchaser: null,
        ticket: null,
        event: null,
      };
    }

    const order = ticket.orderItem?.order ?? null;
    const payment = order?.payments?.[0] ?? null;

    const purchaserInfo = {
      name: ticket.attendee.name,
      email: ticket.attendee.email ?? order?.buyer?.email ?? null,
      mobile: ticket.attendee.mobile ?? order?.buyer?.mobile ?? null,
      reference: ticket.attendee.reference,
      attendeeStatus: ticket.attendee.status,
      registeredAt: ticket.attendee.createdAt,
      buyerName: order?.buyer?.name ?? ticket.attendee.name,
    };

    const ticketInfo = {
      id: ticket.id,
      serial: ticket.serial,
      status: ticket.status,
      categoryName: ticket.category.name,
      admitCount: ticket.admitCount,
      seatLabel: ticket.seatLabel,
      paymentStatus: payment?.status ?? (order ? order.status : 'FREE'),
      paymentProvider: payment?.provider ?? 'FREE',
      totalMinor: order?.totalMinor ?? 0,
      currency: order?.currency ?? ticket.event.currency,
      checkInCount: ticket.checkIns.length,
      firstCheckedInAt: ticket.checkIns[0]?.scannedAt ?? null,
      qrVerified,
    };

    const eventInfo = {
      id: ticket.event.id,
      title: ticket.event.title,
      slug: ticket.event.slug,
      startsAt: ticket.event.startsAt,
      endsAt: ticket.event.endsAt,
      timezone: ticket.event.timezone,
      venueName: ticket.event.venueName,
      status: ticket.event.status,
      organizationId: ticket.event.organization.id,
      organizationName: ticket.event.organization.name,
    };

    // Scope check for Organizer portal
    if (params.orgId && ticket.event.organizationId !== params.orgId) {
      return {
        valid: false,
        code: 'WRONG_ORGANIZATION',
        severity: 'error',
        message: `This Evlentia ticket belongs to another organizer (${ticket.event.organization.name}), not your organization.`,
        purchaser: purchaserInfo,
        ticket: ticketInfo,
        event: eventInfo,
      };
    }

    if (params.eventId && ticket.eventId !== params.eventId) {
      return {
        valid: false,
        code: 'WRONG_EVENT',
        severity: 'error',
        message: `This ticket is for "${ticket.event.title}", not the selected event.`,
        purchaser: purchaserInfo,
        ticket: ticketInfo,
        event: eventInfo,
      };
    }

    const now = new Date();

    if (revokedCredential) {
      return {
        valid: false,
        code: 'REVOKED_QR',
        severity: 'error',
        message: 'Revoked QR code — this pass was transferred or reissued. Do not admit.',
        purchaser: purchaserInfo,
        ticket: ticketInfo,
        event: eventInfo,
      };
    }

    if (
      ticket.status === 'CANCELLED' ||
      ticket.attendee.status === 'CANCELLED' ||
      ticket.event.status === 'CANCELLED'
    ) {
      return {
        valid: false,
        code: 'CANCELLED',
        severity: 'error',
        message:
          ticket.event.status === 'CANCELLED'
            ? 'Ticket is CANCELLED — this event has been cancelled.'
            : 'Ticket is CANCELLED — this pass is no longer valid for entry.',
        purchaser: purchaserInfo,
        ticket: ticketInfo,
        event: eventInfo,
      };
    }

    if (ticket.status === 'REFUNDED' || order?.status === 'REFUNDED') {
      return {
        valid: false,
        code: 'REFUNDED',
        severity: 'error',
        message: 'Ticket is NOT ACTIVE — this order has been refunded.',
        purchaser: purchaserInfo,
        ticket: ticketInfo,
        event: eventInfo,
      };
    }

    if (ticket.event.status === 'COMPLETED' || ticket.event.endsAt < now) {
      return {
        valid: false,
        code: 'EXPIRED',
        severity: 'warning',
        message: `Ticket is EXPIRED — "${ticket.event.title}" ended on ${ticket.event.endsAt.toLocaleString()}.`,
        purchaser: purchaserInfo,
        ticket: ticketInfo,
        event: eventInfo,
      };
    }

    if (
      ticket.status === 'PENDING_PAYMENT' ||
      payment?.status === 'PENDING_CASH' ||
      payment?.status === 'PENDING'
    ) {
      return {
        valid: false,
        code: 'NOT_ACTIVE_PAYMENT_PENDING',
        severity: 'warning',
        message: 'Ticket is NOT ACTIVE — payment is still pending (collect payment before entry).',
        purchaser: purchaserInfo,
        ticket: ticketInfo,
        event: eventInfo,
      };
    }

    if (
      ticket.status !== 'ACTIVE' &&
      ticket.status !== 'ISSUED' &&
      ticket.status !== 'CHECKED_IN'
    ) {
      return {
        valid: false,
        code: 'INACTIVE',
        severity: 'error',
        message: `Ticket is NOT ACTIVE (current status: ${ticket.status}).`,
        purchaser: purchaserInfo,
        ticket: ticketInfo,
        event: eventInfo,
      };
    }

    if (ticket.checkIns.length >= ticket.admitCount) {
      return {
        valid: false,
        code: 'ALREADY_CHECKED_IN',
        severity: 'warning',
        message: `Ticket already checked in (${ticket.checkIns.length}/${ticket.admitCount} used, first scanned ${ticket.checkIns[0]?.scannedAt.toLocaleString()}).`,
        purchaser: purchaserInfo,
        ticket: ticketInfo,
        event: eventInfo,
      };
    }

    // Ticket is VALID and ACTIVE!
    if (mode === 'CHECKIN') {
      const sessionId = ticket.event.sessions[0]?.id;
      if (sessionId) {
        const device = await this.ensureDefaultStaffAndDevice(ticket.eventId, params.actorId);
        await this.prisma.client.checkIn.create({
          data: {
            ticketId: ticket.id,
            sessionId,
            deviceId: device.id,
            direction: 'IN',
            result: 'ACCEPTED',
            clientScanId: `scan-${crypto.randomUUID()}`,
            offline: false,
            conflict: false,
            scannedAt: now,
          },
        });
      }
      await this.prisma.client.ticket.update({
        where: { id: ticket.id },
        data: { status: 'CHECKED_IN' },
      });

      await this.audit.log({
        organizationId: ticket.event.organizationId,
        actorId: params.actorId,
        action: params.orgId ? 'organizer.ticket.scan_checkin' : 'admin.ticket.scan_checkin',
        entity: 'Ticket',
        entityId: ticket.id,
        data: { serial: ticket.serial, reference: ticket.attendee.reference, qrVerified },
        req,
      });

      return {
        valid: true,
        code: 'CHECKED_IN',
        severity: 'success',
        message: `Valid Evlentia ticket — Checked in successfully! (${ticket.checkIns.length + 1}/${ticket.admitCount})`,
        purchaser: purchaserInfo,
        ticket: {
          ...ticketInfo,
          status: 'CHECKED_IN',
          checkInCount: ticket.checkIns.length + 1,
          firstCheckedInAt: ticketInfo.firstCheckedInAt ?? now,
        },
        event: eventInfo,
      };
    }

    return {
      valid: true,
      code: 'VALID_ACTIVE',
      severity: 'success',
      message: 'Valid Evlentia ticket — Active and ready for entry.',
      purchaser: purchaserInfo,
      ticket: ticketInfo,
      event: eventInfo,
    };
  }

  // ───────────── Push Notification Device Tokens ─────────────

  async registerPushToken(userId: string, input: PushTokenInput) {
    return this.prisma.client.deviceToken.upsert({
      where: { token: input.token },
      update: { userId, platform: input.platform, app: input.app, active: true, lastSeenAt: new Date() },
      create: { userId, platform: input.platform, app: input.app, token: input.token, active: true },
    });
  }

  async unregisterPushToken(userId: string, token: string) {
    await this.prisma.client.deviceToken.updateMany({
      where: { userId, token },
      data: { active: false },
    });
    return { ok: true };
  }
}

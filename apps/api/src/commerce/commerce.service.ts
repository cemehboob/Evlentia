import { promises as fs } from 'node:fs';
import path from 'node:path';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { Request } from 'express';
import sharp from 'sharp';
import {
  formatMoney,
  formatRange,
  type CouponCreateInput,
  type InventoryHoldInput,
} from '@eventora/contracts';
import { PrismaService } from '../common/prisma.service';
import { AdaptersService } from '../common/adapters.service';
import { AuditService } from '../common/audit.service';
import { QueueService } from '../common/queue.service';
import { LicenseService } from './license.service';
import { FxService } from './fx.service';
import { env } from '../common/env';

@Injectable()
export class CommerceService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly adapters: AdaptersService,
    private readonly audit: AuditService,
    private readonly queue: QueueService,
    private readonly licenses: LicenseService,
    private readonly fx: FxService,
  ) {}

  // ───────────── Organizer Logo Upload (for Dual-Corner Co-Branded Receipts) ─────────────

  async uploadOrgLogo(
    orgId: string,
    actorId: string,
    file: { buffer: Buffer; size: number; mimetype?: string } | undefined,
    req: Request,
  ) {
    if (!file || !file.buffer?.length) {
      throw new BadRequestException('Choose a PNG, JPEG, or WebP logo file');
    }
    if (file.size > 2 * 1024 * 1024) {
      throw new BadRequestException('Logo file must be 2 MB or smaller');
    }
    const pngBuffer = await sharp(file.buffer)
      .rotate()
      .resize({ width: 400, height: 160, fit: 'inside', withoutEnlargement: true })
      .png({ compressionLevel: 9 })
      .toBuffer();

    const org = await this.prisma.client.organization.findUnique({
      where: { id: orgId },
      select: { slug: true, name: true, logoKey: true },
    });
    if (!org) throw new NotFoundException('Organization not found');

    const safeSlug = (org.slug || org.name || 'organizer')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 40) || 'organizer';
    const fileName = `${safeSlug}-${orgId.slice(0, 8)}-${Date.now()}.png`;
    const isServerless = process.env.VERCEL === '1';
    const key = isServerless
      ? `data:image/png;base64,${pngBuffer.toString('base64')}`
      : `Logos/${fileName}`;

    if (!isServerless) {
      await this.adapters.storage.put(key, pngBuffer, 'image/png');

      // Also save directly in the project-root Logos/ folder when filesystem is writable
      const logosDir = path.resolve(__dirname, '../../../../Logos');
      try {
        await fs.mkdir(logosDir, { recursive: true });
        await fs.writeFile(path.join(logosDir, fileName), pngBuffer);
        if (org.logoKey && org.logoKey.startsWith('Logos/') && org.logoKey !== key) {
          const prevName = path.basename(org.logoKey);
          await fs.unlink(path.join(logosDir, prevName)).catch(() => {});
        }
      } catch {
        // Ignore if read-only
      }
      if (org.logoKey && org.logoKey.startsWith('Logos/') && org.logoKey !== key) {
        await this.adapters.storage.delete?.(org.logoKey).catch(() => {});
      }
    }

    await this.prisma.client.organization.update({
      where: { id: orgId },
      data: { logoKey: key },
    });
    await this.audit.log({
      organizationId: orgId,
      actorId,
      action: 'org.logo.upload',
      entity: 'Organization',
      entityId: orgId,
      data: { logoKey: isServerless ? `inline:${fileName}` : key },
      req,
    });
    return {
      logoKey: key,
      logoUrl: key.startsWith('data:') ? key : `${env.apiUrl}/api/v1/media/${key}`,
    };
  }

  // ───────────── Promo Codes / Coupons ─────────────

  async listCoupons(orgId: string, eventId: string) {
    const event = await this.prisma.client.event.findFirst({
      where: { id: eventId, organizationId: orgId },
      select: { id: true },
    });
    if (!event) throw new NotFoundException('Event not found');
    return this.prisma.client.coupon.findMany({
      where: { eventId },
      orderBy: { createdAt: 'desc' },
    });
  }

  async createCoupon(
    orgId: string,
    eventId: string,
    actorId: string,
    input: CouponCreateInput,
    req: Request,
  ) {
    const event = await this.prisma.client.event.findFirst({
      where: { id: eventId, organizationId: orgId },
      select: { id: true },
    });
    if (!event) throw new NotFoundException('Event not found');
    if (input.type === 'PERCENT' && input.value > 100) {
      throw new BadRequestException('Percent discount cannot exceed 100%');
    }
    const coupon = await this.prisma.client.coupon.create({
      data: {
        eventId,
        code: input.code.toUpperCase(),
        type: input.type,
        value: input.value,
        maxUses: input.maxUses ?? null,
        used: 0,
        startsAt: input.startsAt ? new Date(input.startsAt) : null,
        expiresAt: input.endsAt ? new Date(input.endsAt) : null,
        active: true,
      },
    });
    await this.audit.log({
      organizationId: orgId,
      actorId,
      action: 'event.coupon.create',
      entity: 'Coupon',
      entityId: coupon.id,
      data: { code: coupon.code, type: coupon.type, value: coupon.value },
      req,
    });
    return coupon;
  }

  async deleteCoupon(orgId: string, eventId: string, couponId: string, actorId: string, req: Request) {
    const coupon = await this.prisma.client.coupon.findFirst({
      where: { id: couponId, eventId, event: { organizationId: orgId } },
    });
    if (!coupon) throw new NotFoundException('Coupon not found');
    await this.prisma.client.coupon.delete({ where: { id: couponId } });
    await this.audit.log({
      organizationId: orgId,
      actorId,
      action: 'event.coupon.delete',
      entity: 'Coupon',
      entityId: couponId,
      req,
    });
    return { ok: true };
  }

  async validateCoupon(slug: string, code: string, subtotalMinor: number) {
    const event = await this.prisma.client.event.findUnique({
      where: { slug },
      select: { id: true, currency: true },
    });
    if (!event) throw new NotFoundException('Event not found');
    const clean = code.trim().toUpperCase();
    const coupon = await this.prisma.client.coupon.findFirst({
      where: { eventId: event.id, code: clean },
    });
    if (!coupon) throw new NotFoundException('Promo code not found');

    const now = new Date();
    if (coupon.startsAt && coupon.startsAt > now) {
      throw new BadRequestException('This promo code is not active yet');
    }
    if (!coupon.active || (coupon.expiresAt && coupon.expiresAt < now)) {
      throw new BadRequestException('This promo code has expired');
    }
    if (coupon.maxUses !== null && coupon.used >= coupon.maxUses) {
      throw new ConflictException('This promo code has reached its redemption limit');
    }

    const discountMinor =
      coupon.type === 'PERCENT'
        ? Math.min(subtotalMinor, Math.round((subtotalMinor * coupon.value) / 100))
        : Math.min(subtotalMinor, coupon.value);

    return {
      valid: true,
      couponId: coupon.id,
      code: coupon.code,
      type: coupon.type,
      value: coupon.value,
      discountMinor,
      finalMinor: Math.max(0, subtotalMinor - discountMinor),
      currency: event.currency,
    };
  }

  // ───────────── 10-Minute Inventory Holds ─────────────

  async createInventoryHold(slug: string, input: InventoryHoldInput) {
    const event = await this.prisma.client.event.findUnique({
      where: { slug },
      select: { id: true, status: true },
    });
    if (!event || !['PUBLISHED', 'SALES_OPEN'].includes(event.status)) {
      throw new BadRequestException('Registration is not open for this event');
    }

    const expiresAt = new Date(Date.now() + 10 * 60 * 1000);
    return this.prisma.client.$transaction(async (tx) => {
      const cat = await tx.ticketCategory.findFirst({
        where: { id: input.categoryId, eventId: event.id },
      });
      if (!cat) throw new NotFoundException('Ticket category not found');
      const available = cat.capacity - cat.sold - cat.held;
      if (available < input.quantity) {
        throw new ConflictException(`Only ${Math.max(0, available)} seat(s) left for ${cat.name}`);
      }
      await tx.ticketCategory.update({
        where: { id: cat.id },
        data: { held: { increment: input.quantity } },
      });
      const hold = await tx.inventoryHold.create({
        data: {
          eventId: event.id,
          categoryId: cat.id,
          quantity: input.quantity,
          sessionToken: input.sessionToken,
          expiresAt,
        },
      });
      return { holdId: hold.id, expiresAt: hold.expiresAt, quantity: hold.quantity };
    });
  }

  // ───────────── Refund / Cancellation Requests ─────────────

  async requestRefundByReference(reference: string, reason: string) {
    const attendee = await this.prisma.client.attendee.findUnique({
      where: { reference },
      include: {
        event: true,
        tickets: {
          include: {
            orderItem: { include: { order: { include: { payments: true } } } },
          },
        },
      },
    });
    if (!attendee) throw new NotFoundException('Pass not found');
    const ticket = attendee.tickets[0];
    const order = ticket?.orderItem?.order;
    const payment = order?.payments[0];
    if (!ticket || !order || !payment) {
      throw new BadRequestException('No order found for this pass');
    }
    if (order.status === 'REFUNDED' || attendee.status === 'CANCELLED') {
      throw new ConflictException('This pass has already been cancelled or refunded');
    }

    const refund = await this.prisma.client.refund.create({
      data: {
        paymentId: payment.id,
        amountMinor: order.totalMinor,
        reason,
        status: 'REQUESTED',
      },
    });

    if (attendee.email) {
      await this.queue.sendEmail({
        to: attendee.email,
        subject: `Refund / cancellation request received (${reference})`,
        text: `Hello ${attendee.name},\n\nWe received your refund/cancellation request for ${attendee.event.title} (Ref: ${reference}).\nReason: ${reason}\n\nThe organizer will review and update you shortly.`,
      });
    }

    return { ok: true, refundId: refund.id, status: refund.status };
  }

  async decideRefund(
    orgId: string,
    eventId: string,
    refundId: string,
    approve: boolean,
    actorId: string,
    req: Request,
  ) {
    const refund = await this.prisma.client.refund.findUnique({
      where: { id: refundId },
      include: {
        payment: {
          include: {
            order: {
              include: {
                event: true,
                items: { include: { tickets: { include: { attendee: true } } } },
              },
            },
          },
        },
      },
    });
    if (!refund || refund.payment.order.organizationId !== orgId || refund.payment.order.eventId !== eventId) {
      throw new NotFoundException('Refund request not found');
    }

    if (!approve) {
      const rejected = await this.prisma.client.refund.update({
        where: { id: refundId },
        data: { status: 'REJECTED' },
      });
      return rejected;
    }

    // Execute gateway refund if paid online
    if (refund.payment.status === 'PAID' && refund.payment.provider !== 'CASH' && refund.payment.provider !== 'FREE') {
      await this.adapters.payment.refundCharge(
        refund.payment.providerRef,
        refund.amountMinor,
        refund.payment.order.currency,
        refund.reason ?? undefined,
      );
    }

    const tickets = refund.payment.order.items.flatMap((i) => i.tickets);
    const ticketIds = tickets.map((t) => t.id);
    const attendeeIds = Array.from(new Set(tickets.map((t) => t.attendeeId)));
    const totalQty = refund.payment.order.items.reduce((s, i) => s + i.quantity, 0);

    await this.prisma.client.$transaction([
      this.prisma.client.refund.update({
        where: { id: refundId },
        data: { status: 'SUCCEEDED' },
      }),
      this.prisma.client.order.update({
        where: { id: refund.payment.orderId },
        data: { status: 'REFUNDED' },
      }),
      this.prisma.client.ticket.updateMany({
        where: { id: { in: ticketIds } },
        data: { status: 'REFUNDED' },
      }),
      this.prisma.client.attendee.updateMany({
        where: { id: { in: attendeeIds } },
        data: { status: 'CANCELLED' },
      }),
    ]);

    // Restore organizer license credits on refund if configured
    await this.licenses.restoreTicketsOnRefund(orgId, totalQty, refund.payment.orderId);

    await this.audit.log({
      organizationId: orgId,
      actorId,
      action: 'order.refund.approved',
      entity: 'Refund',
      entityId: refundId,
      data: { amountMinor: refund.amountMinor, orderId: refund.payment.orderId },
      req,
    });

    return { ok: true, status: 'SUCCEEDED' };
  }

  // ───────────── Dual-Corner Co-Branded PDF Receipt / Tax Invoice ─────────────

  async renderInvoicePdfBuffer(reference: string): Promise<{ filename: string; buffer: Buffer }> {
    const attendee = await this.prisma.client.attendee.findUnique({
      where: { reference },
      include: {
        event: {
          include: {
            organization: true,
          },
        },
        tickets: {
          include: {
            category: true,
            orderItem: { include: { order: { include: { payments: true } } } },
          },
        },
      },
    });
    if (!attendee) throw new NotFoundException('Pass not found');

    const ticket = attendee.tickets[0];
    const order = ticket?.orderItem?.order;
    const payment = order?.payments[0];
    const currency = order?.currency ?? attendee.event.currency;
    const totalMinor = order?.totalMinor ?? 0;
    const subtotalMinor = order?.subtotalMinor ?? totalMinor;
    const discountMinor = order?.discountMinor ?? 0;
    const feeMinor = order?.feeMinor ?? 0;
    const taxMinor = order?.taxMinor ?? 0;

    // Ensure Invoice record exists with FX snapshot
    let invoice = order
      ? await this.prisma.client.invoice.findUnique({ where: { orderId: order.id } })
      : null;
    if (order && !invoice) {
      const fxSnap = await this.fx.convertToUsdMinor(totalMinor, currency);
      invoice = await this.prisma.client.invoice.create({
        data: {
          invoiceNumber: `INV-${reference}`,
          orderId: order.id,
          organizationId: attendee.event.organizationId,
          eventId: attendee.eventId,
          buyerName: attendee.name,
          buyerEmail: attendee.email,
          currency,
          subtotalMinor,
          discountMinor,
          feeMinor,
          taxMinor,
          totalMinor,
          baseUsdMinor: order.baseUsdMinor ?? fxSnap.usdMinor,
          exchangeRateUsed: order.exchangeRateUsed ?? fxSnap.rateFromUsd,
          locale: 'en',
        },
      });
    }

    // Load BOTH logos: EvlentiaLogo.png (Corner 1) + Organizer Logo (Corner 2)
    let evlentiaLogo: Buffer | null = null;
    try {
      evlentiaLogo = await fs.readFile(path.resolve(__dirname, '../../../../EvlentiaLogo.png'));
    } catch {
      evlentiaLogo = null;
    }

    let orgLogo: Buffer | null = null;
    if (attendee.event.organization.logoKey) {
      const lk = attendee.event.organization.logoKey;
      if (lk.startsWith('data:')) {
        const b64 = lk.slice(lk.indexOf(',') + 1);
        orgLogo = Buffer.from(b64, 'base64');
      } else {
        const obj = await this.adapters.storage.get(lk);
        if (obj) orgLogo = obj.body;
      }
    }

    const loadPdfkit = (globalThis as { __evlentiaExternals?: { loadPdfkit?: () => Promise<any> } })
      .__evlentiaExternals?.loadPdfkit;
    const PDFDocument = loadPdfkit ? await loadPdfkit() : (await import('pdfkit')).default;
    const buffer = await new Promise<Buffer>((resolve, reject) => {
      const doc = new PDFDocument({ size: 'A4', margin: 48 });
      const chunks: Buffer[] = [];
      doc.on('data', (c: Buffer) => chunks.push(c));
      doc.on('end', () => resolve(Buffer.concat(chunks)));
      doc.on('error', reject);

      const pageW = doc.page.width - 96;

      // Top-Left Corner: Evlentia Logo
      if (evlentiaLogo) {
        doc.image(evlentiaLogo, 48, 36, { fit: [120, 44] });
      } else {
        doc.fillColor('#0B2472').fontSize(18).text('Evlentia', 48, 42);
      }

      // Top-Right Corner: Event Planner's Uploaded Logo (or Organizer Name)
      if (orgLogo) {
        doc.image(orgLogo, doc.page.width - 48 - 120, 36, { fit: [120, 44], align: 'right' });
      } else {
        doc
          .fillColor('#0B2472')
          .fontSize(12)
          .text(attendee.event.organization.name, doc.page.width - 248, 46, {
            width: 200,
            align: 'right',
          });
      }

      doc.moveTo(48, 92).lineTo(doc.page.width - 48, 92).strokeColor('#0A6CF0').lineWidth(2).stroke();

      doc.fillColor('#0B2472').fontSize(18).text('Official Ticket Receipt & Tax Invoice', 48, 108);
      doc
        .fillColor('#526085')
        .fontSize(9.5)
        .text(
          `Invoice #: ${invoice?.invoiceNumber ?? `INV-${reference}`}   ·   Issued: ${new Date(invoice?.issuedAt ?? Date.now()).toISOString().slice(0, 10)}   ·   Ref: ${reference}`,
          48,
          132,
        );

      doc.moveDown(1.5);
      doc.fillColor('#0B2472').fontSize(11).text('Event Details', 48);
      doc
        .fillColor('#1E293B')
        .fontSize(10)
        .text(`Event: ${attendee.event.title}`)
        .text(`Organizer: ${attendee.event.organization.name}`)
        .text(
          `Schedule: ${formatRange(attendee.event.startsAt, attendee.event.endsAt, attendee.event.timezone)}`,
        )
        .text(
          `Venue: ${[attendee.event.venueName, attendee.event.city, attendee.event.country].filter(Boolean).join(', ') || 'Online'}`,
        );

      doc.moveDown(1);
      doc.fillColor('#0B2472').fontSize(11).text('Attendee & Ticket', 48);
      doc
        .fillColor('#1E293B')
        .fontSize(10)
        .text(`Attendee: ${attendee.name}`)
        .text(`Email: ${attendee.email ?? '—'}   ·   Mobile: ${attendee.mobile ?? '—'}`)
        .text(
          `Ticket Category: ${ticket?.category.name ?? 'General Admission'}   ·   Serial: ${ticket?.serial ?? '—'}`,
        )
        .text(
          `Payment Method: ${payment?.provider ?? 'FREE'}   ·   Status: ${payment?.status ?? 'PAID'}`,
        );

      doc.moveDown(1.2);
      const boxY = doc.y;
      doc.rect(48, boxY, pageW, 118).fillAndStroke('#F5F7FC', '#D5DFEE');
      doc.fillColor('#0B2472').fontSize(11).text('Payment Summary', 62, boxY + 12);
      doc
        .fillColor('#1E293B')
        .fontSize(10)
        .text(`Subtotal: ${formatMoney(subtotalMinor, currency)}`, 62, boxY + 32)
        .text(`Discount: -${formatMoney(discountMinor, currency)}`, 62, boxY + 48)
        .text(
          `Fees & Tax: ${formatMoney(feeMinor + taxMinor, currency)}`,
          62,
          boxY + 64,
        );
      doc
        .fillColor('#0A6CF0')
        .fontSize(13)
        .text(`Total Paid: ${totalMinor > 0 ? formatMoney(totalMinor, currency) : 'FREE'}`, 62, boxY + 86);

      if (invoice?.baseUsdMinor && currency !== 'USD') {
        doc
          .fillColor('#526085')
          .fontSize(8.5)
          .text(
            `USD Base Equivalent: ${formatMoney(invoice.baseUsdMinor, 'USD')} (FX Rate: 1 USD = ${invoice.exchangeRateUsed} ${currency})`,
            280,
            boxY + 90,
            { width: pageW - 246, align: 'right' },
          );
      }

      doc
        .fillColor('#64748B')
        .fontSize(8.5)
        .text(
          'Evlentia — One Platform. Every Event.  |  Co-branded Official Receipt',
          48,
          doc.page.height - 60,
          { width: pageW, align: 'center' },
        );

      doc.end();
    });

    return {
      filename: `evlentia-receipt-${reference}.pdf`,
      buffer,
    };
  }
}

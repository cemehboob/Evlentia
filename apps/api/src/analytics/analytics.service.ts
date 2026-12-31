import { Injectable, NotFoundException } from '@nestjs/common';
import {
  calcAverageOrderValueMinor,
  calcCheckInRate,
  calcConversionRate,
  calcDeliveryRate,
  calcNetRevenueMinor,
  calcNoShowRate,
  calcPercentDelta,
  type AnalyticsFilter,
} from '@eventora/contracts';
import { PrismaService } from '../common/prisma.service';

export interface DateRange {
  from: Date;
  to: Date;
  prevFrom: Date;
  prevTo: Date;
}

@Injectable()
export class AnalyticsService {
  constructor(private readonly prisma: PrismaService) {}

  resolveRange(filter: Partial<AnalyticsFilter>): DateRange {
    const now = new Date();
    const to = filter.to ? new Date(filter.to) : now;
    let from: Date;
    if (filter.preset === 'custom' && filter.from) {
      from = new Date(filter.from);
    } else if (filter.preset === '7d') {
      from = new Date(to.getTime() - 7 * 86400_000);
    } else if (filter.preset === '90d') {
      from = new Date(to.getTime() - 90 * 86400_000);
    } else if (filter.preset === '365d') {
      from = new Date(to.getTime() - 365 * 86400_000);
    } else if (filter.preset === 'all') {
      from = new Date('2020-01-01T00:00:00Z');
    } else {
      // default 30d
      from = new Date(to.getTime() - 30 * 86400_000);
    }
    const span = Math.max(86400_000, to.getTime() - from.getTime());
    return {
      from,
      to,
      prevFrom: new Date(from.getTime() - span),
      prevTo: new Date(from.getTime()),
    };
  }

  private dayKey(d: Date): string {
    return d.toISOString().slice(0, 10);
  }

  // ───────────── 1. Organizer Overview ─────────────

  async getOrganizerOverview(orgId: string, filter: Partial<AnalyticsFilter>) {
    const range = this.resolveRange(filter);
    const eventWhere: Record<string, unknown> = { organizationId: orgId };
    if (filter.eventId) eventWhere.id = filter.eventId;
    if (filter.currency) eventWhere.currency = filter.currency.toUpperCase();

    const [org, events, ordersCur, ordersPrev, ticketsCur, ticketsPrev, checkInsCur, deliveries, sandboxMsgs] =
      await Promise.all([
        this.prisma.client.organization.findUnique({ where: { id: orgId } }),
        this.prisma.client.event.findMany({
          where: eventWhere,
          include: {
            ticketCategories: true,
            _count: { select: { attendees: { where: { status: 'REGISTERED' } }, tickets: true } },
          },
          orderBy: { startsAt: 'asc' },
        }),
        this.prisma.client.order.findMany({
          where: {
            organizationId: orgId,
            ...(filter.eventId ? { eventId: filter.eventId } : {}),
            ...(filter.currency ? { currency: filter.currency.toUpperCase() } : {}),
            createdAt: { gte: range.from, lte: range.to },
          },
          include: { payments: { include: { refunds: true } }, items: true },
        }),
        this.prisma.client.order.findMany({
          where: {
            organizationId: orgId,
            ...(filter.eventId ? { eventId: filter.eventId } : {}),
            ...(filter.currency ? { currency: filter.currency.toUpperCase() } : {}),
            createdAt: { gte: range.prevFrom, lt: range.prevTo },
          },
          include: { payments: { include: { refunds: true } } },
        }),
        this.prisma.client.ticket.count({
          where: {
            event: { organizationId: orgId, ...(filter.eventId ? { id: filter.eventId } : {}) },
            createdAt: { gte: range.from, lte: range.to },
          },
        }),
        this.prisma.client.ticket.count({
          where: {
            event: { organizationId: orgId, ...(filter.eventId ? { id: filter.eventId } : {}) },
            createdAt: { gte: range.prevFrom, lt: range.prevTo },
          },
        }),
        this.prisma.client.checkIn.count({
          where: {
            ticket: { event: { organizationId: orgId, ...(filter.eventId ? { id: filter.eventId } : {}) } },
            result: 'VALID',
            scannedAt: { gte: range.from, lte: range.to },
          },
        }),
        this.prisma.client.delivery.findMany({
          where: {
            template: { organizationId: orgId },
            createdAt: { gte: range.from, lte: range.to },
          },
          select: { status: true },
        }),
        this.prisma.client.sandboxMessage.count({
          where: { createdAt: { gte: range.from, lte: range.to } },
        }),
      ]);

    // Group revenue strictly per currency (never add across currencies!)
    const byCurrency = new Map<
      string,
      {
        currency: string;
        grossMinor: number;
        discountMinor: number;
        taxMinor: number;
        feeMinor: number;
        refundMinor: number;
        netMinor: number;
        pendingCashMinor: number;
        paidOrders: number;
      }
    >();

    const ensureCur = (c: string) => {
      let row = byCurrency.get(c);
      if (!row) {
        row = {
          currency: c,
          grossMinor: 0,
          discountMinor: 0,
          taxMinor: 0,
          feeMinor: 0,
          refundMinor: 0,
          netMinor: 0,
          pendingCashMinor: 0,
          paidOrders: 0,
        };
        byCurrency.set(c, row);
      }
      return row;
    };

    const dailyTickets = new Map<string, number>();
    const dailyRevenue = new Map<string, number>();
    const primaryCurrency = filter.currency?.toUpperCase() ?? org?.currency ?? 'USD';

    for (const o of ordersCur) {
      const row = ensureCur(o.currency);
      const refunded = o.payments.reduce(
        (s, p) => s + p.refunds.reduce((rs, r) => rs + (r.status === 'SUCCEEDED' ? r.amountMinor : 0), 0),
        0,
      );
      if (o.status === 'PAID') {
        row.grossMinor += o.subtotalMinor;
        row.discountMinor += o.discountMinor;
        row.taxMinor += o.taxMinor;
        row.feeMinor += o.feeMinor;
        row.refundMinor += refunded;
        row.paidOrders += 1;
      } else if (o.status === 'PENDING_CASH') {
        row.pendingCashMinor += o.totalMinor;
      }

      const dk = this.dayKey(o.createdAt);
      const qty = o.items.reduce((s, it) => s + it.quantity, 0);
      dailyTickets.set(dk, (dailyTickets.get(dk) ?? 0) + qty);
      if (o.currency === primaryCurrency && o.status === 'PAID') {
        dailyRevenue.set(dk, (dailyRevenue.get(dk) ?? 0) + o.totalMinor);
      }
    }

    for (const row of byCurrency.values()) {
      row.netMinor = calcNetRevenueMinor(row);
    }

    const prevNetPrimary = ordersPrev
      .filter((o) => o.currency === primaryCurrency && o.status === 'PAID')
      .reduce((s, o) => s + calcNetRevenueMinor({ grossMinor: o.subtotalMinor, discountMinor: o.discountMinor, feeMinor: o.feeMinor }), 0);

    const curPrimary = byCurrency.get(primaryCurrency) ?? ensureCur(primaryCurrency);

    const totalCapacity = events.reduce(
      (s, e) => s + (e.capacity ?? e.ticketCategories.reduce((cs, c) => cs + c.capacity, 0)),
      0,
    );
    const totalSold = events.reduce((s, e) => s + e._count.tickets, 0);

    const sentCount = deliveries.length || sandboxMsgs;
    const deliveredCount = deliveries.length
      ? deliveries.filter((d) => ['DELIVERED', 'READ', 'OPENED', 'SENT'].includes(d.status)).length
      : sandboxMsgs;

    // Build 14-point sparklines
    const sparkDays: string[] = [];
    for (let i = 13; i >= 0; i--) {
      sparkDays.push(this.dayKey(new Date(range.to.getTime() - i * 86400_000)));
    }

    return {
      organizationId: orgId,
      timezone: events[0]?.timezone ?? 'UTC',
      primaryCurrency,
      lastUpdated: new Date().toISOString(),
      range: { from: range.from.toISOString(), to: range.to.toISOString() },
      currencies: Array.from(byCurrency.values()),
      kpis: {
        ticketsSold: {
          value: ticketsCur,
          deltaPct: calcPercentDelta(ticketsCur, ticketsPrev),
          sparkline: sparkDays.map((d) => dailyTickets.get(d) ?? 0),
        },
        grossRevenueMinor: {
          value: curPrimary.grossMinor,
          currency: primaryCurrency,
          deltaPct: calcPercentDelta(curPrimary.netMinor, prevNetPrimary),
          sparkline: sparkDays.map((d) => dailyRevenue.get(d) ?? 0),
        },
        netRevenueMinor: {
          value: curPrimary.netMinor,
          currency: primaryCurrency,
          deltaPct: calcPercentDelta(curPrimary.netMinor, prevNetPrimary),
          sparkline: sparkDays.map((d) => dailyRevenue.get(d) ?? 0),
        },
        pendingCashMinor: {
          value: curPrimary.pendingCashMinor,
          currency: primaryCurrency,
        },
        refundsMinor: {
          value: curPrimary.refundMinor,
          currency: primaryCurrency,
        },
        checkIns: {
          value: checkInsCur,
          ratePct: calcCheckInRate(checkInsCur, ticketsCur),
        },
        deliveryRatePct: calcDeliveryRate(deliveredCount, sentCount),
        capacityUsedPct: totalCapacity > 0 ? Math.round((totalSold / totalCapacity) * 1000) / 10 : 0,
        totalCapacity,
        totalSold,
      },
      events: events.map((e) => ({
        id: e.id,
        title: e.title,
        slug: e.slug,
        status: e.status,
        currency: e.currency,
        timezone: e.timezone,
        startsAt: e.startsAt,
        capacity: e.capacity,
        ticketsIssued: e._count.tickets,
        attendees: e._count.attendees,
      })),
    };
  }

  // ───────────── 2. Sales & Revenue (with drill-down, heatmap, waterfall, treemap, funnel) ─────────────

  async getSalesReport(orgId: string, filter: Partial<AnalyticsFilter>) {
    const range = this.resolveRange(filter);
    const org = await this.prisma.client.organization.findUnique({ where: { id: orgId } });
    const currency = filter.currency?.toUpperCase() ?? org?.currency ?? 'USD';

    const orderWhere: Record<string, unknown> = {
      organizationId: orgId,
      currency,
      createdAt: { gte: range.from, lte: range.to },
    };
    if (filter.eventId) orderWhere.eventId = filter.eventId;
    if (filter.status) orderWhere.status = filter.status;

    const [orders, analyticsEvents] = await Promise.all([
      this.prisma.client.order.findMany({
        where: orderWhere,
        include: {
          event: { select: { id: true, title: true, slug: true, currency: true, timezone: true } },
          items: { include: { category: { select: { id: true, name: true } } } },
          payments: { include: { refunds: true } },
        },
        orderBy: { createdAt: 'desc' },
      }),
      this.prisma.client.analyticsEvent.findMany({
        where: {
          organizationId: orgId,
          ...(filter.eventId ? { eventId: filter.eventId } : {}),
          createdAt: { gte: range.from, lte: range.to },
        },
        select: { eventType: true, buyerCountry: true, createdAt: true },
      }),
    ]);

    // Time series (combo: tickets + revenue)
    const seriesMap = new Map<string, { date: string; tickets: number; revenueMinor: number; orders: number }>();
    const byEventMap = new Map<string, { eventId: string; title: string; tickets: number; revenueMinor: number }>();
    const byCategoryMap = new Map<string, { categoryId: string; name: string; eventId: string; tickets: number; revenueMinor: number }>();
    const byMethodMap = new Map<string, { name: string; value: number; count: number }>();
    const byStatusMap = new Map<string, { name: string; value: number; count: number }>();
    const heatmapMap = new Map<string, number>(); // "dow-hour" -> count
    const countryMap = new Map<string, number>();

    let grossMinor = 0;
    let discountMinor = 0;
    let taxMinor = 0;
    let feeMinor = 0;
    let refundMinor = 0;
    let paidOrders = 0;
    let totalTickets = 0;

    for (const o of orders) {
      const dk = this.dayKey(o.createdAt);
      const qty = o.items.reduce((s, it) => s + it.quantity, 0);
      totalTickets += qty;

      const sRow = seriesMap.get(dk) ?? { date: dk, tickets: 0, revenueMinor: 0, orders: 0 };
      sRow.tickets += qty;
      sRow.orders += 1;
      if (o.status === 'PAID') sRow.revenueMinor += o.totalMinor;
      seriesMap.set(dk, sRow);

      const evRow = byEventMap.get(o.eventId) ?? {
        eventId: o.eventId,
        title: o.event.title,
        tickets: 0,
        revenueMinor: 0,
      };
      evRow.tickets += qty;
      if (o.status === 'PAID') evRow.revenueMinor += o.totalMinor;
      byEventMap.set(o.eventId, evRow);

      for (const it of o.items) {
        if (filter.categoryId && it.categoryId !== filter.categoryId) continue;
        const cRow = byCategoryMap.get(it.categoryId) ?? {
          categoryId: it.categoryId,
          name: it.category.name,
          eventId: o.eventId,
          tickets: 0,
          revenueMinor: 0,
        };
        cRow.tickets += it.quantity;
        if (o.status === 'PAID') cRow.revenueMinor += it.unitPriceMinor * it.quantity;
        byCategoryMap.set(it.categoryId, cRow);
      }

      const provider = o.payments[0]?.provider ?? 'FREE';
      const mRow = byMethodMap.get(provider) ?? { name: provider, value: 0, count: 0 };
      mRow.value += o.totalMinor;
      mRow.count += 1;
      byMethodMap.set(provider, mRow);

      const stRow = byStatusMap.get(o.status) ?? { name: o.status, value: 0, count: 0 };
      stRow.value += o.totalMinor;
      stRow.count += 1;
      byStatusMap.set(o.status, stRow);

      const dow = o.createdAt.getUTCDay();
      const hr = o.createdAt.getUTCHours();
      const hk = `${dow}-${hr}`;
      heatmapMap.set(hk, (heatmapMap.get(hk) ?? 0) + qty);

      const refunded = o.payments.reduce(
        (s, p) => s + p.refunds.reduce((rs, r) => rs + (r.status === 'SUCCEEDED' ? r.amountMinor : 0), 0),
        0,
      );
      if (o.status === 'PAID') {
        grossMinor += o.subtotalMinor;
        discountMinor += o.discountMinor;
        taxMinor += o.taxMinor;
        feeMinor += o.feeMinor;
        refundMinor += refunded;
        paidOrders += 1;
      }
    }

    for (const ev of analyticsEvents) {
      if (ev.buyerCountry) {
        countryMap.set(ev.buyerCountry, (countryMap.get(ev.buyerCountry) ?? 0) + 1);
      }
    }

    const netMinor = calcNetRevenueMinor({ grossMinor, discountMinor, refundMinor, feeMinor });
    const aovMinor = calcAverageOrderValueMinor(grossMinor, paidOrders);

    // Funnel counts
    const pageViews = analyticsEvents.filter((e) => e.eventType === 'PAGE_VIEW').length;
    const selects = analyticsEvents.filter((e) => e.eventType === 'TICKET_SELECT').length;
    const checkouts = analyticsEvents.filter((e) => e.eventType === 'CHECKOUT_START').length;
    const paymentSubmits = orders.length;
    const issued = orders.filter((o) => ['PAID', 'PENDING_CASH'].includes(o.status)).length;

    const heatmap: [number, number, number][] = [];
    for (const [k, count] of heatmapMap.entries()) {
      const [dow, hr] = k.split('-').map(Number);
      heatmap.push([hr, dow, count]);
    }

    return {
      currency,
      lastUpdated: new Date().toISOString(),
      summary: {
        grossMinor,
        discountMinor,
        taxMinor,
        feeMinor,
        refundMinor,
        netMinor,
        averageOrderValueMinor: aovMinor,
        paidOrders,
        totalOrders: orders.length,
        totalTickets,
        conversionRatePct: calcConversionRate(issued, pageViews),
      },
      timeSeries: Array.from(seriesMap.values()).sort((a, b) => a.date.localeCompare(b.date)),
      byEvent: Array.from(byEventMap.values()).sort((a, b) => b.revenueMinor - a.revenueMinor),
      byCategory: Array.from(byCategoryMap.values()).sort((a, b) => b.tickets - a.tickets),
      byPaymentMethod: Array.from(byMethodMap.values()).slice(0, 6),
      byPaymentStatus: Array.from(byStatusMap.values()).slice(0, 6),
      waterfall: [
        { name: 'Gross Sales', value: grossMinor },
        { name: 'Discounts', value: -discountMinor },
        { name: 'Taxes', value: taxMinor },
        { name: 'Refunds', value: -refundMinor },
        { name: 'Fees', value: -feeMinor },
        { name: 'Net Revenue', value: netMinor },
      ],
      funnel: [
        { stage: 'Page views', value: Math.max(pageViews, issued) },
        { stage: 'Ticket selected', value: Math.max(selects, issued) },
        { stage: 'Checkout started', value: Math.max(checkouts, paymentSubmits) },
        { stage: 'Payment submitted', value: paymentSubmits },
        { stage: 'Pass issued', value: issued },
      ],
      heatmap,
      byCountry: Array.from(countryMap.entries()).map(([country, count]) => ({ country, count })),
      orders: orders.slice(0, 100).map((o) => ({
        id: o.id,
        createdAt: o.createdAt,
        eventTitle: o.event.title,
        status: o.status,
        currency: o.currency,
        totalMinor: o.totalMinor,
        provider: o.payments[0]?.provider ?? 'FREE',
        tickets: o.items.reduce((s, it) => s + it.quantity, 0),
        categories: o.items.map((it) => it.category.name).join(', '),
      })),
    };
  }

  // ───────────── 3. Payments & Refunds ─────────────

  async getPaymentsReport(orgId: string, filter: Partial<AnalyticsFilter>) {
    const range = this.resolveRange(filter);
    const payments = await this.prisma.client.payment.findMany({
      where: {
        order: {
          organizationId: orgId,
          ...(filter.eventId ? { eventId: filter.eventId } : {}),
          ...(filter.currency ? { currency: filter.currency.toUpperCase() } : {}),
        },
        createdAt: { gte: range.from, lte: range.to },
      },
      include: {
        order: { select: { id: true, currency: true, status: true, totalMinor: true, event: { select: { title: true } } } },
        refunds: true,
      },
      orderBy: { createdAt: 'desc' },
    });

    const byStatus = new Map<string, { status: string; count: number; amountMinor: number }>();
    const byProvider = new Map<string, { provider: string; count: number; amountMinor: number }>();
    let totalOrderMinor = 0;
    let totalPaymentMinor = 0;
    let totalRefundMinor = 0;

    for (const p of payments) {
      const s = byStatus.get(p.status) ?? { status: p.status, count: 0, amountMinor: 0 };
      s.count += 1;
      s.amountMinor += p.amountMinor;
      byStatus.set(p.status, s);

      const pr = byProvider.get(p.provider) ?? { provider: p.provider, count: 0, amountMinor: 0 };
      pr.count += 1;
      pr.amountMinor += p.amountMinor;
      byProvider.set(p.provider, pr);

      totalOrderMinor += p.order.totalMinor;
      totalPaymentMinor += p.amountMinor;
      totalRefundMinor += p.refunds.reduce((rs, r) => rs + r.amountMinor, 0);
    }

    return {
      lastUpdated: new Date().toISOString(),
      reconciliation: {
        totalOrderMinor,
        totalPaymentMinor,
        totalRefundMinor,
        differenceMinor: totalOrderMinor - totalPaymentMinor,
        reconciled: totalOrderMinor === totalPaymentMinor,
      },
      byStatus: Array.from(byStatus.values()).slice(0, 6),
      byProvider: Array.from(byProvider.values()).slice(0, 6),
      recent: payments.slice(0, 50).map((p) => ({
        id: p.id,
        provider: p.provider,
        providerRef: p.providerRef,
        status: p.status,
        amountMinor: p.amountMinor,
        currency: p.order.currency,
        eventTitle: p.order.event.title,
        createdAt: p.createdAt,
      })),
    };
  }

  // ───────────── 4. Attendance & Gates ─────────────

  async getAttendanceReport(orgId: string, filter: Partial<AnalyticsFilter>) {
    const eventWhere: Record<string, unknown> = { organizationId: orgId };
    if (filter.eventId) eventWhere.id = filter.eventId;

    const [sessions, tickets, checkIns, gates] = await Promise.all([
      this.prisma.client.eventSession.findMany({
        where: { event: eventWhere },
        orderBy: { startsAt: 'asc' },
      }),
      this.prisma.client.ticket.count({ where: { event: eventWhere } }),
      this.prisma.client.checkIn.findMany({
        where: {
          ticket: { event: eventWhere },
          ...(filter.gateId ? { gateId: filter.gateId } : {}),
        },
        include: { gate: { select: { id: true, name: true } } },
        orderBy: { scannedAt: 'asc' },
      }),
      this.prisma.client.gate.findMany({
        where: { event: eventWhere },
        select: { id: true, name: true, offlineAllowed: true },
      }),
    ]);

    const now = new Date();
    const allSessionsEnded = sessions.length > 0 && sessions.every((s) => s.endsAt < now);

    const uniqueCheckedIn = new Set<string>();
    let insideNow = 0;
    let reentries = 0;
    let offlineConflicts = 0;
    const rejectedByReason = new Map<string, number>();
    const gateCounts = new Map<string, { gate: string; valid: number; rejected: number }>();
    const bucket15Map = new Map<string, number>();

    for (const g of gates) {
      gateCounts.set(g.name, { gate: g.name, valid: 0, rejected: 0 });
    }

    for (const c of checkIns) {
      const gName = c.gate?.name ?? 'Main Gate';
      const gRow = gateCounts.get(gName) ?? { gate: gName, valid: 0, rejected: 0 };

      if (c.conflict) offlineConflicts += 1;

      if (c.result === 'VALID') {
        gRow.valid += 1;
        if (c.direction === 'OUT') {
          insideNow = Math.max(0, insideNow - 1);
        } else {
          if (uniqueCheckedIn.has(c.ticketId)) reentries += 1;
          uniqueCheckedIn.add(c.ticketId);
          insideNow += 1;

          // 15-minute arrival bucket
          const ms = Math.floor(c.scannedAt.getTime() / (15 * 60_000)) * (15 * 60_000);
          const label = new Date(ms).toISOString().slice(11, 16);
          bucket15Map.set(label, (bucket15Map.get(label) ?? 0) + 1);
        }
      } else {
        gRow.rejected += 1;
        rejectedByReason.set(c.result, (rejectedByReason.get(c.result) ?? 0) + 1);
      }
      gateCounts.set(gName, gRow);
    }

    const checkedInCount = uniqueCheckedIn.size;
    let cumulative = 0;
    const arrivals15m = Array.from(bucket15Map.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([time, arrivals]) => {
        cumulative += arrivals;
        return { time, arrivals, cumulative };
      });

    return {
      lastUpdated: new Date().toISOString(),
      kpis: {
        issuedTickets: tickets,
        checkedIn: checkedInCount,
        insideNow,
        reentries,
        offlineConflicts,
        checkInRatePct: calcCheckInRate(checkedInCount, tickets),
        noShowRatePct: calcNoShowRate(tickets, checkedInCount, allSessionsEnded),
        noShowAvailable: allSessionsEnded,
      },
      arrivals15m,
      gatePerformance: Array.from(gateCounts.values()),
      rejectedByReason: Array.from(rejectedByReason.entries()).map(([reason, count]) => ({
        reason,
        count,
      })),
    };
  }

  // ───────────── 5. Invitations & Delivery ─────────────

  async getDeliveryReport(orgId: string, filter: Partial<AnalyticsFilter>) {
    const range = this.resolveRange(filter);
    const [deliveries, sandboxMsgs] = await Promise.all([
      this.prisma.client.delivery.findMany({
        where: {
          template: { organizationId: orgId },
          createdAt: { gte: range.from, lte: range.to },
        },
        select: { channel: true, status: true },
      }),
      this.prisma.client.sandboxMessage.findMany({
        where: { createdAt: { gte: range.from, lte: range.to } },
        select: { channel: true },
      }),
    ]);

    const channels = ['email', 'whatsapp', 'sms'];
    const byChannel = channels.map((ch) => {
      const rows = deliveries.filter((d) => d.channel.toLowerCase() === ch);
      const sbCount = sandboxMsgs.filter((m) => m.channel.toLowerCase() === ch).length;
      const sent = rows.length || sbCount;
      const delivered = rows.length
        ? rows.filter((r) => ['DELIVERED', 'READ', 'OPENED', 'SENT'].includes(r.status)).length
        : sbCount;
      const read = rows.filter((r) => ['READ', 'OPENED'].includes(r.status)).length;
      const failed = rows.filter((r) => ['FAILED', 'BOUNCED'].includes(r.status)).length;
      return { channel: ch.toUpperCase(), sent, delivered, read, failed };
    });

    const totalSent = byChannel.reduce((s, c) => s + c.sent, 0);
    const totalDelivered = byChannel.reduce((s, c) => s + c.delivered, 0);
    const totalRead = byChannel.reduce((s, c) => s + c.read, 0);
    const totalFailed = byChannel.reduce((s, c) => s + c.failed, 0);

    return {
      lastUpdated: new Date().toISOString(),
      summary: {
        sent: totalSent,
        delivered: totalDelivered,
        read: totalRead,
        failed: totalFailed,
        deliveryRatePct: calcDeliveryRate(totalDelivered, totalSent),
      },
      byChannel,
      funnel: [
        { stage: 'Sent', value: totalSent },
        { stage: 'Delivered', value: totalDelivered },
        { stage: 'Opened / Read', value: totalRead },
      ],
    };
  }

  // ───────────── 6. Coupons & Promoters ─────────────

  async getPromotersReport(orgId: string, filter: Partial<AnalyticsFilter>) {
    const eventWhere: Record<string, unknown> = { organizationId: orgId };
    if (filter.eventId) eventWhere.id = filter.eventId;

    const [coupons, links] = await Promise.all([
      this.prisma.client.coupon.findMany({
        where: { event: eventWhere },
        include: {
          orders: { where: { status: 'PAID' }, select: { discountMinor: true, totalMinor: true } },
        },
        orderBy: { used: 'desc' },
      }),
      this.prisma.client.promoterLink.findMany({
        where: { event: eventWhere },
        include: {
          user: { select: { name: true, email: true } },
          orders: { where: { status: 'PAID' }, select: { totalMinor: true } },
          commissions: true,
        },
      }),
    ]);

    return {
      lastUpdated: new Date().toISOString(),
      coupons: coupons.map((c) => ({
        id: c.id,
        code: c.code,
        type: c.type,
        value: c.value,
        used: c.used,
        maxUses: c.maxUses,
        active: c.active,
        discountMinor: c.orders.reduce((s, o) => s + o.discountMinor, 0),
        salesMinor: c.orders.reduce((s, o) => s + o.totalMinor, 0),
      })),
      promoters: links
        .map((l) => {
          const salesCount = l.orders.length;
          const salesMinor = l.orders.reduce((s, o) => s + o.totalMinor, 0);
          const commissionDueMinor = l.commissions
            .filter((cm) => !cm.payoutId)
            .reduce((s, cm) => s + cm.amountMinor, 0);
          const commissionPaidMinor = l.commissions
            .filter((cm) => Boolean(cm.payoutId))
            .reduce((s, cm) => s + cm.amountMinor, 0);
          return {
            id: l.id,
            code: l.code,
            name: l.user.name,
            salesCount,
            salesMinor,
            target: l.target,
            targetPct: l.target ? Math.min(100, Math.round((salesCount / l.target) * 1000) / 10) : null,
            commissionDueMinor,
            commissionPaidMinor,
          };
        })
        .sort((a, b) => b.salesMinor - a.salesMinor),
    };
  }

  // ───────────── 7. Admin Platform Analytics ─────────────

  async getAdminPlatformReport(filter: Partial<AnalyticsFilter>) {
    const range = this.resolveRange(filter);
    const [orgs, events, orders, ledger, reportsOpen] = await Promise.all([
      this.prisma.client.organization.findMany({
        include: { _count: { select: { events: true, orders: true } } },
      }),
      this.prisma.client.event.findMany({
        include: {
          organization: { select: { name: true } },
          _count: { select: { tickets: true, attendees: { where: { status: 'REGISTERED' } } } },
        },
      }),
      this.prisma.client.order.findMany({
        where: {
          ...(filter.organizationId ? { organizationId: filter.organizationId } : {}),
          createdAt: { gte: range.from, lte: range.to },
        },
        include: {
          organization: { select: { id: true, name: true } },
          payments: true,
        },
      }),
      this.prisma.client.ledgerEntry.findMany({
        where: { createdAt: { gte: range.from, lte: range.to } },
      }),
      this.prisma.client.moderationReport.count({ where: { status: 'OPEN' } }),
    ]);

    const volumeByCurrency = new Map<
      string,
      { currency: string; grossMinor: number; feeMinor: number; pendingCashMinor: number; orders: number }
    >();
    const dailyOrders = new Map<string, number>();
    const orgVolume = new Map<string, { name: string; orders: number; grossMinor: number }>();

    for (const o of orders) {
      const c = volumeByCurrency.get(o.currency) ?? {
        currency: o.currency,
        grossMinor: 0,
        feeMinor: 0,
        pendingCashMinor: 0,
        orders: 0,
      };
      c.orders += 1;
      if (o.status === 'PAID') {
        c.grossMinor += o.totalMinor;
        c.feeMinor += o.feeMinor;
      } else if (o.status === 'PENDING_CASH') {
        c.pendingCashMinor += o.totalMinor;
      }
      volumeByCurrency.set(o.currency, c);

      const dk = this.dayKey(o.createdAt);
      dailyOrders.set(dk, (dailyOrders.get(dk) ?? 0) + 1);

      const ov = orgVolume.get(o.organizationId) ?? {
        name: o.organization.name,
        orders: 0,
        grossMinor: 0,
      };
      ov.orders += 1;
      if (o.status === 'PAID') ov.grossMinor += o.totalMinor;
      orgVolume.set(o.organizationId, ov);
    }

    return {
      lastUpdated: new Date().toISOString(),
      counts: {
        organizersTotal: orgs.length,
        organizersVerified: orgs.filter((o) => o.verificationStatus === 'VERIFIED').length,
        verificationQueue: orgs.filter((o) => o.verificationStatus === 'PENDING').length,
        liveEvents: events.filter((e) => ['PUBLISHED', 'SALES_OPEN'].includes(e.status)).length,
        totalEvents: events.length,
        openModerationReports: reportsOpen,
        creditsIssued: ledger.reduce((s, l) => s + Math.max(0, l.credits), 0),
      },
      volumeByCurrency: Array.from(volumeByCurrency.values()),
      dailyOrders: Array.from(dailyOrders.entries())
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([date, count]) => ({ date, count })),
      topOrganizers: Array.from(orgVolume.values())
        .sort((a, b) => b.orders - a.orders)
        .slice(0, 10),
      topEvents: events
        .map((e) => ({
          id: e.id,
          title: e.title,
          organization: e.organization.name,
          tickets: e._count.tickets,
          attendees: e._count.attendees,
        }))
        .sort((a, b) => b.attendees - a.attendees)
        .slice(0, 10),
    };
  }

  // ───────────── 8. Public Funnel Event Tracking ─────────────

  async trackEvent(
    slug: string,
    input: {
      eventType: 'PAGE_VIEW' | 'TICKET_SELECT' | 'CHECKOUT_START';
      sessionId?: string;
      buyerCountry?: string;
      channel?: string;
    },
  ) {
    const event = await this.prisma.client.event.findUnique({
      where: { slug },
      select: { id: true, organizationId: true },
    });
    if (!event) throw new NotFoundException('Event not found');

    await this.prisma.client.analyticsEvent.create({
      data: {
        organizationId: event.organizationId,
        eventId: event.id,
        sessionId: input.sessionId ?? null,
        eventType: input.eventType,
        buyerCountry: input.buyerCountry ?? null,
        channel: input.channel ?? 'web',
      },
    });
    return { ok: true };
  }
}

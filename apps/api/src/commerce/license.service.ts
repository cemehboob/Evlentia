import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { Request } from 'express';
import type {
  AdminGrantLicenseInput,
  PurchaseLicenseInput,
  TicketLicensePackageInput,
  TicketRateTierInput,
} from '@eventora/contracts';
import { PrismaService } from '../common/prisma.service';
import { AuditService } from '../common/audit.service';
import { FxService } from './fx.service';

@Injectable()
export class LicenseService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly fx: FxService,
  ) {}

  async getLicensePolicy() {
    const row = await this.prisma.client.platformSetting.findUnique({
      where: { key: 'platform' },
    });
    const val = (row?.value ?? {}) as {
      enforceTicketLicense?: boolean;
      countFreeTicketsInLicense?: boolean;
      restoreLicenseOnRefund?: boolean;
      defaultTrialTickets?: number;
      minCustomTicketPurchase?: number;
    };
    return {
      enforceTicketLicense: val.enforceTicketLicense !== false,
      countFreeTicketsInLicense: val.countFreeTicketsInLicense !== false,
      restoreLicenseOnRefund: val.restoreLicenseOnRefund !== false,
      defaultTrialTickets: typeof val.defaultTrialTickets === 'number' ? val.defaultTrialTickets : 25,
      minCustomTicketPurchase:
        typeof val.minCustomTicketPurchase === 'number' ? val.minCustomTicketPurchase : 25,
    };
  }

  async ensureOrgLicense(organizationId: string) {
    const existing = await this.prisma.client.organizationLicense.findUnique({
      where: { organizationId },
    });
    if (existing) return existing;
    const policy = await this.getLicensePolicy();
    const created = await this.prisma.client.organizationLicense.create({
      data: {
        organizationId,
        ticketsAllocated: policy.defaultTrialTickets,
        ticketsUsed: 0,
      },
    });
    if (policy.defaultTrialTickets > 0) {
      await this.prisma.client.licenseLedger.create({
        data: {
          organizationId,
          type: 'GRANT',
          ticketsDelta: policy.defaultTrialTickets,
          paymentStatus: 'PAID',
          paymentMethod: 'ADMIN_GRANT',
          note: 'Default welcome trial ticket credits',
        },
      });
    }
    return created;
  }

  // ───────────── Admin Rate Tiers & Packages (Effective-Dated) ─────────────

  private getEffectiveStatus(
    active: boolean,
    startDate: Date,
    endDate: Date | null,
    now = new Date(),
  ): 'ACTIVE' | 'SCHEDULED' | 'ENDED' | 'INACTIVE' {
    if (!active) return 'INACTIVE';
    if (startDate > now) return 'SCHEDULED';
    if (endDate && endDate < now) return 'ENDED';
    return 'ACTIVE';
  }

  private effectiveWhere(now = new Date()) {
    return {
      active: true,
      startDate: { lte: now },
      OR: [{ endDate: null }, { endDate: { gte: now } }],
    };
  }

  async listRateTiers(onlyEffective = false) {
    const now = new Date();
    const rows = await this.prisma.client.ticketRateTier.findMany({
      where: onlyEffective ? this.effectiveWhere(now) : {},
      orderBy: [{ minTickets: 'asc' }, { startDate: 'desc' }],
    });
    return rows.map((t) => ({
      ...t,
      effectiveStatus: this.getEffectiveStatus(t.active, t.startDate, t.endDate, now),
    }));
  }

  async createRateTier(actorId: string, input: TicketRateTierInput, req: Request) {
    const startDate = input.startDate ? new Date(input.startDate) : new Date();
    const endDate = input.endDate ? new Date(input.endDate) : null;
    if (endDate && endDate <= startDate) {
      throw new BadRequestException('End date must be after start date');
    }
    const tier = await this.prisma.client.ticketRateTier.create({
      data: {
        minTickets: input.minTickets,
        maxTickets: input.maxTickets ?? null,
        pricePerTicketUsdMinor: input.pricePerTicketUsdMinor,
        startDate,
        endDate,
        active: input.active ?? true,
      },
    });
    await this.audit.log({
      actorId,
      action: 'admin.license.rate_tier_create',
      entity: 'TicketRateTier',
      entityId: tier.id,
      data: { ...input, startDate: startDate.toISOString(), endDate: endDate?.toISOString() ?? null },
      req,
    });
    return tier;
  }

  async endRateTier(id: string, endDateIso: string | undefined, actorId: string, req: Request) {
    const existing = await this.prisma.client.ticketRateTier.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException('Rate tier not found');
    const endDate = endDateIso ? new Date(endDateIso) : new Date();
    const updated = await this.prisma.client.ticketRateTier.update({
      where: { id },
      data: { endDate },
    });
    await this.audit.log({
      actorId,
      action: 'admin.license.rate_tier_end',
      entity: 'TicketRateTier',
      entityId: id,
      data: { endDate: endDate.toISOString() },
      req,
    });
    return updated;
  }

  async deleteRateTier(id: string, actorId: string, req: Request) {
    await this.prisma.client.ticketRateTier.delete({ where: { id } });
    await this.audit.log({
      actorId,
      action: 'admin.license.rate_tier_delete',
      entity: 'TicketRateTier',
      entityId: id,
      req,
    });
    return { ok: true };
  }

  async listPackages(onlyEffective = false) {
    const now = new Date();
    const rows = await this.prisma.client.ticketLicensePackage.findMany({
      where: onlyEffective ? this.effectiveWhere(now) : {},
      orderBy: [{ sortOrder: 'asc' }, { ticketCount: 'asc' }, { startDate: 'desc' }],
    });
    return rows.map((p) => ({
      ...p,
      effectiveStatus: this.getEffectiveStatus(p.active, p.startDate, p.endDate, now),
    }));
  }

  async createPackage(actorId: string, input: TicketLicensePackageInput, req: Request) {
    const startDate = input.startDate ? new Date(input.startDate) : new Date();
    const endDate = input.endDate ? new Date(input.endDate) : null;
    if (endDate && endDate <= startDate) {
      throw new BadRequestException('End date must be after start date');
    }
    const pkg = await this.prisma.client.ticketLicensePackage.create({
      data: {
        name: input.name,
        description: input.description ?? null,
        ticketCount: input.ticketCount,
        priceUsdMinor: input.priceUsdMinor,
        startDate,
        endDate,
        active: input.active ?? true,
        sortOrder: input.sortOrder ?? 0,
      },
    });
    await this.audit.log({
      actorId,
      action: 'admin.license.package_create',
      entity: 'TicketLicensePackage',
      entityId: pkg.id,
      data: {
        name: pkg.name,
        ticketCount: pkg.ticketCount,
        priceUsdMinor: pkg.priceUsdMinor,
        startDate: startDate.toISOString(),
        endDate: endDate?.toISOString() ?? null,
      },
      req,
    });
    return pkg;
  }

  async endPackage(id: string, endDateIso: string | undefined, actorId: string, req: Request) {
    const existing = await this.prisma.client.ticketLicensePackage.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException('Ticket license package not found');
    const endDate = endDateIso ? new Date(endDateIso) : new Date();
    const updated = await this.prisma.client.ticketLicensePackage.update({
      where: { id },
      data: { endDate },
    });
    await this.audit.log({
      actorId,
      action: 'admin.license.package_end',
      entity: 'TicketLicensePackage',
      entityId: id,
      data: { endDate: endDate.toISOString() },
      req,
    });
    return updated;
  }

  async deletePackage(id: string, actorId: string, req: Request) {
    await this.prisma.client.ticketLicensePackage.delete({ where: { id } });
    await this.audit.log({
      actorId,
      action: 'admin.license.package_delete',
      entity: 'TicketLicensePackage',
      entityId: id,
      req,
    });
    return { ok: true };
  }

  // ───────────── Custom Number-Based Quote ─────────────

  async quoteCustomTickets(ticketCount: number, currency = 'USD') {
    const policy = await this.getLicensePolicy();
    if (!Number.isInteger(ticketCount) || ticketCount < policy.minCustomTicketPurchase) {
      throw new BadRequestException(
        `Minimum custom ticket license purchase is ${policy.minCustomTicketPurchase} tickets`,
      );
    }
    const now = new Date();
    const tiers = await this.prisma.client.ticketRateTier.findMany({
      where: this.effectiveWhere(now),
      orderBy: [{ startDate: 'desc' }, { minTickets: 'asc' }],
    });
    const matched =
      tiers.find(
        (t) => ticketCount >= t.minTickets && (t.maxTickets === null || ticketCount <= t.maxTickets),
      ) ?? tiers[tiers.length - 1];

    const unitRateUsdMinor = matched?.pricePerTicketUsdMinor ?? 25;
    const totalUsdMinor = ticketCount * unitRateUsdMinor;
    const fx = await this.fx.convertUsdMinor(totalUsdMinor, currency);
    const unitFx = await this.fx.convertUsdMinor(unitRateUsdMinor, currency);

    return {
      ticketCount,
      tierId: matched?.id ?? null,
      unitRateUsdMinor,
      unitRateLocalMinor: unitFx.localMinor,
      totalUsdMinor,
      currency: fx.currency,
      exchangeRateUsed: fx.rateFromUsd,
      localAmountMinor: fx.localMinor,
    };
  }

  // ───────────── Organizer Wallet & Purchasing ─────────────

  async getOrganizationWallet(orgId: string) {
    const org = await this.prisma.client.organization.findUnique({
      where: { id: orgId },
      select: { id: true, name: true, currency: true, logoKey: true },
    });
    if (!org) throw new NotFoundException('Organization not found');

    const [license, policy, packages, rateTiers, ledger] = await Promise.all([
      this.ensureOrgLicense(orgId),
      this.getLicensePolicy(),
      this.listPackages(true),
      this.listRateTiers(true),
      this.prisma.client.licenseLedger.findMany({
        where: { organizationId: orgId },
        orderBy: { createdAt: 'desc' },
        take: 30,
      }),
    ]);

    const rate = await this.fx.getRateFromUsd(org.currency);
    const packagesWithLocal = await Promise.all(
      packages.map(async (p) => {
        const fx = await this.fx.convertUsdMinor(p.priceUsdMinor, org.currency);
        return {
          ...p,
          localCurrency: fx.currency,
          localAmountMinor: fx.localMinor,
          exchangeRateUsed: fx.rateFromUsd,
        };
      }),
    );

    const ticketsRemaining = Math.max(0, license.ticketsAllocated - license.ticketsUsed);

    return {
      organization: org,
      policy,
      currency: org.currency,
      exchangeRateFromUsd: rate,
      wallet: {
        ...license,
        ticketsRemaining,
      },
      packages: packagesWithLocal,
      rateTiers: rateTiers.filter((t) => t.active),
      ledger,
    };
  }

  async purchaseLicense(
    orgId: string,
    actorId: string,
    input: PurchaseLicenseInput,
    req: Request,
  ) {
    const license = await this.ensureOrgLicense(orgId);
    if (license.suspended) {
      throw new ForbiddenException('Organization license is suspended. Contact platform admin.');
    }

    let ticketCount: number;
    let unitRateUsdMinor: number;
    let totalUsdMinor: number;
    let referenceId: string | null = null;
    let note = input.note ?? '';

    if (input.packageId) {
      const now = new Date();
      const pkg = await this.prisma.client.ticketLicensePackage.findUnique({
        where: { id: input.packageId },
      });
      if (
        !pkg ||
        !pkg.active ||
        pkg.startDate > now ||
        (pkg.endDate && pkg.endDate < now)
      ) {
        throw new NotFoundException('This ticket license package is not currently active for new sales');
      }
      ticketCount = pkg.ticketCount;
      totalUsdMinor = pkg.priceUsdMinor;
      unitRateUsdMinor = Math.round(pkg.priceUsdMinor / pkg.ticketCount);
      referenceId = pkg.id;
      note = note || `Package purchase: ${pkg.name} (${pkg.ticketCount} tickets)`;
    } else {
      const quote = await this.quoteCustomTickets(input.ticketCount!, input.currency);
      ticketCount = quote.ticketCount;
      unitRateUsdMinor = quote.unitRateUsdMinor;
      totalUsdMinor = quote.totalUsdMinor;
      note = note || `Custom ticket purchase: ${ticketCount} tickets`;
    }

    const fx = await this.fx.convertUsdMinor(totalUsdMinor, input.currency);
    const isInstantPaid = input.paymentMethod === 'ONLINE';

    const entry = await this.prisma.client.$transaction(async (tx) => {
      const created = await tx.licenseLedger.create({
        data: {
          organizationId: orgId,
          type: 'PURCHASE',
          ticketsDelta: ticketCount,
          unitRateUsdMinor,
          totalUsdMinor,
          currency: fx.currency,
          localAmountMinor: fx.localMinor,
          exchangeRateUsed: fx.rateFromUsd,
          paymentStatus: isInstantPaid ? 'PAID' : 'PENDING',
          paymentMethod: input.paymentMethod,
          note,
          actorId,
          referenceId,
        },
      });
      if (isInstantPaid) {
        await tx.organizationLicense.update({
          where: { organizationId: orgId },
          data: { ticketsAllocated: { increment: ticketCount } },
        });
      }
      return created;
    });

    await this.audit.log({
      organizationId: orgId,
      actorId,
      action: 'org.license.purchase',
      entity: 'LicenseLedger',
      entityId: entry.id,
      data: {
        ticketCount,
        totalUsdMinor,
        currency: fx.currency,
        localAmountMinor: fx.localMinor,
        paymentStatus: entry.paymentStatus,
      },
      req,
    });

    return entry;
  }

  // ───────────── Admin Organization License Control ─────────────

  async listAllOrgLicenses() {
    const orgs = await this.prisma.client.organization.findMany({
      orderBy: { createdAt: 'desc' },
      select: { id: true, name: true, slug: true, country: true, currency: true, status: true },
    });
    const licenses = await this.prisma.client.organizationLicense.findMany();
    const byOrg = new Map(licenses.map((l) => [l.organizationId, l]));
    const pendingPurchases = await this.prisma.client.licenseLedger.findMany({
      where: { paymentStatus: 'PENDING' },
      orderBy: { createdAt: 'desc' },
      take: 50,
    });
    return {
      organizations: orgs.map((o) => {
        const l = byOrg.get(o.id);
        const allocated = l?.ticketsAllocated ?? 0;
        const used = l?.ticketsUsed ?? 0;
        return {
          ...o,
          ticketsAllocated: allocated,
          ticketsUsed: used,
          ticketsRemaining: Math.max(0, allocated - used),
          suspended: l?.suspended ?? false,
          exempt: l?.exempt ?? false,
        };
      }),
      pendingPurchases,
    };
  }

  async adminGrantOrAdjust(
    orgId: string,
    actorId: string,
    input: AdminGrantLicenseInput,
    req: Request,
  ) {
    await this.ensureOrgLicense(orgId);
    const entry = await this.prisma.client.$transaction(async (tx) => {
      const created = await tx.licenseLedger.create({
        data: {
          organizationId: orgId,
          type: input.ticketsDelta >= 0 ? 'GRANT' : 'ADJUSTMENT',
          ticketsDelta: input.ticketsDelta,
          paymentStatus: input.markPaid ? 'PAID' : 'PENDING',
          paymentMethod: input.paymentMethod,
          note: input.note ?? 'Admin license adjustment',
          actorId,
        },
      });
      if (input.markPaid) {
        await tx.organizationLicense.update({
          where: { organizationId: orgId },
          data: { ticketsAllocated: { increment: input.ticketsDelta } },
        });
      }
      return created;
    });

    await this.audit.log({
      organizationId: orgId,
      actorId,
      action: 'admin.license.grant',
      entity: 'LicenseLedger',
      entityId: entry.id,
      data: { ticketsDelta: input.ticketsDelta, note: input.note },
      req,
    });
    return entry;
  }

  async adminMarkLedgerPaid(ledgerId: string, actorId: string, req: Request) {
    const ledger = await this.prisma.client.licenseLedger.findUnique({ where: { id: ledgerId } });
    if (!ledger) throw new NotFoundException('License purchase record not found');
    if (ledger.paymentStatus === 'PAID') return ledger;

    await this.ensureOrgLicense(ledger.organizationId);
    const updated = await this.prisma.client.$transaction(async (tx) => {
      const row = await tx.licenseLedger.update({
        where: { id: ledgerId },
        data: { paymentStatus: 'PAID' },
      });
      await tx.organizationLicense.update({
        where: { organizationId: ledger.organizationId },
        data: { ticketsAllocated: { increment: ledger.ticketsDelta } },
      });
      return row;
    });

    await this.audit.log({
      organizationId: ledger.organizationId,
      actorId,
      action: 'admin.license.approve_payment',
      entity: 'LicenseLedger',
      entityId: ledgerId,
      data: { ticketsDelta: ledger.ticketsDelta },
      req,
    });
    return updated;
  }

  async adminToggleSuspend(orgId: string, suspended: boolean, actorId: string, req: Request) {
    await this.ensureOrgLicense(orgId);
    const updated = await this.prisma.client.organizationLicense.update({
      where: { organizationId: orgId },
      data: { suspended },
    });
    await this.audit.log({
      organizationId: orgId,
      actorId,
      action: suspended ? 'admin.license.suspend' : 'admin.license.unsuspend',
      entity: 'OrganizationLicense',
      entityId: updated.id,
      req,
    });
    return updated;
  }

  // ───────────── Checkout Enforcement Hook ─────────────

  async consumeTicketsForCheckout(
    organizationId: string,
    quantity: number,
    isFreeTicket: boolean,
    referenceId: string,
  ) {
    const policy = await this.getLicensePolicy();
    if (!policy.enforceTicketLicense) return;
    if (isFreeTicket && !policy.countFreeTicketsInLicense) return;

    const lic = await this.ensureOrgLicense(organizationId);
    if (lic.exempt) return;
    if (lic.suspended) {
      throw new ForbiddenException(
        'Ticket issuing is paused because this organizer license is suspended.',
      );
    }
    const remaining = lic.ticketsAllocated - lic.ticketsUsed;
    if (remaining < quantity) {
      throw new ForbiddenException(
        'This organizer has reached their ticket license limit. Please contact the event organizer.',
      );
    }

    await this.prisma.client.$transaction([
      this.prisma.client.organizationLicense.update({
        where: { organizationId },
        data: { ticketsUsed: { increment: quantity } },
      }),
      this.prisma.client.licenseLedger.create({
        data: {
          organizationId,
          type: 'USAGE',
          ticketsDelta: -quantity,
          paymentStatus: 'PAID',
          note: `Issued ${quantity} ticket(s) (${referenceId})`,
          referenceId,
        },
      }),
    ]);
  }

  async restoreTicketsOnRefund(organizationId: string, quantity: number, referenceId: string) {
    const policy = await this.getLicensePolicy();
    if (!policy.restoreLicenseOnRefund) return;
    const lic = await this.prisma.client.organizationLicense.findUnique({
      where: { organizationId },
    });
    if (!lic) return;
    const decrement = Math.min(quantity, lic.ticketsUsed);
    if (decrement <= 0) return;

    await this.prisma.client.$transaction([
      this.prisma.client.organizationLicense.update({
        where: { organizationId },
        data: { ticketsUsed: { decrement } },
      }),
      this.prisma.client.licenseLedger.create({
        data: {
          organizationId,
          type: 'REFUND_RESTORE',
          ticketsDelta: decrement,
          paymentStatus: 'PAID',
          note: `Restored ${decrement} ticket credit(s) on refund (${referenceId})`,
          referenceId,
        },
      }),
    ]);
  }
}

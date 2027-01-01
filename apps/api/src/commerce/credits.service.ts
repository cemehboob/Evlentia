import crypto from 'node:crypto';
import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { Request } from 'express';
import { Prisma } from '@eventora/db';
import type {
  CreditAdjustInput,
  CreditPackInput,
  CreditPolicyUpdateInput,
  CreditPurchaseInput,
  CreditReferralInput,
} from '@eventora/contracts';
import { PrismaService } from '../common/prisma.service';
import { AuditService } from '../common/audit.service';
import { FxService } from './fx.service';
import { env } from '../common/env';

const GLOBAL_POLICY_ID = 'global';

function localDayKey(date: Date, timeZone: string): string {
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(date);
  } catch {
    return date.toISOString().slice(0, 10);
  }
}

/**
 * Returns the UTC timestamp of the next local midnight in `timeZone`
 * so daily free grants expire cleanly at the end of the local day.
 */
function endOfLocalDayUtc(now: Date, timeZone: string): Date {
  const today = localDayKey(now, timeZone);
  // Step forward in 15-minute increments up to 26 hours to find the exact local date rollover
  let cursor = new Date(now.getTime());
  for (let i = 0; i < 104; i += 1) {
    cursor = new Date(cursor.getTime() + 15 * 60 * 1000);
    if (localDayKey(cursor, timeZone) !== today) {
      return cursor;
    }
  }
  return new Date(now.getTime() + 24 * 60 * 60 * 1000);
}

@Injectable()
export class CreditsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly fx: FxService,
  ) {}

  // ───────────── Policy Management (A-17, A-18, A-19, A-22) ─────────────

  async ensureGlobalPolicy() {
    const existing = await this.prisma.client.creditPolicy.findUnique({
      where: { id: GLOBAL_POLICY_ID },
    });
    if (existing) return existing;
    return this.prisma.client.creditPolicy.create({
      data: {
        id: GLOBAL_POLICY_ID,
        organizationId: null,
        unitMode: 'TICKETS',
        dailyFreeEnabled: true,
        dailyFreeQuota: 20,
        consumptionOrder: 'FREE_FIRST',
        resetTimezone: 'Asia/Bahrain',
        lowBalanceThreshold: 10,
        refundReturnEnabled: true,
        welcomeBonusCredits: 300,
        welcomeBonusDays: 90,
        referralBonusCredits: 100,
        referralMinCheckins: 20,
        firstPurchaseBonusPct: 20,
        communityDailyBonus: 50,
        creditWeights: { free: 1, paid: 1, vip: 2 },
        applyDailyQuotaImmediately: false,
      },
    });
  }

  async getEffectivePolicy(organizationId?: string) {
    const globalPolicy = await this.ensureGlobalPolicy();
    if (!organizationId) {
      return { policy: globalPolicy, hasOrgOverride: false, communityVerified: false };
    }
    const [override, org] = await Promise.all([
      this.prisma.client.creditPolicy.findUnique({ where: { organizationId } }),
      this.prisma.client.organization.findUnique({
        where: { id: organizationId },
        select: { communityVerified: true },
      }),
    ]);
    const merged = override ?? globalPolicy;
    const communityVerified = Boolean(org?.communityVerified);
    const effectiveDailyQuota = merged.dailyFreeEnabled
      ? merged.dailyFreeQuota + (communityVerified ? merged.communityDailyBonus : 0)
      : 0;
    return {
      policy: {
        ...merged,
        effectiveDailyQuota,
      },
      hasOrgOverride: Boolean(override),
      communityVerified,
    };
  }

  async listPolicies() {
    const globalPolicy = await this.ensureGlobalPolicy();
    const overrides = await this.prisma.client.creditPolicy.findMany({
      where: { organizationId: { not: null } },
      orderBy: { updatedAt: 'desc' },
    });
    return { global: globalPolicy, overrides };
  }

  async upsertPolicy(actorId: string, input: CreditPolicyUpdateInput, req: Request) {
    const orgId = input.organizationId ?? null;
    const data = {
      ...(input.unitMode !== undefined ? { unitMode: input.unitMode } : {}),
      ...(input.dailyFreeEnabled !== undefined ? { dailyFreeEnabled: input.dailyFreeEnabled } : {}),
      ...(input.dailyFreeQuota !== undefined ? { dailyFreeQuota: input.dailyFreeQuota } : {}),
      ...(input.consumptionOrder !== undefined ? { consumptionOrder: input.consumptionOrder } : {}),
      ...(input.resetTimezone !== undefined ? { resetTimezone: input.resetTimezone } : {}),
      ...(input.lowBalanceThreshold !== undefined
        ? { lowBalanceThreshold: input.lowBalanceThreshold }
        : {}),
      ...(input.refundReturnEnabled !== undefined
        ? { refundReturnEnabled: input.refundReturnEnabled }
        : {}),
      ...(input.welcomeBonusCredits !== undefined
        ? { welcomeBonusCredits: input.welcomeBonusCredits }
        : {}),
      ...(input.welcomeBonusDays !== undefined ? { welcomeBonusDays: input.welcomeBonusDays } : {}),
      ...(input.referralBonusCredits !== undefined
        ? { referralBonusCredits: input.referralBonusCredits }
        : {}),
      ...(input.referralMinCheckins !== undefined
        ? { referralMinCheckins: input.referralMinCheckins }
        : {}),
      ...(input.firstPurchaseBonusPct !== undefined
        ? { firstPurchaseBonusPct: input.firstPurchaseBonusPct }
        : {}),
      ...(input.communityDailyBonus !== undefined
        ? { communityDailyBonus: input.communityDailyBonus }
        : {}),
      ...(input.creditWeights !== undefined ? { creditWeights: input.creditWeights } : {}),
      ...(input.applyDailyQuotaImmediately !== undefined
        ? { applyDailyQuotaImmediately: input.applyDailyQuotaImmediately }
        : {}),
    };

    let saved;
    if (!orgId) {
      await this.ensureGlobalPolicy();
      saved = await this.prisma.client.creditPolicy.update({
        where: { id: GLOBAL_POLICY_ID },
        data,
      });
    } else {
      const base = await this.ensureGlobalPolicy();
      saved = await this.prisma.client.creditPolicy.upsert({
        where: { organizationId: orgId },
        update: data,
        create: {
          organizationId: orgId,
          unitMode: input.unitMode ?? base.unitMode,
          dailyFreeEnabled: input.dailyFreeEnabled ?? base.dailyFreeEnabled,
          dailyFreeQuota: input.dailyFreeQuota ?? base.dailyFreeQuota,
          consumptionOrder: input.consumptionOrder ?? base.consumptionOrder,
          resetTimezone: input.resetTimezone ?? base.resetTimezone,
          lowBalanceThreshold: input.lowBalanceThreshold ?? base.lowBalanceThreshold,
          refundReturnEnabled: input.refundReturnEnabled ?? base.refundReturnEnabled,
          welcomeBonusCredits: input.welcomeBonusCredits ?? base.welcomeBonusCredits,
          welcomeBonusDays: input.welcomeBonusDays ?? base.welcomeBonusDays,
          referralBonusCredits: input.referralBonusCredits ?? base.referralBonusCredits,
          referralMinCheckins: input.referralMinCheckins ?? base.referralMinCheckins,
          firstPurchaseBonusPct: input.firstPurchaseBonusPct ?? base.firstPurchaseBonusPct,
          communityDailyBonus: input.communityDailyBonus ?? base.communityDailyBonus,
          creditWeights: (input.creditWeights ?? base.creditWeights ?? { free: 1, paid: 1, vip: 2 }) as Prisma.InputJsonValue,
          applyDailyQuotaImmediately:
            input.applyDailyQuotaImmediately ?? base.applyDailyQuotaImmediately,
        },
      });
    }

    await this.audit.log({
      actorId,
      organizationId: orgId,
      action: 'admin.credit_policy.update',
      entity: 'CreditPolicy',
      entityId: saved.id,
      data: input,
      req,
    });
    return saved;
  }

  // ───────────── Wallet Lazy Daily Grant & Expiry Sync ─────────────

  private async lockWalletTx(
    tx: Prisma.TransactionClient,
    organizationId: string,
  ) {
    // Ensure wallet exists before locking
    await tx.creditWallet.upsert({
      where: { organizationId },
      update: {},
      create: { organizationId, accountType: 'FREE' },
    });

    if (env.dbProvider === 'mysql') {
      await tx.$queryRaw`SELECT id FROM CreditWallet WHERE organizationId = ${organizationId} FOR UPDATE`;
    } else {
      await tx.$queryRaw`SELECT "id" FROM "CreditWallet" WHERE "organizationId" = ${organizationId} FOR UPDATE`;
    }

    return tx.creditWallet.findUniqueOrThrow({ where: { organizationId } });
  }

  private static readonly TX_OPTS = { maxWait: 10_000, timeout: 20_000 };

  private async syncWalletTx(
    tx: Prisma.TransactionClient,
    organizationId: string,
    now = new Date(),
    preloadedPolicy?: Awaited<ReturnType<CreditsService['getEffectivePolicy']>>['policy'],
  ) {
    const wallet = await this.lockWalletTx(tx, organizationId);
    const policy = preloadedPolicy ?? (await this.getEffectivePolicy(organizationId)).policy;
    const today = localDayKey(now, policy.resetTimezone);

    // 1. Expire any grants whose expiresAt <= now (including previous days' DAILY_FREE grants)
    const expirable = await tx.creditGrant.findMany({
      where: {
        walletId: wallet.id,
        remainingAmount: { gt: 0 },
        expiredAt: null,
        OR: [
          { expiresAt: { lte: now } },
          { bucket: 'DAILY_FREE', grantDayKey: { not: today } },
        ],
      },
    });

    for (const grant of expirable) {
      const lost = grant.remainingAmount;
      await tx.creditGrant.update({
        where: { id: grant.id },
        data: { remainingAmount: 0, expiredAt: now },
      });
      await tx.creditTransaction.create({
        data: {
          walletId: wallet.id,
          organizationId,
          grantId: grant.id,
          bucket: grant.bucket,
          type: 'EXPIRE',
          amount: -lost,
          balanceAfter: 0,
          referenceType: 'SYSTEM',
          referenceId: grant.grantDayKey ?? grant.id,
          reason:
            grant.bucket === 'DAILY_FREE'
              ? `Daily free quota expired at end of ${grant.grantDayKey}`
              : 'Credit grant expired',
        },
      });
    }

    // 2. Grant today's non-accumulating daily free quota idempotently (unique [organizationId, grantDayKey])
    const effectiveDailyQuota = Number(
      'effectiveDailyQuota' in policy ? policy.effectiveDailyQuota : policy.dailyFreeQuota,
    );
    if (policy.dailyFreeEnabled && effectiveDailyQuota > 0) {
      const existingToday = await tx.creditGrant.findUnique({
        where: { organizationId_grantDayKey: { organizationId, grantDayKey: today } },
      });
      if (!existingToday) {
        const expiresAt = endOfLocalDayUtc(now, policy.resetTimezone);
        const createdGrant = await tx.creditGrant.create({
          data: {
            walletId: wallet.id,
            organizationId,
            bucket: 'DAILY_FREE',
            source: 'DAILY_FREE',
            initialAmount: effectiveDailyQuota,
            remainingAmount: effectiveDailyQuota,
            grantDayKey: today,
            expiresAt,
            note: `Daily free quota for ${today} (${policy.resetTimezone})`,
          },
        });
        await tx.creditTransaction.create({
          data: {
            walletId: wallet.id,
            organizationId,
            grantId: createdGrant.id,
            bucket: 'DAILY_FREE',
            type: 'GRANT',
            amount: effectiveDailyQuota,
            balanceAfter: effectiveDailyQuota,
            referenceType: 'SYSTEM',
            referenceId: today,
            idempotencyKey: `daily-free:${organizationId}:${today}`,
            reason: `Daily free quota (${today})`,
          },
        });
      }
    }

    // 3. Recompute wallet summary balances from live grants so balances always reconcile 100%
    const liveGrants = await tx.creditGrant.findMany({
      where: { walletId: wallet.id, remainingAmount: { gt: 0 }, expiredAt: null },
    });
    const dailyFreeRemaining = liveGrants
      .filter((g) => g.bucket === 'DAILY_FREE' && g.grantDayKey === today)
      .reduce((s, g) => s + g.remainingAmount, 0);
    const promotionalBalance = liveGrants
      .filter((g) => g.bucket === 'PROMOTIONAL')
      .reduce((s, g) => s + g.remainingAmount, 0);
    const purchasedBalance = liveGrants
      .filter((g) => g.bucket === 'PURCHASED')
      .reduce((s, g) => s + g.remainingAmount, 0);

    const updatedWallet = await tx.creditWallet.update({
      where: { id: wallet.id },
      data: {
        dailyFreeDate: today,
        dailyFreeGranted: policy.dailyFreeEnabled ? effectiveDailyQuota : 0,
        dailyFreeRemaining,
        promotionalBalance,
        purchasedBalance,
      },
    });

    return {
      wallet: updatedWallet,
      policy,
      today,
      nextResetAt: endOfLocalDayUtc(now, policy.resetTimezone),
    };
  }

  // ───────────── Organizer Wallet & Pre-Publish Estimator (O-23, O-25) ─────────────

  async getOrgWallet(organizationId: string) {
    const now = new Date();
    const { policy: preloadedPolicy } = await this.getEffectivePolicy(organizationId);
    const result = await this.prisma.client.$transaction(
      (tx) => this.syncWalletTx(tx, organizationId, now, preloadedPolicy),
      CreditsService.TX_OPTS,
    );

    const [activeGrants, recentTransactions, org] = await Promise.all([
      this.prisma.client.creditGrant.findMany({
        where: { walletId: result.wallet.id, remainingAmount: { gt: 0 }, expiredAt: null },
        orderBy: [{ expiresAt: 'asc' }, { createdAt: 'asc' }],
      }),
      this.prisma.client.creditTransaction.findMany({
        where: { walletId: result.wallet.id },
        orderBy: { createdAt: 'desc' },
        take: 40,
      }),
      this.prisma.client.organization.findUnique({
        where: { id: organizationId },
        select: {
          id: true,
          name: true,
          referralCode: true,
          referredByOrgId: true,
          communityVerified: true,
          hidePoweredBy: true,
        },
      }),
    ]);

    // Ensure the org has a referral code
    let referralCode = org?.referralCode ?? null;
    if (org && !referralCode) {
      referralCode = `EVL-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
      await this.prisma.client.organization.update({
        where: { id: organizationId },
        data: { referralCode },
      });
    }

    const totalAvailable =
      result.wallet.dailyFreeRemaining +
      result.wallet.promotionalBalance +
      result.wallet.purchasedBalance;

    return {
      wallet: {
        ...result.wallet,
        totalAvailable,
        lowBalance: totalAvailable <= result.policy.lowBalanceThreshold,
        zeroBalance: totalAvailable <= 0,
      },
      policy: {
        unitMode: result.policy.unitMode,
        consumptionOrder: result.policy.consumptionOrder,
        dailyFreeEnabled: result.policy.dailyFreeEnabled,
        dailyFreeQuota:
          'effectiveDailyQuota' in result.policy
            ? result.policy.effectiveDailyQuota
            : result.policy.dailyFreeQuota,
        resetTimezone: result.policy.resetTimezone,
        lowBalanceThreshold: result.policy.lowBalanceThreshold,
        refundReturnEnabled: result.policy.refundReturnEnabled,
        welcomeBonusCredits: result.policy.welcomeBonusCredits,
        welcomeBonusDays: result.policy.welcomeBonusDays,
        referralBonusCredits: result.policy.referralBonusCredits,
        referralMinCheckins: result.policy.referralMinCheckins,
        firstPurchaseBonusPct: result.policy.firstPurchaseBonusPct,
      },
      nextResetAt: result.nextResetAt.toISOString(),
      referralCode,
      referredByOrgId: org?.referredByOrgId ?? null,
      communityVerified: Boolean(org?.communityVerified),
      hidePoweredBy: Boolean(org?.hidePoweredBy),
      activeGrants,
      recentTransactions,
    };
  }

  async listOrgTransactions(organizationId: string, page = 1, pageSize = 50) {
    const take = Math.min(100, Math.max(1, pageSize));
    const skip = (Math.max(1, page) - 1) * take;
    const [items, total] = await Promise.all([
      this.prisma.client.creditTransaction.findMany({
        where: { organizationId },
        orderBy: { createdAt: 'desc' },
        skip,
        take,
      }),
      this.prisma.client.creditTransaction.count({ where: { organizationId } }),
    ]);
    return { items, total, page, pageSize: take };
  }

  async estimateEventCredits(organizationId: string, capacity: number) {
    const summary = await this.getOrgWallet(organizationId);
    const needed = Math.max(0, Math.floor(capacity));
    const available = summary.wallet.totalAvailable;
    const shortfall = Math.max(0, needed - available);
    const packs = await this.listPacks(true);
    const recommendedPack =
      shortfall > 0
        ? (packs.find((p) => p.credits >= shortfall) ?? packs[packs.length - 1] ?? null)
        : null;
    return {
      capacity: needed,
      creditsNeeded: needed,
      totalAvailable: available,
      dailyFreeRemaining: summary.wallet.dailyFreeRemaining,
      promotionalBalance: summary.wallet.promotionalBalance,
      purchasedBalance: summary.wallet.purchasedBalance,
      shortfall,
      sufficient: shortfall === 0,
      recommendedPack,
    };
  }

  // ───────────── Concurrency-Safe Consumption & Refund Return ─────────────

  async consumeCredits(params: {
    organizationId: string;
    ticketCount: number;
    referenceType: string;
    referenceId: string;
    idempotencyKey?: string;
    actorId?: string | null;
    ticketTierKind?: 'free' | 'paid' | 'vip';
  }) {
    const count = Math.max(1, Math.floor(params.ticketCount));
    const now = new Date();
    const { policy: preloadedPolicy } = await this.getEffectivePolicy(params.organizationId);

    return this.prisma.client.$transaction(async (tx) => {
      if (params.idempotencyKey) {
        const existingTx = await tx.creditTransaction.findUnique({
          where: { idempotencyKey: params.idempotencyKey },
        });
        if (existingTx) return { alreadyProcessed: true, consumed: 0 };
      }

      const { wallet, policy, today } = await this.syncWalletTx(
        tx,
        params.organizationId,
        now,
        preloadedPolicy,
      );

      // Compute credits needed based on unitMode (TICKETS vs CREDITS)
      let weight = 1;
      if (policy.unitMode === 'CREDITS' && policy.creditWeights) {
        const w = policy.creditWeights as { free?: number; paid?: number; vip?: number };
        const kind = params.ticketTierKind ?? 'paid';
        weight = Math.max(0, Number(w[kind] ?? 1));
      }
      const needed = count * weight;
      if (needed === 0) return { alreadyProcessed: false, consumed: 0 };

      const totalAvailable =
        wallet.dailyFreeRemaining + wallet.promotionalBalance + wallet.purchasedBalance;
      if (totalAvailable < needed) {
        await tx.creditWallet.update({
          where: { id: wallet.id },
          data: { zeroBalanceNotifiedAt: now },
        });
        // Exact v1.2 buyer-facing message (Section 11A): never expose organizer balances to buyers
        throw new BadRequestException('Registration is temporarily unavailable');
      }

      // Fetch active grants ordered for deterministic consumption
      const activeGrants = await tx.creditGrant.findMany({
        where: { walletId: wallet.id, remainingAmount: { gt: 0 }, expiredAt: null },
        orderBy: [{ expiresAt: 'asc' }, { createdAt: 'asc' }],
      });

      const bucketOrder: ('DAILY_FREE' | 'PROMOTIONAL' | 'PURCHASED')[] =
        policy.consumptionOrder === 'PAID_FIRST'
          ? ['PURCHASED', 'DAILY_FREE', 'PROMOTIONAL']
          : ['DAILY_FREE', 'PROMOTIONAL', 'PURCHASED'];

      let remainingToDraw = needed;
      const draws: { grantId: string; bucket: 'DAILY_FREE' | 'PROMOTIONAL' | 'PURCHASED'; amount: number }[] = [];

      for (const bucket of bucketOrder) {
        if (remainingToDraw <= 0) break;
        const candidates = activeGrants.filter(
          (g) => g.bucket === bucket && (bucket !== 'DAILY_FREE' || g.grantDayKey === today),
        );
        for (const grant of candidates) {
          if (remainingToDraw <= 0) break;
          const take = Math.min(grant.remainingAmount, remainingToDraw);
          if (take <= 0) continue;
          await tx.creditGrant.update({
            where: { id: grant.id },
            data: { remainingAmount: { decrement: take } },
          });
          draws.push({ grantId: grant.id, bucket, amount: take });
          remainingToDraw -= take;
        }
      }

      if (remainingToDraw > 0) {
        throw new BadRequestException('Registration is temporarily unavailable');
      }

      let runningTotal = totalAvailable;
      for (let i = 0; i < draws.length; i += 1) {
        const d = draws[i];
        runningTotal -= d.amount;
        await tx.creditTransaction.create({
          data: {
            walletId: wallet.id,
            organizationId: params.organizationId,
            grantId: d.grantId,
            bucket: d.bucket,
            type: 'CONSUME',
            amount: -d.amount,
            balanceAfter: runningTotal,
            referenceType: params.referenceType,
            referenceId: params.referenceId,
            idempotencyKey:
              params.idempotencyKey && i === 0 ? params.idempotencyKey : undefined,
            actorId: params.actorId ?? null,
            reason: `Issued ${count} ticket(s) under ${policy.consumptionOrder}`,
          },
        });
      }

      const dailyUsed = draws.filter((d) => d.bucket === 'DAILY_FREE').reduce((s, d) => s + d.amount, 0);
      const promoUsed = draws.filter((d) => d.bucket === 'PROMOTIONAL').reduce((s, d) => s + d.amount, 0);
      const paidUsed = draws.filter((d) => d.bucket === 'PURCHASED').reduce((s, d) => s + d.amount, 0);

      const newTotal = totalAvailable - needed;
      await tx.creditWallet.update({
        where: { id: wallet.id },
        data: {
          dailyFreeRemaining: Math.max(0, wallet.dailyFreeRemaining - dailyUsed),
          promotionalBalance: Math.max(0, wallet.promotionalBalance - promoUsed),
          purchasedBalance: Math.max(0, wallet.purchasedBalance - paidUsed),
          ...(newTotal <= policy.lowBalanceThreshold ? { lowBalanceNotifiedAt: now } : {}),
          ...(newTotal <= 0 ? { zeroBalanceNotifiedAt: now } : {}),
        },
      });

      return { alreadyProcessed: false, consumed: needed, draws };
    }, CreditsService.TX_OPTS);
  }

  async returnCreditsOnCancel(params: {
    organizationId: string;
    referenceId: string;
    wasCheckedIn: boolean;
    actorId?: string | null;
  }) {
    if (params.wasCheckedIn) return { returned: 0, reason: 'Checked-in tickets return no credits' };
    const now = new Date();
    return this.prisma.client.$transaction(async (tx) => {
      const { wallet, policy } = await this.syncWalletTx(tx, params.organizationId, now);
      if (!policy.refundReturnEnabled) {
        return { returned: 0, reason: 'Refund credit return disabled by policy' };
      }
      const consumeTxs = await tx.creditTransaction.findMany({
        where: {
          walletId: wallet.id,
          referenceId: params.referenceId,
          type: 'CONSUME',
        },
      });
      let returned = 0;
      for (const ct of consumeTxs) {
        if (!ct.grantId) continue;
        const grant = await tx.creditGrant.findUnique({ where: { id: ct.grantId } });
        if (!grant || grant.expiredAt || (grant.expiresAt && grant.expiresAt <= now)) {
          continue; // Expired daily free or expired promo grant is not returned
        }
        const restore = Math.abs(ct.amount);
        await tx.creditGrant.update({
          where: { id: grant.id },
          data: { remainingAmount: { increment: restore } },
        });
        returned += restore;
        await tx.creditTransaction.create({
          data: {
            walletId: wallet.id,
            organizationId: params.organizationId,
            grantId: grant.id,
            bucket: grant.bucket,
            type: 'REFUND',
            amount: restore,
            balanceAfter:
              wallet.dailyFreeRemaining +
              wallet.promotionalBalance +
              wallet.purchasedBalance +
              returned,
            referenceType: 'CANCEL_RETURN',
            referenceId: params.referenceId,
            actorId: params.actorId ?? null,
            reason: 'Ticket cancelled before check-in — credit returned to source bucket',
          },
        });
      }
      if (returned > 0) {
        await this.syncWalletTx(tx, params.organizationId, now);
      }
      return { returned };
    });
  }

  // ───────────── Welcome Bonus & Referral Programme (Section 11B) ─────────────

  async claimWelcomeBonus(organizationId: string, actorId: string, req: Request) {
    const now = new Date();
    const { policy: preloadedPolicy } = await this.getEffectivePolicy(organizationId);
    const res = await this.prisma.client.$transaction(async (tx) => {
      const { wallet, policy } = await this.syncWalletTx(tx, organizationId, now, preloadedPolicy);
      if (policy.welcomeBonusCredits <= 0) {
        throw new BadRequestException('Welcome bonus is currently disabled by platform policy');
      }
      if (wallet.welcomeBonusClaimedAt) {
        throw new BadRequestException('Welcome bonus has already been claimed for this organization');
      }
      const expiresAt = new Date(now.getTime() + policy.welcomeBonusDays * 24 * 60 * 60 * 1000);
      const grant = await tx.creditGrant.create({
        data: {
          walletId: wallet.id,
          organizationId,
          bucket: 'PROMOTIONAL',
          source: 'WELCOME_BONUS',
          initialAmount: policy.welcomeBonusCredits,
          remainingAmount: policy.welcomeBonusCredits,
          expiresAt,
          note: `Welcome bonus (${policy.welcomeBonusCredits} credits, valid ${policy.welcomeBonusDays} days)`,
          createdById: actorId,
        },
      });
      const newTotal =
        wallet.dailyFreeRemaining +
        wallet.promotionalBalance +
        wallet.purchasedBalance +
        policy.welcomeBonusCredits;
      await tx.creditTransaction.create({
        data: {
          walletId: wallet.id,
          organizationId,
          grantId: grant.id,
          bucket: 'PROMOTIONAL',
          type: 'GRANT',
          amount: policy.welcomeBonusCredits,
          balanceAfter: newTotal,
          referenceType: 'WELCOME_BONUS',
          referenceId: organizationId,
          idempotencyKey: `welcome-bonus:${organizationId}`,
          actorId,
          reason: `Welcome bonus valid for ${policy.welcomeBonusDays} days`,
        },
      });
      await tx.creditWallet.update({
        where: { id: wallet.id },
        data: {
          welcomeBonusClaimedAt: now,
          promotionalBalance: { increment: policy.welcomeBonusCredits },
        },
      });
      return { granted: policy.welcomeBonusCredits, expiresAt };
    }, CreditsService.TX_OPTS);

    await this.audit.log({
      actorId,
      organizationId,
      action: 'credits.welcome_bonus.claim',
      entity: 'CreditWallet',
      entityId: organizationId,
      data: res,
      req,
    });
    return res;
  }

  async applyReferralCode(
    organizationId: string,
    actorId: string,
    input: CreditReferralInput,
    req: Request,
  ) {
    const code = input.referralCode.trim().toUpperCase();
    const [org, referrer] = await Promise.all([
      this.prisma.client.organization.findUnique({ where: { id: organizationId } }),
      this.prisma.client.organization.findUnique({ where: { referralCode: code } }),
    ]);
    if (!org) throw new NotFoundException('Organization not found');
    if (org.referredByOrgId) {
      throw new BadRequestException('A referral code has already been applied to this organization');
    }
    if (!referrer || referrer.id === organizationId) {
      throw new BadRequestException('Invalid referral code');
    }

    await this.prisma.client.organization.update({
      where: { id: organizationId },
      data: { referredByOrgId: referrer.id },
    });

    await this.audit.log({
      actorId,
      organizationId,
      action: 'credits.referral.apply',
      entity: 'Organization',
      entityId: organizationId,
      data: { referralCode: code, referredByOrgId: referrer.id },
      req,
    });

    return {
      linked: true,
      referrerName: referrer.name,
      message: 'Referral code linked! Both organizations earn bonus credits after your first event reaches the check-in threshold.',
    };
  }

  // ───────────── Credit Packs & Purchases (A-20, O-24, 11B) ─────────────

  async ensureDefaultPacks() {
    const count = await this.prisma.client.creditPack.count();
    if (count > 0) return;
    await this.prisma.client.creditPack.createMany({
      data: [
        {
          id: 'cpack-100-bhd',
          name: 'Starter 100 Credits',
          description: '100 non-expiring ticket credits',
          credits: 100,
          priceMinor: 5000, // BHD 5.000
          currency: 'BHD',
          taxRateBps: 0,
          sortOrder: 1,
        },
        {
          id: 'cpack-500-bhd',
          name: 'Growth 500 Credits',
          description: '500 non-expiring ticket credits — best value for medium events',
          credits: 500,
          priceMinor: 20000, // BHD 20.000
          currency: 'BHD',
          taxRateBps: 0,
          sortOrder: 2,
        },
        {
          id: 'cpack-2000-bhd',
          name: 'Scale 2,000 Credits',
          description: '2,000 non-expiring ticket credits for conferences & festivals',
          credits: 2000,
          priceMinor: 60000, // BHD 60.000
          currency: 'BHD',
          taxRateBps: 0,
          sortOrder: 3,
        },
      ],
      skipDuplicates: true,
    });
  }

  async listPacks(onlyActive = false) {
    await this.ensureDefaultPacks();
    const now = new Date();
    return this.prisma.client.creditPack.findMany({
      where: onlyActive
        ? {
            active: true,
            startDate: { lte: now },
            OR: [{ endDate: null }, { endDate: { gte: now } }],
          }
        : {},
      orderBy: [{ sortOrder: 'asc' }, { credits: 'asc' }],
    });
  }

  async createPack(actorId: string, input: CreditPackInput, req: Request) {
    const startDate = input.startDate ? new Date(input.startDate) : new Date();
    const endDate = input.endDate ? new Date(input.endDate) : null;
    if (endDate && endDate <= startDate) {
      throw new BadRequestException('End date must be after start date');
    }
    const pack = await this.prisma.client.creditPack.create({
      data: {
        name: input.name,
        description: input.description ?? null,
        credits: input.credits,
        priceMinor: input.priceMinor,
        currency: input.currency,
        taxRateBps: input.taxRateBps ?? 0,
        validityDays: input.validityDays ?? null,
        startDate,
        endDate,
        active: input.active ?? true,
        sortOrder: input.sortOrder ?? 0,
      },
    });
    await this.audit.log({
      actorId,
      action: 'admin.credit_pack.create',
      entity: 'CreditPack',
      entityId: pack.id,
      data: input,
      req,
    });
    return pack;
  }

  async updatePack(
    actorId: string,
    packId: string,
    input: Partial<CreditPackInput>,
    req: Request,
  ) {
    const existing = await this.prisma.client.creditPack.findUnique({ where: { id: packId } });
    if (!existing) throw new NotFoundException('Credit pack not found');
    const pack = await this.prisma.client.creditPack.update({
      where: { id: packId },
      data: {
        ...(input.name !== undefined ? { name: input.name } : {}),
        ...(input.description !== undefined ? { description: input.description } : {}),
        ...(input.credits !== undefined ? { credits: input.credits } : {}),
        ...(input.priceMinor !== undefined ? { priceMinor: input.priceMinor } : {}),
        ...(input.currency !== undefined ? { currency: input.currency } : {}),
        ...(input.taxRateBps !== undefined ? { taxRateBps: input.taxRateBps } : {}),
        ...(input.validityDays !== undefined ? { validityDays: input.validityDays } : {}),
        ...(input.startDate !== undefined ? { startDate: new Date(input.startDate) } : {}),
        ...(input.endDate !== undefined
          ? { endDate: input.endDate ? new Date(input.endDate) : null }
          : {}),
        ...(input.active !== undefined ? { active: input.active } : {}),
        ...(input.sortOrder !== undefined ? { sortOrder: input.sortOrder } : {}),
      },
    });
    await this.audit.log({
      actorId,
      action: 'admin.credit_pack.update',
      entity: 'CreditPack',
      entityId: pack.id,
      data: input,
      req,
    });
    return pack;
  }

  async purchasePack(
    organizationId: string,
    actorId: string,
    input: CreditPurchaseInput,
    req: Request,
  ) {
    const pack = await this.prisma.client.creditPack.findUnique({ where: { id: input.packId } });
    if (!pack || !pack.active) throw new NotFoundException('Credit pack not found or inactive');

    const now = new Date();
    const subtotalMinor = pack.priceMinor;
    const taxMinor = Math.round((subtotalMinor * pack.taxRateBps) / 10000);
    const totalMinor = subtotalMinor + taxMinor;
    const invoiceNumber = `EVL-CR-${now.toISOString().slice(0, 10).replace(/-/g, '')}-${crypto
      .randomBytes(2)
      .toString('hex')
      .toUpperCase()}`;

    const { policy: preloadedPolicy } = await this.getEffectivePolicy(organizationId);
    const result = await this.prisma.client.$transaction(async (tx) => {
      const { wallet, policy } = await this.syncWalletTx(tx, organizationId, now, preloadedPolicy);
      const isFirstPurchase = !wallet.firstPurchaseBonusClaimedAt;
      const bonusCredits =
        isFirstPurchase && policy.firstPurchaseBonusPct > 0
          ? Math.round((pack.credits * policy.firstPurchaseBonusPct) / 100)
          : 0;

      const purchase = await tx.creditPurchase.create({
        data: {
          organizationId,
          packId: pack.id,
          credits: pack.credits,
          bonusCredits,
          subtotalMinor,
          taxMinor,
          totalMinor,
          currency: pack.currency,
          paymentMethod: input.paymentMethod,
          paymentStatus: 'COMPLETED',
          invoiceNumber,
          createdById: actorId,
        },
      });

      const expiresAt = pack.validityDays
        ? new Date(now.getTime() + pack.validityDays * 24 * 60 * 60 * 1000)
        : null;

      const purchasedGrant = await tx.creditGrant.create({
        data: {
          walletId: wallet.id,
          organizationId,
          bucket: 'PURCHASED',
          source: 'PACK_PURCHASE',
          initialAmount: pack.credits,
          remainingAmount: pack.credits,
          expiresAt,
          purchaseId: purchase.id,
          note: `Pack purchase: ${pack.name} (${invoiceNumber})`,
          createdById: actorId,
        },
      });

      let runningTotal =
        wallet.dailyFreeRemaining +
        wallet.promotionalBalance +
        wallet.purchasedBalance +
        pack.credits;

      await tx.creditTransaction.create({
        data: {
          walletId: wallet.id,
          organizationId,
          grantId: purchasedGrant.id,
          bucket: 'PURCHASED',
          type: 'PURCHASE',
          amount: pack.credits,
          balanceAfter: runningTotal,
          referenceType: 'PURCHASE',
          referenceId: purchase.id,
          idempotencyKey: `credit-purchase:${purchase.id}`,
          actorId,
          reason: `Purchased ${pack.name} (${invoiceNumber})`,
        },
      });

      if (bonusCredits > 0) {
        const bonusGrant = await tx.creditGrant.create({
          data: {
            walletId: wallet.id,
            organizationId,
            bucket: 'PROMOTIONAL',
            source: 'FIRST_PURCHASE_BONUS',
            initialAmount: bonusCredits,
            remainingAmount: bonusCredits,
            expiresAt: new Date(now.getTime() + 90 * 24 * 60 * 60 * 1000),
            purchaseId: purchase.id,
            note: `First-purchase bonus (+${policy.firstPurchaseBonusPct}%)`,
            createdById: actorId,
          },
        });
        runningTotal += bonusCredits;
        await tx.creditTransaction.create({
          data: {
            walletId: wallet.id,
            organizationId,
            grantId: bonusGrant.id,
            bucket: 'PROMOTIONAL',
            type: 'GRANT',
            amount: bonusCredits,
            balanceAfter: runningTotal,
            referenceType: 'FIRST_PURCHASE_BONUS',
            referenceId: purchase.id,
            idempotencyKey: `first-purchase-bonus:${purchase.id}`,
            actorId,
            reason: `First-purchase +${policy.firstPurchaseBonusPct}% bonus credits`,
          },
        });
      }

      // Transition account from FREE -> PAID on completed pack purchase (Section 11A)
      await tx.creditWallet.update({
        where: { id: wallet.id },
        data: {
          accountType: 'PAID',
          purchasedBalance: { increment: pack.credits },
          promotionalBalance: { increment: bonusCredits },
          ...(isFirstPurchase ? { firstPurchaseBonusClaimedAt: now } : {}),
        },
      });

      return purchase;
    }, CreditsService.TX_OPTS);

    await this.audit.log({
      actorId,
      organizationId,
      action: 'credits.pack.purchase',
      entity: 'CreditPurchase',
      entityId: result.id,
      data: { packId: pack.id, credits: pack.credits, bonusCredits: result.bonusCredits, invoiceNumber },
      req,
    });
    return result;
  }

  async purchaseCustomCredits(
    organizationId: string,
    actorId: string,
    input: { ticketCount: number; currency?: string; paymentMethod?: string },
    req: Request,
  ) {
    const qty = Math.floor(Number(input.ticketCount || 0));
    if (!Number.isFinite(qty) || qty < 25 || qty > 1_000_000) {
      throw new BadRequestException('Enter a custom ticket count between 25 and 1,000,000');
    }

    const now = new Date();
    const org = await this.prisma.client.organization.findUnique({
      where: { id: organizationId },
      select: { currency: true },
    });
    const targetCurrency = (input.currency || org?.currency || 'USD').toUpperCase();

    // Match effective-dated TicketRateTier volume bracket
    const tiers = await this.prisma.client.ticketRateTier.findMany({
      where: {
        active: true,
        startDate: { lte: now },
        OR: [{ endDate: null }, { endDate: { gte: now } }],
      },
      orderBy: [{ minTickets: 'asc' }, { startDate: 'desc' }],
    });
    const tier =
      tiers.find((t) => qty >= t.minTickets && (t.maxTickets === null || qty <= t.maxTickets)) ??
      tiers[tiers.length - 1];
    const unitRateUsdMinor = tier ? tier.pricePerTicketUsdMinor : 20; // default $0.20
    const totalUsdMinor = qty * unitRateUsdMinor;
    const fxConv = await this.fx.convertUsdMinor(totalUsdMinor, targetCurrency);

    const invoiceNumber = `EVL-CR-${now.toISOString().slice(0, 10).replace(/-/g, '')}-${crypto
      .randomBytes(2)
      .toString('hex')
      .toUpperCase()}`;

    const { policy: preloadedPolicy } = await this.getEffectivePolicy(organizationId);
    const result = await this.prisma.client.$transaction(async (tx) => {
      const { wallet, policy } = await this.syncWalletTx(tx, organizationId, now, preloadedPolicy);
      const isFirstPurchase = !wallet.firstPurchaseBonusClaimedAt;
      const bonusCredits =
        isFirstPurchase && policy.firstPurchaseBonusPct > 0
          ? Math.round((qty * policy.firstPurchaseBonusPct) / 100)
          : 0;

      const purchase = await tx.creditPurchase.create({
        data: {
          organizationId,
          packId: null,
          credits: qty,
          bonusCredits,
          subtotalMinor: fxConv.localMinor,
          taxMinor: 0,
          totalMinor: fxConv.localMinor,
          currency: targetCurrency,
          paymentMethod: input.paymentMethod || 'ONLINE',
          paymentStatus: 'COMPLETED',
          invoiceNumber,
          createdById: actorId,
        },
      });

      const purchasedGrant = await tx.creditGrant.create({
        data: {
          walletId: wallet.id,
          organizationId,
          bucket: 'PURCHASED',
          source: 'PACK_PURCHASE',
          initialAmount: qty,
          remainingAmount: qty,
          purchaseId: purchase.id,
          note: `Custom purchase: ${qty} ticket credits (${invoiceNumber})`,
          createdById: actorId,
        },
      });

      let runningTotal =
        wallet.dailyFreeRemaining + wallet.promotionalBalance + wallet.purchasedBalance + qty;

      await tx.creditTransaction.create({
        data: {
          walletId: wallet.id,
          organizationId,
          grantId: purchasedGrant.id,
          bucket: 'PURCHASED',
          type: 'PURCHASE',
          amount: qty,
          balanceAfter: runningTotal,
          referenceType: 'CUSTOM_PURCHASE',
          referenceId: purchase.id,
          idempotencyKey: `credit-custom-purchase:${purchase.id}`,
          actorId,
          reason: `Custom purchase of ${qty} ticket credits (${invoiceNumber})`,
        },
      });

      if (bonusCredits > 0) {
        const bonusGrant = await tx.creditGrant.create({
          data: {
            walletId: wallet.id,
            organizationId,
            bucket: 'PROMOTIONAL',
            source: 'FIRST_PURCHASE_BONUS',
            initialAmount: bonusCredits,
            remainingAmount: bonusCredits,
            expiresAt: new Date(now.getTime() + 90 * 24 * 60 * 60 * 1000),
            purchaseId: purchase.id,
            note: `First-purchase bonus (+${policy.firstPurchaseBonusPct}%)`,
            createdById: actorId,
          },
        });
        runningTotal += bonusCredits;
        await tx.creditTransaction.create({
          data: {
            walletId: wallet.id,
            organizationId,
            grantId: bonusGrant.id,
            bucket: 'PROMOTIONAL',
            type: 'GRANT',
            amount: bonusCredits,
            balanceAfter: runningTotal,
            referenceType: 'FIRST_PURCHASE_BONUS',
            referenceId: purchase.id,
            idempotencyKey: `first-purchase-bonus:${purchase.id}`,
            actorId,
            reason: `First-purchase +${policy.firstPurchaseBonusPct}% bonus credits`,
          },
        });
      }

      await tx.creditWallet.update({
        where: { id: wallet.id },
        data: {
          accountType: 'PAID',
          purchasedBalance: { increment: qty },
          promotionalBalance: { increment: bonusCredits },
          ...(isFirstPurchase ? { firstPurchaseBonusClaimedAt: now } : {}),
        },
      });

      return purchase;
    }, CreditsService.TX_OPTS);

    await this.audit.log({
      actorId,
      organizationId,
      action: 'credits.custom.purchase',
      entity: 'CreditPurchase',
      entityId: result.id,
      data: { credits: qty, bonusCredits: result.bonusCredits, currency: targetCurrency, invoiceNumber },
      req,
    });
    return result;
  }

  async refundPurchase(actorId: string, purchaseId: string, reason: string, req: Request) {
    const purchase = await this.prisma.client.creditPurchase.findUnique({
      where: { id: purchaseId },
    });
    if (!purchase || purchase.paymentStatus !== 'COMPLETED') {
      throw new BadRequestException('Only completed credit pack purchases can be refunded');
    }
    const now = new Date();
    const updated = await this.prisma.client.$transaction(async (tx) => {
      const { wallet } = await this.syncWalletTx(tx, purchase.organizationId, now);
      // Zero out remaining credits from grants tied to this purchase
      const tiedGrants = await tx.creditGrant.findMany({
        where: { purchaseId: purchase.id, remainingAmount: { gt: 0 } },
      });
      for (const g of tiedGrants) {
        const deduct = g.remainingAmount;
        await tx.creditGrant.update({
          where: { id: g.id },
          data: { remainingAmount: 0, expiredAt: now },
        });
        await tx.creditTransaction.create({
          data: {
            walletId: wallet.id,
            organizationId: purchase.organizationId,
            grantId: g.id,
            bucket: g.bucket,
            type: 'REFUND',
            amount: -deduct,
            balanceAfter: 0,
            referenceType: 'PURCHASE_REFUND',
            referenceId: purchase.id,
            actorId,
            reason,
          },
        });
      }

      const refundedPurchase = await tx.creditPurchase.update({
        where: { id: purchase.id },
        data: { paymentStatus: 'REFUNDED', refundedAt: now },
      });

      // If no other completed purchase exists, revert accountType back to FREE (Section 11A)
      const remainingCompleted = await tx.creditPurchase.count({
        where: { organizationId: purchase.organizationId, paymentStatus: 'COMPLETED' },
      });
      await tx.creditWallet.update({
        where: { id: wallet.id },
        data: { accountType: remainingCompleted > 0 ? 'PAID' : 'FREE' },
      });
      await this.syncWalletTx(tx, purchase.organizationId, now);
      return refundedPurchase;
    });

    await this.audit.log({
      actorId,
      organizationId: purchase.organizationId,
      action: 'admin.credit_purchase.refund',
      entity: 'CreditPurchase',
      entityId: purchase.id,
      data: { reason },
      req,
    });
    return updated;
  }

  // ───────────── Admin Manual Adjustment & Reports (A-21, A-23) ─────────────

  async manualAdjust(
    actorId: string,
    organizationId: string,
    input: CreditAdjustInput,
    req: Request,
  ) {
    const now = new Date();
    const { policy: preloadedPolicy } = await this.getEffectivePolicy(organizationId);
    const res = await this.prisma.client.$transaction(async (tx) => {
      const { wallet } = await this.syncWalletTx(tx, organizationId, now, preloadedPolicy);
      const currentTotal =
        wallet.dailyFreeRemaining + wallet.promotionalBalance + wallet.purchasedBalance;

      if (input.amount > 0) {
        const expiresAt = input.expiresInDays
          ? new Date(now.getTime() + input.expiresInDays * 24 * 60 * 60 * 1000)
          : null;
        const grant = await tx.creditGrant.create({
          data: {
            walletId: wallet.id,
            organizationId,
            bucket: input.bucket,
            source: 'ADMIN_GRANT',
            initialAmount: input.amount,
            remainingAmount: input.amount,
            expiresAt,
            note: input.reason,
            createdById: actorId,
          },
        });
        await tx.creditTransaction.create({
          data: {
            walletId: wallet.id,
            organizationId,
            grantId: grant.id,
            bucket: input.bucket,
            type: 'ADJUST',
            amount: input.amount,
            balanceAfter: currentTotal + input.amount,
            referenceType: 'ADMIN',
            referenceId: actorId,
            actorId,
            reason: input.reason,
          },
        });
        return tx.creditWallet.update({
          where: { id: wallet.id },
          data:
            input.bucket === 'PURCHASED'
              ? { purchasedBalance: { increment: input.amount } }
              : { promotionalBalance: { increment: input.amount } },
        });
      } else {
        const deductTotal = Math.abs(input.amount);
        const bucketGrants = await tx.creditGrant.findMany({
          where: {
            walletId: wallet.id,
            bucket: input.bucket,
            remainingAmount: { gt: 0 },
            expiredAt: null,
          },
          orderBy: [{ expiresAt: 'asc' }, { createdAt: 'asc' }],
        });
        const bucketAvail = bucketGrants.reduce((s, g) => s + g.remainingAmount, 0);
        if (bucketAvail < deductTotal) {
          throw new BadRequestException(
            `Cannot deduct ${deductTotal} from ${input.bucket}: only ${bucketAvail} available`,
          );
        }
        let rem = deductTotal;
        for (const g of bucketGrants) {
          if (rem <= 0) break;
          const take = Math.min(g.remainingAmount, rem);
          await tx.creditGrant.update({
            where: { id: g.id },
            data: { remainingAmount: { decrement: take } },
          });
          rem -= take;
        }
        await tx.creditTransaction.create({
          data: {
            walletId: wallet.id,
            organizationId,
            bucket: input.bucket,
            type: 'ADJUST',
            amount: -deductTotal,
            balanceAfter: currentTotal - deductTotal,
            referenceType: 'ADMIN',
            referenceId: actorId,
            actorId,
            reason: input.reason,
          },
        });
        return tx.creditWallet.update({
          where: { id: wallet.id },
          data:
            input.bucket === 'PURCHASED'
              ? { purchasedBalance: { decrement: deductTotal } }
              : { promotionalBalance: { decrement: deductTotal } },
        });
      }
    }, CreditsService.TX_OPTS);

    await this.audit.log({
      actorId,
      organizationId,
      action: 'admin.credits.adjust',
      entity: 'CreditWallet',
      entityId: res.id,
      data: input,
      req,
    });
    return res;
  }

  async getAdminReport() {
    await this.ensureGlobalPolicy();
    await this.ensureDefaultPacks();

    const [orgs, wallets, txs, purchases] = await Promise.all([
      this.prisma.client.organization.findMany({
        select: {
          id: true,
          name: true,
          slug: true,
          currency: true,
          communityVerified: true,
          referralCode: true,
        },
        orderBy: { createdAt: 'desc' },
      }),
      this.prisma.client.creditWallet.findMany(),
      this.prisma.client.creditTransaction.findMany({
        orderBy: { createdAt: 'desc' },
        take: 1000,
      }),
      this.prisma.client.creditPurchase.findMany({
        orderBy: { createdAt: 'desc' },
        take: 200,
      }),
    ]);

    const walletMap = new Map(wallets.map((w) => [w.organizationId, w]));
    const paidOrgs = wallets.filter((w) => w.accountType === 'PAID').length;
    const freeOrgs = Math.max(0, orgs.length - paidOrgs);
    const conversionPct = orgs.length > 0 ? Math.round((paidOrgs / orgs.length) * 1000) / 10 : 0;

    const freeUsed = txs
      .filter((t) => t.bucket === 'DAILY_FREE' && t.type === 'CONSUME')
      .reduce((s, t) => s + Math.abs(t.amount), 0);
    const freeExpired = txs
      .filter((t) => t.bucket === 'DAILY_FREE' && t.type === 'EXPIRE')
      .reduce((s, t) => s + Math.abs(t.amount), 0);
    const promoUsed = txs
      .filter((t) => t.bucket === 'PROMOTIONAL' && t.type === 'CONSUME')
      .reduce((s, t) => s + Math.abs(t.amount), 0);
    const purchasedCredits = txs
      .filter((t) => t.bucket === 'PURCHASED' && t.type === 'PURCHASE')
      .reduce((s, t) => s + t.amount, 0);
    const purchasedConsumed = txs
      .filter((t) => t.bucket === 'PURCHASED' && t.type === 'CONSUME')
      .reduce((s, t) => s + Math.abs(t.amount), 0);
    const outstandingBalance = wallets.reduce(
      (s, w) => s + w.dailyFreeRemaining + w.promotionalBalance + w.purchasedBalance,
      0,
    );

    const revenueByCurrency: Record<string, number> = {};
    for (const p of purchases) {
      if (p.paymentStatus === 'COMPLETED') {
        revenueByCurrency[p.currency] = (revenueByCurrency[p.currency] ?? 0) + p.totalMinor;
      }
    }

    return {
      kpis: {
        totalOrganizations: orgs.length,
        freeOrganizations: freeOrgs,
        paidOrganizations: paidOrgs,
        freeToPaidConversionPct: conversionPct,
        freeUsed,
        freeExpired,
        promoUsed,
        purchasedCredits,
        purchasedConsumed,
        outstandingBalance,
        revenueByCurrency,
      },
      organizations: orgs.map((o) => {
        const w = walletMap.get(o.id);
        return {
          ...o,
          accountType: w?.accountType ?? 'FREE',
          dailyFreeRemaining: w?.dailyFreeRemaining ?? 0,
          promotionalBalance: w?.promotionalBalance ?? 0,
          purchasedBalance: w?.purchasedBalance ?? 0,
          totalAvailable:
            (w?.dailyFreeRemaining ?? 0) +
            (w?.promotionalBalance ?? 0) +
            (w?.purchasedBalance ?? 0),
        };
      }),
      recentPurchases: purchases.slice(0, 50),
    };
  }
}

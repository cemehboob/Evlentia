import { Injectable } from '@nestjs/common';
import type { Request } from 'express';
import { convertLocalMinorToUsd, convertUsdMinorToLocal } from '@eventora/contracts';
import { PrismaService } from '../common/prisma.service';
import { AuditService } from '../common/audit.service';

const FALLBACK_RATES: Record<string, number> = {
  USD: 1,
  BHD: 0.376,
  AED: 3.6725,
  SAR: 3.75,
  KWD: 0.307,
  QAR: 3.64,
  OMR: 0.3845,
  EUR: 0.92,
  GBP: 0.79,
  PKR: 278.5,
  INR: 83.5,
  CAD: 1.36,
  AUD: 1.52,
  SGD: 1.34,
  JPY: 155.0,
  ZAR: 18.2,
};

@Injectable()
export class FxService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async listRates() {
    let rows = await this.prisma.client.exchangeRate.findMany({
      orderBy: { currencyCode: 'asc' },
    });
    if (rows.length === 0) {
      for (const [currencyCode, rateFromUsd] of Object.entries(FALLBACK_RATES)) {
        await this.prisma.client.exchangeRate.upsert({
          where: { currencyCode },
          update: {},
          create: { currencyCode, rateFromUsd, source: 'MANUAL' },
        });
      }
      rows = await this.prisma.client.exchangeRate.findMany({
        orderBy: { currencyCode: 'asc' },
      });
    }
    return rows;
  }

  async getRateFromUsd(currencyCode: string): Promise<number> {
    const code = currencyCode.toUpperCase();
    if (code === 'USD') return 1;
    const row = await this.prisma.client.exchangeRate.findUnique({
      where: { currencyCode: code },
    });
    if (row) return row.rateFromUsd;
    return FALLBACK_RATES[code] ?? 1;
  }

  async convertUsdMinor(usdMinor: number, targetCurrency: string) {
    const code = targetCurrency.toUpperCase();
    const rate = await this.getRateFromUsd(code);
    return {
      currency: code,
      rateFromUsd: rate,
      usdMinor,
      localMinor: convertUsdMinorToLocal(usdMinor, code, rate),
    };
  }

  async convertToUsdMinor(localMinor: number, sourceCurrency: string) {
    const code = sourceCurrency.toUpperCase();
    const rate = await this.getRateFromUsd(code);
    return {
      currency: code,
      rateFromUsd: rate,
      localMinor,
      usdMinor: convertLocalMinorToUsd(localMinor, code, rate),
    };
  }

  async upsertRate(
    currencyCode: string,
    rateFromUsd: number,
    actorId: string,
    req: Request,
  ) {
    const code = currencyCode.toUpperCase();
    const row = await this.prisma.client.exchangeRate.upsert({
      where: { currencyCode: code },
      update: { rateFromUsd, source: 'MANUAL', updatedById: actorId },
      create: { currencyCode: code, rateFromUsd, source: 'MANUAL', updatedById: actorId },
    });
    await this.audit.log({
      actorId,
      action: 'admin.fx.update',
      entity: 'ExchangeRate',
      entityId: row.id,
      data: { currencyCode: code, rateFromUsd },
      req,
    });
    return row;
  }

  async syncLiveRates(actorId: string, req: Request) {
    const res = await fetch('https://open.er-api.com/v6/latest/USD');
    if (!res.ok) {
      throw new Error(`FX API sync failed (${res.status})`);
    }
    const json = (await res.json()) as { rates?: Record<string, number> };
    const rates = json.rates ?? {};
    let updated = 0;
    for (const code of Object.keys(FALLBACK_RATES)) {
      const rate = rates[code];
      if (typeof rate === 'number' && rate > 0) {
        await this.prisma.client.exchangeRate.upsert({
          where: { currencyCode: code },
          update: { rateFromUsd: rate, source: 'API', updatedById: actorId },
          create: { currencyCode: code, rateFromUsd: rate, source: 'API', updatedById: actorId },
        });
        updated++;
      }
    }
    await this.audit.log({
      actorId,
      action: 'admin.fx.sync',
      entity: 'ExchangeRate',
      entityId: 'USD',
      data: { updated },
      req,
    });
    return { ok: true, updated, rates: await this.listRates() };
  }
}

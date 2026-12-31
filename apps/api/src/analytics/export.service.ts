import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import ExcelJS from 'exceljs';
import type { Request } from 'express';
import type { ReportFormat } from '@eventora/db';
import {
  formatMoney,
  maskEmail,
  maskPhone,
  sanitizeSpreadsheetCell,
  type AnalyticsFilter,
  type ReportKey,
} from '@eventora/contracts';
import { PrismaService } from '../common/prisma.service';
import { AdaptersService } from '../common/adapters.service';
import { AuditService } from '../common/audit.service';
import { AnalyticsService } from './analytics.service';
import { BrandingService } from './branding.service';

interface ExportDataset {
  title: string;
  subtitle: string;
  currency: string;
  timezone: string;
  kpis: { label: string; value: string }[];
  headers: string[];
  rows: (string | number)[][];
}

@Injectable()
export class ExportService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly adapters: AdaptersService,
    private readonly audit: AuditService,
    private readonly analytics: AnalyticsService,
    private readonly branding: BrandingService,
  ) {}

  private async buildDataset(
    scope: 'ORGANIZER' | 'ADMIN',
    orgId: string | null,
    reportKey: ReportKey,
    filters: Partial<AnalyticsFilter>,
    maskPii: boolean,
  ): Promise<ExportDataset> {
    if (scope === 'ADMIN' || reportKey === 'admin_platform') {
      const data = await this.analytics.getAdminPlatformReport(filters);
      return {
        title: 'Evlentia Platform Analytics Report',
        subtitle: `Organizers: ${data.counts.organizersTotal} · Live events: ${data.counts.liveEvents}`,
        currency: 'MULTI',
        timezone: 'UTC',
        kpis: [
          { label: 'Organizers', value: String(data.counts.organizersTotal) },
          { label: 'Verified', value: String(data.counts.organizersVerified) },
          { label: 'Live Events', value: String(data.counts.liveEvents) },
          { label: 'Open Reports', value: String(data.counts.openModerationReports) },
        ],
        headers: ['Currency', 'Orders', 'Paid Volume', 'Fees', 'Pending Cash'],
        rows: data.volumeByCurrency.map((v) => [
          v.currency,
          v.orders,
          formatMoney(v.grossMinor, v.currency),
          formatMoney(v.feeMinor, v.currency),
          formatMoney(v.pendingCashMinor, v.currency),
        ]),
      };
    }

    if (!orgId) throw new ForbiddenException('Organization scope required');
    const org = await this.prisma.client.organization.findUnique({ where: { id: orgId } });
    const orgName = org?.name ?? 'Organization';

    if (reportKey === 'attendance') {
      const data = await this.analytics.getAttendanceReport(orgId, filters);
      return {
        title: `${orgName} — Attendance & Gates Report`,
        subtitle: `Issued: ${data.kpis.issuedTickets} · Checked in: ${data.kpis.checkedIn}`,
        currency: org?.currency ?? 'USD',
        timezone: 'UTC',
        kpis: [
          { label: 'Issued Passes', value: String(data.kpis.issuedTickets) },
          { label: 'Checked In', value: String(data.kpis.checkedIn) },
          { label: 'Check-in Rate', value: `${data.kpis.checkInRatePct}%` },
          {
            label: 'No-Show Rate',
            value:
              data.kpis.noShowRatePct !== null ? `${data.kpis.noShowRatePct}%` : 'After session ends',
          },
        ],
        headers: ['Gate', 'Valid Scans', 'Rejected Scans'],
        rows: data.gatePerformance.map((g) => [g.gate, g.valid, g.rejected]),
      };
    }

    if (reportKey === 'payments') {
      const data = await this.analytics.getPaymentsReport(orgId, filters);
      const cur = filters.currency?.toUpperCase() ?? org?.currency ?? 'USD';
      return {
        title: `${orgName} — Payments & Reconciliation Report`,
        subtitle: `Reconciled: ${data.reconciliation.reconciled ? 'Yes' : 'Review difference'}`,
        currency: cur,
        timezone: 'UTC',
        kpis: [
          { label: 'Orders Total', value: formatMoney(data.reconciliation.totalOrderMinor, cur) },
          { label: 'Payments Total', value: formatMoney(data.reconciliation.totalPaymentMinor, cur) },
          { label: 'Refunds', value: formatMoney(data.reconciliation.totalRefundMinor, cur) },
          { label: 'Difference', value: formatMoney(data.reconciliation.differenceMinor, cur) },
        ],
        headers: ['Date', 'Event', 'Provider', 'Reference', 'Status', 'Amount'],
        rows: data.recent.map((p) => [
          new Date(p.createdAt).toISOString(),
          p.eventTitle,
          p.provider,
          p.providerRef,
          p.status,
          formatMoney(p.amountMinor, p.currency),
        ]),
      };
    }

    // Default: Sales & Revenue / Overview detailed orders + attendees
    const [sales, attendees] = await Promise.all([
      this.analytics.getSalesReport(orgId, filters),
      this.prisma.client.attendee.findMany({
        where: {
          event: { organizationId: orgId, ...(filters.eventId ? { id: filters.eventId } : {}) },
        },
        include: {
          event: { select: { title: true } },
          tickets: {
            include: {
              category: { select: { name: true } },
              orderItem: { include: { order: { include: { payments: true } } } },
            },
          },
        },
        orderBy: { createdAt: 'desc' },
        take: 1000,
      }),
    ]);

    return {
      title: `${orgName} — Sales & Revenue Report`,
      subtitle: `Currency: ${sales.currency} · Paid Orders: ${sales.summary.paidOrders}`,
      currency: sales.currency,
      timezone: 'UTC',
      kpis: [
        { label: 'Gross Sales', value: formatMoney(sales.summary.grossMinor, sales.currency) },
        { label: 'Net Revenue', value: formatMoney(sales.summary.netMinor, sales.currency) },
        { label: 'Tickets Sold', value: String(sales.summary.totalTickets) },
        {
          label: 'Avg Order Value',
          value: formatMoney(sales.summary.averageOrderValueMinor, sales.currency),
        },
      ],
      headers: ['Date', 'Reference', 'Event', 'Attendee', 'Email', 'Mobile', 'Category', 'Payment', 'Status', 'Total'],
      rows: attendees.map((a) => {
        const t = a.tickets[0];
        const ord = t?.orderItem?.order;
        const pay = ord?.payments[0];
        return [
          a.createdAt.toISOString(),
          a.reference,
          a.event.title,
          a.name,
          maskPii ? maskEmail(a.email) : (a.email ?? '—'),
          maskPii ? maskPhone(a.mobile) : (a.mobile ?? '—'),
          t?.category.name ?? 'General',
          pay?.provider ?? 'FREE',
          pay?.status ?? 'PAID',
          ord ? formatMoney(ord.totalMinor, ord.currency) : 'FREE',
        ];
      }),
    };
  }

  private async renderCsv(dataset: ExportDataset): Promise<Buffer> {
    const escape = (v: unknown) => {
      const safe = sanitizeSpreadsheetCell(v);
      if (/[",\n\r]/.test(safe)) return `"${safe.replace(/"/g, '""')}"`;
      return safe;
    };
    const lines = [
      dataset.headers.map(escape).join(','),
      ...dataset.rows.map((r) => r.map(escape).join(',')),
    ];
    return Buffer.from('\uFEFF' + lines.join('\r\n') + '\r\n', 'utf8');
  }

  private async renderExcel(
    dataset: ExportDataset,
    logo: { buffer: Buffer | null; mimeType: string } | null,
    generatedBy: string,
  ): Promise<Buffer> {
    const wb = new ExcelJS.Workbook();
    wb.creator = 'Evlentia Reporting';
    wb.created = new Date();

    const summary = wb.addWorksheet('Summary');
    if (logo?.buffer && logo.mimeType === 'image/png') {
      const imgId = wb.addImage({ buffer: logo.buffer as any, extension: 'png' });
      summary.addImage(imgId, { tl: { col: 0, row: 0 }, ext: { width: 140, height: 48 } });
    }
    summary.getCell('A4').value = dataset.title;
    summary.getCell('A4').font = { bold: true, size: 15, color: { argb: 'FF0B2472' } };
    summary.getCell('A5').value = `${dataset.subtitle} · Generated by ${generatedBy} on ${new Date().toISOString()}`;
    summary.getCell('A5').font = { size: 10, color: { argb: 'FF526085' } };

    summary.getCell('A7').value = 'KPI';
    summary.getCell('B7').value = 'Value';
    summary.getRow(7).font = { bold: true };
    dataset.kpis.forEach((k, idx) => {
      summary.getCell(`A${8 + idx}`).value = sanitizeSpreadsheetCell(k.label);
      summary.getCell(`B${8 + idx}`).value = sanitizeSpreadsheetCell(k.value);
    });
    summary.columns = [{ width: 28 }, { width: 28 }];

    const detail = wb.addWorksheet('Details', {
      views: [{ state: 'frozen', ySplit: 1 }],
    });
    detail.addRow(dataset.headers.map(sanitizeSpreadsheetCell));
    detail.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
    detail.getRow(1).fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: 'FF0B2472' },
    };

    for (const row of dataset.rows) {
      detail.addRow(
        row.map((cell) => (typeof cell === 'number' ? cell : sanitizeSpreadsheetCell(cell))),
      );
    }
    detail.columns.forEach((col) => {
      col.width = 20;
    });

    const arr = await wb.xlsx.writeBuffer();
    return Buffer.from(arr);
  }

  private async renderPdf(
    dataset: ExportDataset,
    logo: { buffer: Buffer | null; mimeType: string } | null,
    settings: {
      headerPosition: string;
      logoSize: string;
      footerText: string;
      accentColor: string;
      confidentialityNote: string;
    },
    opts: { pageSize: 'A4' | 'LETTER'; orientation: 'PORTRAIT' | 'LANDSCAPE'; generatedBy: string },
  ): Promise<Buffer> {
    const loadPdfkit = (globalThis as { __evlentiaExternals?: { loadPdfkit?: () => Promise<any> } })
      .__evlentiaExternals?.loadPdfkit;
    const PDFDocument = loadPdfkit ? await loadPdfkit() : (await import('pdfkit')).default;
    return new Promise<Buffer>((resolve, reject) => {
      const doc = new PDFDocument({
        size: opts.pageSize,
        layout: opts.orientation === 'LANDSCAPE' ? 'landscape' : 'portrait',
        margin: 42,
        bufferPages: true,
      });
      const chunks: Buffer[] = [];
      doc.on('data', (c: Buffer) => chunks.push(c));
      doc.on('end', () => resolve(Buffer.concat(chunks)));
      doc.on('error', reject);

      const pageW = doc.page.width - 84;
      const logoH = settings.logoSize === 'SM' ? 26 : settings.logoSize === 'LG' ? 48 : 36;

      if (logo?.buffer && logo.mimeType === 'image/png') {
        const x =
          settings.headerPosition === 'CENTER'
            ? (doc.page.width - 110) / 2
            : settings.headerPosition === 'RIGHT'
              ? doc.page.width - 42 - 110
              : 42;
        doc.image(logo.buffer, x, 30, { fit: [110, logoH] });
      }

      doc.moveDown(3);
      doc.fillColor(settings.accentColor).fontSize(18).text(dataset.title);
      doc
        .fillColor('#526085')
        .fontSize(9)
        .text(
          `${dataset.subtitle} · Timezone: ${dataset.timezone} · Generated: ${new Date().toISOString()} by ${opts.generatedBy}`,
        );
      doc.moveDown(0.6);
      doc.rect(42, doc.y, pageW, 1.5).fill(settings.accentColor);
      doc.moveDown(1);

      // KPI cards row
      const kpiW = pageW / Math.max(1, dataset.kpis.length);
      const kpiY = doc.y;
      dataset.kpis.forEach((k, i) => {
        const x = 42 + i * kpiW;
        doc.roundedRect(x, kpiY, kpiW - 8, 44, 6).fillAndStroke('#F5F7FC', '#DCE3F2');
        doc.fillColor('#526085').fontSize(8).text(k.label, x + 8, kpiY + 8, { width: kpiW - 20 });
        doc.fillColor('#0B2472').fontSize(11).text(k.value, x + 8, kpiY + 22, { width: kpiW - 20 });
      });
      doc.y = kpiY + 58;

      // Table with repeating headers across pages
      const colW = pageW / Math.max(1, dataset.headers.length);
      const drawHeader = () => {
        const y = doc.y;
        doc.rect(42, y, pageW, 20).fill('#0B2472');
        dataset.headers.forEach((h, i) => {
          doc
            .fillColor('#FFFFFF')
            .fontSize(7.5)
            .text(h, 45 + i * colW, y + 6, { width: colW - 6, ellipsis: true, lineBreak: false });
        });
        doc.y = y + 22;
      };

      drawHeader();

      for (const row of dataset.rows.slice(0, 250)) {
        if (doc.y > doc.page.height - 90) {
          doc.addPage();
          drawHeader();
        }
        const y = doc.y;
        row.forEach((cell, i) => {
          doc
            .fillColor('#1E293B')
            .fontSize(7.5)
            .text(String(cell), 45 + i * colW, y, {
              width: colW - 6,
              ellipsis: true,
              lineBreak: false,
            });
        });
        doc.y = y + 15;
      }

      // Page numbers & confidentiality footer on every page
      const range = doc.bufferedPageRange();
      for (let i = range.start; i < range.start + range.count; i++) {
        doc.switchToPage(i);
        doc
          .fillColor('#526085')
          .fontSize(7.5)
          .text(
            `${settings.footerText} · ${settings.confidentialityNote} · Page ${i + 1} of ${range.count}`,
            42,
            doc.page.height - 32,
            { width: pageW, align: 'center' },
          );
      }

      doc.end();
    });
  }

  async createExport(input: {
    scope: 'ORGANIZER' | 'ADMIN';
    organizationId: string | null;
    userId: string;
    userEmail: string;
    reportKey: ReportKey;
    format: ReportFormat;
    pageSize: 'A4' | 'LETTER';
    orientation: 'PORTRAIT' | 'LANDSCAPE';
    filters: Partial<AnalyticsFilter>;
    maskPii: boolean;
    req: Request;
  }) {
    const [dataset, settings, logo] = await Promise.all([
      this.buildDataset(
        input.scope,
        input.organizationId,
        input.reportKey,
        input.filters,
        input.maskPii,
      ),
      this.branding.getSettings(null),
      this.branding.getActiveLogo(input.organizationId, 'LIGHT'),
    ]);

    let buffer: Buffer;
    let contentType: string;
    let ext: string;

    if (input.format === 'CSV') {
      buffer = await this.renderCsv(dataset);
      contentType = 'text/csv; charset=utf-8';
      ext = 'csv';
    } else if (input.format === 'XLSX') {
      buffer = await this.renderExcel(dataset, logo, input.userEmail);
      contentType = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
      ext = 'xlsx';
    } else {
      buffer = await this.renderPdf(dataset, logo, settings, {
        pageSize: input.pageSize,
        orientation: input.orientation,
        generatedBy: input.userEmail,
      });
      contentType = 'application/pdf';
      ext = 'pdf';
    }

    const filename = `evlentia-${input.reportKey}-${new Date().toISOString().slice(0, 10)}.${ext}`;
    const storageKey = `exports/${input.organizationId ?? 'platform'}/${Date.now()}-${filename}`;
    await this.adapters.storage.put(storageKey, buffer, contentType);

    const record = await this.prisma.client.reportExport.create({
      data: {
        organizationId: input.organizationId,
        userId: input.userId,
        scope: input.scope,
        reportKey: input.reportKey,
        format: input.format,
        pageSize: input.pageSize,
        orientation: input.orientation,
        filters: input.filters as object,
        brandAssetId: logo?.assetId ?? null,
        brandAssetSnapshot: logo
          ? ({ assetId: logo.assetId, filename: logo.filename, mimeType: logo.mimeType } as object)
          : undefined,
        status: 'READY',
        storageKey,
        filename,
        rowCount: dataset.rows.length,
        expiresAt: new Date(Date.now() + 7 * 86400_000),
        completedAt: new Date(),
      },
    });

    await this.audit.log({
      organizationId: input.organizationId,
      actorId: input.userId,
      action: 'report.export',
      entity: 'ReportExport',
      entityId: record.id,
      data: {
        reportKey: input.reportKey,
        format: input.format,
        rowCount: dataset.rows.length,
        brandAssetId: logo?.assetId ?? null,
        maskPii: input.maskPii,
      },
      req: input.req,
    });

    return record;
  }

  async listExports(organizationId: string | null, scope: 'ORGANIZER' | 'ADMIN') {
    return this.prisma.client.reportExport.findMany({
      where: scope === 'ADMIN' ? { scope: 'ADMIN' } : { organizationId },
      orderBy: { createdAt: 'desc' },
      take: 30,
    });
  }

  async downloadExport(id: string, organizationId: string | null, scope: 'ORGANIZER' | 'ADMIN') {
    const row = await this.prisma.client.reportExport.findUnique({ where: { id } });
    if (!row || !row.storageKey) throw new NotFoundException('Export not found');
    if (scope === 'ORGANIZER' && row.organizationId !== organizationId) {
      throw new ForbiddenException('You do not have access to this export');
    }
    if (row.expiresAt < new Date()) {
      throw new ForbiddenException('This export link has expired');
    }
    const obj = await this.adapters.storage.get(row.storageKey);
    if (!obj) throw new NotFoundException('Export file no longer available');
    return { body: obj.body, contentType: obj.contentType, filename: row.filename ?? 'report' };
  }
}

import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import type { Request } from 'express';
import type { BrandAssetVariant } from '@eventora/db';
import { PrismaService } from '../common/prisma.service';
import { AdaptersService } from '../common/adapters.service';
import { AuditService } from '../common/audit.service';
import { sha256 } from '../common/crypto';
import { env } from '../common/env';

const MAX_LOGO_BYTES = 2 * 1024 * 1024; // 2 MB

/**
 * Strips scripts, foreignObject, inline event handlers, and javascript: URIs from SVG.
 */
export function sanitizeSvg(svg: string): string {
  return svg
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<iframe[\s\S]*?<\/iframe>/gi, '')
    .replace(/<object[\s\S]*?<\/object>/gi, '')
    .replace(/<foreignObject[\s\S]*?<\/foreignObject>/gi, '')
    .replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/javascript\s*:/gi, '');
}

@Injectable()
export class BrandingService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly adapters: AdaptersService,
    private readonly audit: AuditService,
  ) {}

  private assetUrl(key: string) {
    return `${env.apiUrl}/api/v1/media/${key}`;
  }

  async getSettings(organizationId: string | null = null) {
    const row = await this.prisma.client.reportSetting.findFirst({
      where: { organizationId },
    });
    if (row) return row;
    return this.prisma.client.reportSetting.create({
      data: { organizationId },
    });
  }

  async updateSettings(
    actorId: string,
    input: {
      headerPosition: string;
      logoSize: string;
      footerText: string;
      accentColor: string;
      confidentialityNote: string;
      coBrandingEnabled: boolean;
    },
    req: Request,
    organizationId: string | null = null,
  ) {
    const existing = await this.prisma.client.reportSetting.findFirst({
      where: { organizationId },
    });
    const saved = existing
      ? await this.prisma.client.reportSetting.update({
          where: { id: existing.id },
          data: { ...input, updatedById: actorId },
        })
      : await this.prisma.client.reportSetting.create({
          data: { organizationId, ...input, updatedById: actorId },
        });

    await this.audit.log({
      organizationId,
      actorId,
      action: 'branding.settings.update',
      entity: 'ReportSetting',
      entityId: saved.id,
      data: input,
      req,
    });
    return saved;
  }

  async listAssets(organizationId: string | null = null) {
    const items = await this.prisma.client.brandAsset.findMany({
      where: { organizationId },
      include: { _count: { select: { exports: true } } },
      orderBy: [{ variant: 'asc' }, { version: 'desc' }],
    });
    return items.map((a) => ({
      ...a,
      url: this.assetUrl(a.storageKey),
      inUseCount: a._count.exports,
    }));
  }

  async getActiveLogo(
    organizationId: string | null = null,
    variant: BrandAssetVariant = 'LIGHT',
  ): Promise<{ assetId: string | null; buffer: Buffer | null; mimeType: string; filename: string } | null> {
    // Optional organizer co-branding if enabled by admin
    if (organizationId) {
      const platformSettings = await this.getSettings(null);
      if (platformSettings.coBrandingEnabled) {
        const orgAsset = await this.prisma.client.brandAsset.findFirst({
          where: { organizationId, variant, status: 'ACTIVE' },
          orderBy: { version: 'desc' },
        });
        if (orgAsset) {
          const obj = await this.adapters.storage.get(orgAsset.storageKey);
          if (obj) {
            return {
              assetId: orgAsset.id,
              buffer: obj.body,
              mimeType: orgAsset.mimeType,
              filename: orgAsset.filename,
            };
          }
        }
      }
    }

    const active = await this.prisma.client.brandAsset.findFirst({
      where: { organizationId: null, variant, status: 'ACTIVE' },
      orderBy: { version: 'desc' },
    });
    if (active) {
      const obj = await this.adapters.storage.get(active.storageKey);
      if (obj) {
        return {
          assetId: active.id,
          buffer: obj.body,
          mimeType: active.mimeType,
          filename: active.filename,
        };
      }
    }

    // Fallback to default Evlentia logo (§6)
    const fallbackPath = path.resolve(__dirname, '../../../../EvlentiaLogo.png');
    try {
      const buf = await fs.readFile(fallbackPath);
      return { assetId: null, buffer: buf, mimeType: 'image/png', filename: 'EvlentiaLogo.png' };
    } catch {
      return null;
    }
  }

  async uploadAsset(
    actorId: string,
    variant: BrandAssetVariant,
    file: { buffer: Buffer; size: number; originalname?: string; mimetype?: string } | undefined,
    req: Request,
    organizationId: string | null = null,
  ) {
    if (!file || !file.buffer?.length) {
      throw new BadRequestException('Choose a PNG or SVG logo file to upload');
    }
    if (file.size > MAX_LOGO_BYTES) {
      throw new BadRequestException('Logo file must be 2 MB or smaller');
    }

    let finalBuf: Buffer;
    let mimeType: string;
    let width: number | null = null;
    let height: number | null = null;
    let ext: string;

    const isPngMagic =
      file.buffer.length >= 8 &&
      file.buffer[0] === 0x89 &&
      file.buffer[1] === 0x50 &&
      file.buffer[2] === 0x4e &&
      file.buffer[3] === 0x47;

    const headText = file.buffer.slice(0, 512).toString('utf8').trim();
    const isSvgText = headText.includes('<svg') || headText.startsWith('<?xml');

    if (isPngMagic) {
      try {
        const meta = await sharp(file.buffer).metadata();
        if (!meta.width || !meta.height) throw new Error('Invalid PNG');
        width = meta.width;
        height = meta.height;
        // Re-encode PNG cleanly to strip unsafe chunks
        finalBuf = await sharp(file.buffer).png().toBuffer();
        mimeType = 'image/png';
        ext = 'png';
      } catch {
        throw new BadRequestException('Invalid or corrupted PNG file');
      }
    } else if (isSvgText) {
      const sanitized = sanitizeSvg(file.buffer.toString('utf8'));
      if (!sanitized.includes('<svg')) {
        throw new BadRequestException('Invalid SVG file');
      }
      finalBuf = Buffer.from(sanitized, 'utf8');
      mimeType = 'image/svg+xml';
      ext = 'svg';
    } else {
      throw new BadRequestException('Only PNG or SVG logo files are allowed');
    }

    const latest = await this.prisma.client.brandAsset.findFirst({
      where: { organizationId, variant },
      orderBy: { version: 'desc' },
    });
    const nextVersion = (latest?.version ?? 0) + 1;

    const scopeDir = organizationId ? `org-${organizationId}` : 'platform';
    const key = `branding/${scopeDir}/${variant.toLowerCase()}-v${nextVersion}-${Date.now()}.${ext}`;
    await this.adapters.storage.put(key, finalBuf, mimeType);

    const status = organizationId ? 'PENDING_APPROVAL' : 'ACTIVE';

    const asset = await this.prisma.client.$transaction(async (tx) => {
      if (status === 'ACTIVE') {
        await tx.brandAsset.updateMany({
          where: { organizationId, variant, status: 'ACTIVE' },
          data: { status: 'ARCHIVED' },
        });
      }
      return tx.brandAsset.create({
        data: {
          organizationId,
          variant,
          filename: file.originalname ?? `logo-v${nextVersion}.${ext}`,
          storageKey: key,
          mimeType,
          width,
          height,
          sizeBytes: finalBuf.length,
          sha256: sha256(finalBuf.toString('base64')),
          version: nextVersion,
          status,
          createdById: actorId,
        },
      });
    });

    await this.audit.log({
      organizationId,
      actorId,
      action: 'branding.asset.upload',
      entity: 'BrandAsset',
      entityId: asset.id,
      data: { variant, version: nextVersion, mimeType, sizeBytes: finalBuf.length },
      req,
    });

    return { ...asset, url: this.assetUrl(asset.storageKey) };
  }

  async activateAsset(id: string, actorId: string, req: Request) {
    const asset = await this.prisma.client.brandAsset.findUnique({ where: { id } });
    if (!asset) throw new NotFoundException('Brand asset not found');

    const updated = await this.prisma.client.$transaction(async (tx) => {
      await tx.brandAsset.updateMany({
        where: {
          organizationId: asset.organizationId,
          variant: asset.variant,
          status: 'ACTIVE',
        },
        data: { status: 'ARCHIVED' },
      });
      return tx.brandAsset.update({
        where: { id: asset.id },
        data: { status: 'ACTIVE' },
      });
    });

    await this.audit.log({
      organizationId: asset.organizationId,
      actorId,
      action: 'branding.asset.activate',
      entity: 'BrandAsset',
      entityId: asset.id,
      data: { variant: asset.variant, version: asset.version },
      req,
    });
    return { ...updated, url: this.assetUrl(updated.storageKey) };
  }

  async archiveAsset(id: string, actorId: string, req: Request) {
    const asset = await this.prisma.client.brandAsset.findUnique({ where: { id } });
    if (!asset) throw new NotFoundException('Brand asset not found');

    const updated = await this.prisma.client.brandAsset.update({
      where: { id: asset.id },
      data: { status: 'ARCHIVED' },
    });
    await this.audit.log({
      organizationId: asset.organizationId,
      actorId,
      action: 'branding.asset.archive',
      entity: 'BrandAsset',
      entityId: asset.id,
      req,
    });
    return { ...updated, url: this.assetUrl(updated.storageKey) };
  }

  async deleteAsset(id: string, actorId: string, req: Request) {
    const asset = await this.prisma.client.brandAsset.findUnique({
      where: { id },
      include: { _count: { select: { exports: true } } },
    });
    if (!asset) throw new NotFoundException('Brand asset not found');
    if (asset.status === 'ACTIVE') {
      throw new ConflictException('An active logo cannot be deleted. Archive or replace it first.');
    }
    if (asset._count.exports > 0) {
      throw new ConflictException(
        `This logo is referenced by ${asset._count.exports} stored report(s) and cannot be permanently deleted.`,
      );
    }

    await this.prisma.client.brandAsset.delete({ where: { id: asset.id } });
    await this.adapters.storage.delete(asset.storageKey).catch(() => {});

    await this.audit.log({
      organizationId: asset.organizationId,
      actorId,
      action: 'branding.asset.delete',
      entity: 'BrandAsset',
      entityId: asset.id,
      req,
    });
    return { ok: true };
  }

  async previewPdfBuffer(): Promise<Buffer> {
    const [settings, logo] = await Promise.all([
      this.getSettings(null),
      this.getActiveLogo(null, 'LIGHT'),
    ]);

    const loadPdfkit = (globalThis as { __evlentiaExternals?: { loadPdfkit?: () => Promise<any> } })
      .__evlentiaExternals?.loadPdfkit;
    const PDFDocument = loadPdfkit ? await loadPdfkit() : (await import('pdfkit')).default;
    return new Promise<Buffer>((resolve, reject) => {
      const doc = new PDFDocument({ size: 'A4', margin: 48, bufferPages: true });
      const chunks: Buffer[] = [];
      doc.on('data', (c: Buffer) => chunks.push(c));
      doc.on('end', () => resolve(Buffer.concat(chunks)));
      doc.on('error', reject);

      const pageW = doc.page.width - 96;
      const logoH = settings.logoSize === 'SM' ? 28 : settings.logoSize === 'LG' ? 54 : 40;

      if (logo?.buffer && logo.mimeType === 'image/png') {
        const x =
          settings.headerPosition === 'CENTER'
            ? (doc.page.width - 120) / 2
            : settings.headerPosition === 'RIGHT'
              ? doc.page.width - 48 - 120
              : 48;
        doc.image(logo.buffer, x, 36, { fit: [120, logoH] });
      }

      doc.moveDown(3.5);
      doc.fillColor(settings.accentColor).fontSize(20).text('Evlentia Branding Preview Report');
      doc
        .fillColor('#526085')
        .fontSize(10)
        .text(`Generated: ${new Date().toISOString()} · Timezone: UTC · Accent: ${settings.accentColor}`);

      doc.moveDown(1);
      doc.rect(48, doc.y, pageW, 2).fill(settings.accentColor);
      doc.moveDown(1.5);

      doc.fillColor('#0B2472').fontSize(12).text('Sample KPI Summary');
      doc.moveDown(0.5);
      doc
        .fillColor('#334155')
        .fontSize(10)
        .text('Tickets Sold: 250   |   Net Revenue: USD 4,250.00   |   Check-in Rate: 88.4%');

      doc.moveDown(2);
      doc.fillColor('#526085').fontSize(9).text(settings.confidentialityNote);
      doc.moveDown(0.5);
      doc.fillColor('#0B2472').fontSize(9).text(`${settings.footerText} · Page 1 of 1`);

      doc.end();
    });
  }
}

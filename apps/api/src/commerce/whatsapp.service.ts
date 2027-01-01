import crypto from 'node:crypto';
import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { Request } from 'express';
import { PrismaService } from '../common/prisma.service';
import { AuditService } from '../common/audit.service';
import { decryptSecret, encryptSecret } from '../common/crypto';

export interface WhatsAppSendParams {
  phoneE164: string;
  templateKey: string;
  text: string;
  orderId?: string | null;
  idempotencyKey: string;
  documentBase64?: string;
  documentFilename?: string;
  documentMime?: string;
}

@Injectable()
export class WhatsAppService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async ensureDefaultConfig() {
    const active = await this.prisma.client.whatsAppProviderConfig.findFirst({
      where: { isActive: true },
    });
    if (active) return active;
    return this.prisma.client.whatsAppProviderConfig.upsert({
      where: { id: 'wa-sandbox-default' },
      update: { isActive: true, activeSlot: 'ACTIVE' },
      create: {
        id: 'wa-sandbox-default',
        provider: 'SANDBOX',
        environment: 'TEST',
        isActive: true,
        activeSlot: 'ACTIVE',
      },
    });
  }

  async getConfig() {
    const active = await this.ensureDefaultConfig();
    const all = await this.prisma.client.whatsAppProviderConfig.findMany({
      orderBy: { updatedAt: 'desc' },
    });
    const recipients = await this.prisma.client.whatsAppTestRecipient.findMany({
      orderBy: { createdAt: 'desc' },
    });
    const mask = (cfg: typeof active) => ({
      id: cfg.id,
      provider: cfg.provider,
      environment: cfg.environment,
      baseUrl: cfg.baseUrl,
      sessionId: cfg.sessionId,
      phoneNumberId: cfg.phoneNumberId,
      businessAccountId: cfg.businessAccountId,
      hasApiKey: Boolean(cfg.apiKeyEncrypted),
      hasWebhookSecret: Boolean(cfg.webhookSecretEncrypted),
      isActive: cfg.isActive,
      updatedAt: cfg.updatedAt,
    });
    return {
      active: mask(active),
      configs: all.map(mask),
      testRecipients: recipients,
    };
  }

  async saveConfig(
    actorId: string,
    input: {
      provider: 'SANDBOX' | 'OPENWA' | 'CLOUD_API';
      environment: 'TEST' | 'PRODUCTION';
      baseUrl?: string | null;
      sessionId?: string | null;
      phoneNumberId?: string | null;
      businessAccountId?: string | null;
      apiKey?: string | null;
      webhookSecret?: string | null;
    },
    req: Request,
  ) {
    // Section 11D hard safety rule: OpenWA is strictly TEST environment only
    if (input.provider === 'OPENWA' && input.environment === 'PRODUCTION') {
      throw new BadRequestException(
        'OpenWA is only permitted in TEST environment. Use Meta Cloud API (CLOUD_API) for PRODUCTION.',
      );
    }

    const id = `wa-${input.provider.toLowerCase()}`;
    const existing = await this.prisma.client.whatsAppProviderConfig.findUnique({ where: { id } });

    const apiKeyEncrypted =
      input.apiKey && input.apiKey.trim()
        ? encryptSecret(input.apiKey.trim())
        : (existing?.apiKeyEncrypted ?? null);
    const webhookSecretEncrypted =
      input.webhookSecret && input.webhookSecret.trim()
        ? encryptSecret(input.webhookSecret.trim())
        : (existing?.webhookSecretEncrypted ?? null);

    // Clear activeSlot on all other configs before activating this one
    await this.prisma.client.whatsAppProviderConfig.updateMany({
      where: { id: { not: id } },
      data: { isActive: false, activeSlot: null },
    });

    const saved = await this.prisma.client.whatsAppProviderConfig.upsert({
      where: { id },
      update: {
        provider: input.provider,
        environment: input.environment,
        baseUrl: input.baseUrl?.trim() || null,
        sessionId: input.sessionId?.trim() || null,
        phoneNumberId: input.phoneNumberId?.trim() || null,
        businessAccountId: input.businessAccountId?.trim() || null,
        apiKeyEncrypted,
        webhookSecretEncrypted,
        isActive: true,
        activeSlot: 'ACTIVE',
        updatedBy: actorId,
      },
      create: {
        id,
        provider: input.provider,
        environment: input.environment,
        baseUrl: input.baseUrl?.trim() || null,
        sessionId: input.sessionId?.trim() || null,
        phoneNumberId: input.phoneNumberId?.trim() || null,
        businessAccountId: input.businessAccountId?.trim() || null,
        apiKeyEncrypted,
        webhookSecretEncrypted,
        isActive: true,
        activeSlot: 'ACTIVE',
        updatedBy: actorId,
      },
    });

    await this.audit.log({
      actorId,
      action: 'admin.whatsapp.config.update',
      entity: 'WhatsAppProviderConfig',
      entityId: saved.id,
      data: { provider: saved.provider, environment: saved.environment },
      req,
    });

    return this.getConfig();
  }

  async addTestRecipient(actorId: string, phoneE164: string, label?: string) {
    const clean = phoneE164.trim();
    if (!/^\+\d{7,15}$/.test(clean)) {
      throw new BadRequestException('Enter a valid E.164 phone number starting with + (e.g. +97333123456)');
    }
    return this.prisma.client.whatsAppTestRecipient.upsert({
      where: { phoneE164: clean },
      update: { label: label?.trim() || null, addedBy: actorId },
      create: { phoneE164: clean, label: label?.trim() || null, addedBy: actorId },
    });
  }

  async removeTestRecipient(phoneE164: string) {
    await this.prisma.client.whatsAppTestRecipient
      .delete({ where: { phoneE164 } })
      .catch(() => {});
    return { ok: true };
  }

  async recordConsent(phoneE164: string, orderId: string | null, optedIn: boolean, source: string) {
    if (!phoneE164) return null;
    return this.prisma.client.whatsAppConsent.create({
      data: { phoneE164, orderId, optedIn, source },
    });
  }

  async listMessages(limit = 50) {
    return this.prisma.client.whatsAppMessage.findMany({
      orderBy: { createdAt: 'desc' },
      take: Math.min(200, Math.max(1, limit)),
      include: { providerConfig: { select: { provider: true, environment: true } } },
    });
  }

  /**
   * Sends a WhatsApp message through the single active provider (SANDBOX, OPENWA, or CLOUD_API).
   * Strictly idempotent via `idempotencyKey`. Never throws to callers that want best-effort delivery.
   */
  async sendMessage(params: WhatsAppSendParams) {
    const existing = await this.prisma.client.whatsAppMessage.findUnique({
      where: { idempotencyKey: params.idempotencyKey },
    });
    if (existing) return existing;

    const cfg = await this.ensureDefaultConfig();
    const record = await this.prisma.client.whatsAppMessage.create({
      data: {
        providerConfigId: cfg.id,
        orderId: params.orderId ?? null,
        phoneE164: params.phoneE164,
        templateKey: params.templateKey,
        idempotencyKey: params.idempotencyKey,
        status: 'QUEUED',
      },
    });

    try {
      if (cfg.provider === 'SANDBOX') {
        await this.prisma.client.sandboxMessage.create({
          data: {
            channel: 'WHATSAPP',
            recipient: params.phoneE164,
            subject: `WhatsApp [${params.templateKey}]`,
            body: params.text,
          },
        });
        return this.prisma.client.whatsAppMessage.update({
          where: { id: record.id },
          data: {
            status: 'SENT',
            providerMessageId: `sandbox-wa-${crypto.randomBytes(4).toString('hex')}`,
            sentAt: new Date(),
          },
        });
      }

      if (cfg.provider === 'OPENWA') {
        if (cfg.environment !== 'TEST') {
          throw new Error('OPENWA_BLOCKED_IN_PRODUCTION');
        }
        // Enforce allowlist for OpenWA testing
        const allowed = await this.prisma.client.whatsAppTestRecipient.findUnique({
          where: { phoneE164: params.phoneE164 },
        });
        if (!allowed) {
          return this.prisma.client.whatsAppMessage.update({
            where: { id: record.id },
            data: { status: 'FAILED', errorCode: 'RECIPIENT_NOT_ALLOWLISTED' },
          });
        }
        const baseUrl = (cfg.baseUrl ?? '').replace(/\/$/, '');
        const sessionId = cfg.sessionId ?? '';
        const apiKey = cfg.apiKeyEncrypted ? decryptSecret(cfg.apiKeyEncrypted) : '';
        if (!baseUrl || !sessionId || !apiKey) {
          throw new Error('OPENWA_CONFIG_INCOMPLETE');
        }
        const chatId = `${params.phoneE164.replace(/^\+/, '')}@c.us`;
        const endpoint = params.documentBase64
          ? `${baseUrl}/api/sessions/${encodeURIComponent(sessionId)}/messages/send-document`
          : `${baseUrl}/api/sessions/${encodeURIComponent(sessionId)}/messages/send-text`;
        const payload = params.documentBase64
          ? {
              chatId,
              caption: params.text,
              file: {
                data: params.documentBase64,
                mimetype: params.documentMime || 'image/png',
                filename: params.documentFilename || 'ticket-pass.png',
              },
            }
          : { chatId, text: params.text };

        const resp = await fetch(endpoint, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-API-Key': apiKey,
            'Idempotency-Key': params.idempotencyKey,
          },
          body: JSON.stringify(payload),
          signal: AbortSignal.timeout(15000),
        });
        const body = (await resp.json().catch(() => ({}))) as { id?: string; messageId?: string; message?: string };
        if (!resp.ok) {
          return this.prisma.client.whatsAppMessage.update({
            where: { id: record.id },
            data: {
              status: resp.status === 503 ? 'UNKNOWN' : 'FAILED',
              errorCode: `HTTP_${resp.status}`,
            },
          });
        }
        return this.prisma.client.whatsAppMessage.update({
          where: { id: record.id },
          data: {
            status: 'SENT',
            providerMessageId: body.id ?? body.messageId ?? `openwa-${Date.now()}`,
            sentAt: new Date(),
          },
        });
      }

      if (cfg.provider === 'CLOUD_API') {
        const phoneNumberId = cfg.phoneNumberId ?? '';
        const token = cfg.apiKeyEncrypted ? decryptSecret(cfg.apiKeyEncrypted) : '';
        if (!phoneNumberId || !token) {
          throw new Error('CLOUD_API_CONFIG_INCOMPLETE');
        }
        const resp = await fetch(
          `https://graph.facebook.com/v21.0/${encodeURIComponent(phoneNumberId)}/messages`,
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${token}`,
            },
            body: JSON.stringify({
              messaging_product: 'whatsapp',
              to: params.phoneE164.replace(/^\+/, ''),
              type: 'text',
              text: { body: params.text },
            }),
            signal: AbortSignal.timeout(15000),
          },
        );
        const body = (await resp.json().catch(() => ({}))) as {
          messages?: { id?: string }[];
          error?: { code?: number; message?: string };
        };
        if (!resp.ok) {
          return this.prisma.client.whatsAppMessage.update({
            where: { id: record.id },
            data: {
              status: 'FAILED',
              errorCode: String(body.error?.code ?? `HTTP_${resp.status}`),
            },
          });
        }
        return this.prisma.client.whatsAppMessage.update({
          where: { id: record.id },
          data: {
            status: 'SENT',
            providerMessageId: body.messages?.[0]?.id ?? `meta-${Date.now()}`,
            sentAt: new Date(),
          },
        });
      }

      return record;
    } catch (err) {
      return this.prisma.client.whatsAppMessage.update({
        where: { id: record.id },
        data: {
          status: 'FAILED',
          errorCode: err instanceof Error ? err.message.slice(0, 60) : 'SEND_ERROR',
        },
      });
    }
  }

  async handleWebhook(provider: string, rawBody: string, signature: string | undefined, payload: any) {
    const prov = provider.toUpperCase();
    const cfg = await this.prisma.client.whatsAppProviderConfig.findFirst({
      where: { provider: prov },
    });
    if (!cfg) throw new NotFoundException('WhatsApp provider configuration not found');

    if (cfg.webhookSecretEncrypted && signature) {
      const secret = decryptSecret(cfg.webhookSecretEncrypted);
      const expected = crypto.createHmac('sha256', secret).update(rawBody).digest('hex');
      const provided = signature.replace(/^sha256=/, '');
      if (provided !== expected) {
        throw new BadRequestException('Invalid webhook signature');
      }
    }

    const deliveryKey =
      String(payload?.id ?? payload?.eventId ?? crypto.createHash('sha256').update(rawBody).digest('hex'));
    const existing = await this.prisma.client.whatsAppWebhookEvent.findUnique({
      where: { providerConfigId_deliveryKey: { providerConfigId: cfg.id, deliveryKey } },
    });
    if (existing) return { duplicate: true };

    await this.prisma.client.whatsAppWebhookEvent.create({
      data: {
        providerConfigId: cfg.id,
        deliveryKey,
        eventType: String(payload?.event ?? payload?.type ?? 'status'),
        payload: payload ?? {},
        processedAt: new Date(),
      },
    });

    const msgId = payload?.messageId ?? payload?.entry?.[0]?.changes?.[0]?.value?.statuses?.[0]?.id;
    const rawStatus = String(
      payload?.status ?? payload?.entry?.[0]?.changes?.[0]?.value?.statuses?.[0]?.status ?? '',
    ).toUpperCase();
    if (msgId && ['DELIVERED', 'READ', 'FAILED', 'SENT'].includes(rawStatus)) {
      await this.prisma.client.whatsAppMessage.updateMany({
        where: { providerMessageId: String(msgId) },
        data: {
          status: rawStatus,
          ...(rawStatus === 'DELIVERED' ? { deliveredAt: new Date() } : {}),
        },
      });
    }

    return { ok: true };
  }
}

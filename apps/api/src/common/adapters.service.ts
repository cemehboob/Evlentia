import { Injectable } from '@nestjs/common';
import {
  EmailAdapter,
  LocalStorageAdapter,
  MapsAdapter,
  PaymentAdapter,
  PlainMapsAdapter,
  SandboxEmailAdapter,
  SandboxPaymentAdapter,
  SandboxSmsAdapter,
  SmsAdapter,
  SmtpEmailAdapter,
  StorageAdapter,
  StripePaymentAdapter,
  TapPaymentAdapter,
  TwilioSmsAdapter,
} from '@eventora/adapters';
import { PrismaService } from './prisma.service';
import { env } from './env';

@Injectable()
export class AdaptersService {
  readonly email: EmailAdapter;
  readonly sms: SmsAdapter;
  readonly payment: PaymentAdapter;
  readonly storage: StorageAdapter;
  readonly maps: MapsAdapter;

  constructor(private readonly prisma: PrismaService) {
    const sink = async (record: {
      channel: 'email' | 'sms' | 'whatsapp';
      recipient: string;
      subject?: string;
      body: string;
      attachments?: unknown;
    }) => {
      const row = await this.prisma.client.sandboxMessage.create({
        data: {
          channel: record.channel,
          recipient: record.recipient,
          subject: record.subject ?? null,
          body: record.body,
          attachments: (record.attachments as object | undefined) ?? undefined,
        },
      });
      return row.id;
    };

    if (env.emailProvider === 'smtp' && env.smtpHost) {
      this.email = new SmtpEmailAdapter({
        host: env.smtpHost,
        port: env.smtpPort,
        secure: env.smtpSecure,
        user: env.smtpUser || undefined,
        pass: env.smtpPass || undefined,
        from: env.emailFrom,
      });
      console.log(`[email] Using SMTP adapter (${env.smtpHost}:${env.smtpPort})`);
    } else {
      this.email = new SandboxEmailAdapter(sink);
    }

    if (env.smsProvider === 'twilio' && env.twilioAccountSid && env.twilioAuthToken && env.twilioFrom) {
      this.sms = new TwilioSmsAdapter({
        accountSid: env.twilioAccountSid,
        authToken: env.twilioAuthToken,
        from: env.twilioFrom,
      });
      console.log('[sms] Using Twilio live SMS adapter');
    } else {
      this.sms = new SandboxSmsAdapter(sink);
    }

    if (env.paymentProvider === 'tap' && env.tapSecretKey) {
      this.payment = new TapPaymentAdapter(env.tapSecretKey);
      console.log('[payment] Using Tap Payments adapter (Bahrain/GCC)');
    } else if (env.paymentProvider === 'stripe' && env.stripeSecretKey) {
      this.payment = new StripePaymentAdapter(env.stripeSecretKey, env.stripeWebhookSecret || undefined);
      console.log('[payment] Using Stripe Payments adapter');
    } else {
      this.payment = new SandboxPaymentAdapter();
    }

    this.storage = new LocalStorageAdapter(env.storageLocalDir);
    this.maps = new PlainMapsAdapter();
  }
}

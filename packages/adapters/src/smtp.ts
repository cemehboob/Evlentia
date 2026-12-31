import nodemailer, { type Transporter } from 'nodemailer';
import type { EmailAdapter, EmailMessage, SendResult } from './types';

export interface SmtpConfig {
  host: string;
  port: number;
  secure?: boolean;
  user?: string;
  pass?: string;
  from: string;
}

/**
 * Universal SMTP email adapter powered by Nodemailer.
 * Compatible with Resend, Brevo, SendGrid, Postmark, Amazon SES,
 * cPanel/hosting mail servers, Zoho, Microsoft 365, and Gmail App Passwords.
 */
export class SmtpEmailAdapter implements EmailAdapter {
  readonly name = 'smtp';
  private readonly transporter: Transporter;
  private readonly from: string;

  constructor(config: SmtpConfig) {
    if (!config.host) {
      throw new Error('SMTP_HOST is required when EMAIL_PROVIDER=smtp');
    }
    this.from = config.from || 'Evlentia <no-reply@evlentia.local>';
    const secure = config.secure ?? config.port === 465;

    this.transporter = nodemailer.createTransport({
      host: config.host,
      port: config.port,
      secure,
      ...(config.user
        ? {
            auth: {
              user: config.user,
              pass: config.pass ?? '',
            },
          }
        : {}),
    });
  }

  async send(message: EmailMessage): Promise<SendResult> {
    const info = await this.transporter.sendMail({
      from: this.from,
      to: message.to,
      subject: message.subject,
      text: message.text,
      html: message.html,
      attachments: message.attachments?.map((att) => ({
        filename: att.filename,
        contentType: att.contentType,
        content: Buffer.from(att.content, 'base64'),
      })),
    });

    return {
      provider: this.name,
      providerRef: info.messageId || `smtp-${Date.now()}`,
      sandbox: false,
    };
  }
}

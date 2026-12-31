import type { SendResult, SmsAdapter, SmsMessage } from './types';

export interface TwilioSmsConfig {
  accountSid: string;
  authToken: string;
  from: string;
}

/**
 * Live SMS adapter using Twilio Programmable Messaging REST API.
 * Configure SMS_PROVIDER=twilio, TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, TWILIO_FROM.
 */
export class TwilioSmsAdapter implements SmsAdapter {
  readonly name = 'twilio-sms';

  constructor(private readonly cfg: TwilioSmsConfig) {
    if (!cfg.accountSid || !cfg.authToken || !cfg.from) {
      throw new Error('TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, and TWILIO_FROM are required');
    }
  }

  async send(message: SmsMessage): Promise<SendResult> {
    const auth = Buffer.from(`${this.cfg.accountSid}:${this.cfg.authToken}`).toString('base64');
    const params = new URLSearchParams();
    params.set('To', message.to);
    params.set('From', this.cfg.from);
    params.set('Body', message.body);

    const res = await fetch(
      `https://api.twilio.com/2010-04-01/Accounts/${this.cfg.accountSid}/Messages.json`,
      {
        method: 'POST',
        headers: {
          Authorization: `Basic ${auth}`,
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: params.toString(),
      },
    );
    if (!res.ok) {
      throw new Error(`Twilio SMS error (${res.status}): ${await res.text()}`);
    }
    const data = (await res.json()) as { sid: string };
    return { provider: this.name, providerRef: data.sid, sandbox: false };
  }
}

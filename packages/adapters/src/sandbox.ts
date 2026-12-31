import { promises as fs } from 'node:fs';
import path from 'node:path';
import type {
  EmailAdapter,
  EmailMessage,
  MapsAdapter,
  SandboxSink,
  SendResult,
  SmsAdapter,
  SmsMessage,
  StorageAdapter,
  StoredObject,
} from './types';

/** [SANDBOX] Records e-mails instead of sending them. */
export class SandboxEmailAdapter implements EmailAdapter {
  readonly name = 'sandbox-email';
  constructor(private readonly sink: SandboxSink) {}

  async send(message: EmailMessage): Promise<SendResult> {
    const ref = await this.sink({
      channel: 'email',
      recipient: message.to,
      subject: message.subject,
      body: message.text,
      attachments: message.attachments?.map((a) => ({
        filename: a.filename,
        contentType: a.contentType,
        size: Buffer.from(a.content, 'base64').length,
        content: a.content,
      })),
    });
    console.log(`[SANDBOX EMAIL] to=${message.to} subject="${message.subject}"`);
    return { provider: this.name, providerRef: ref, sandbox: true };
  }
}

/** [SANDBOX] Records SMS messages instead of sending them. */
export class SandboxSmsAdapter implements SmsAdapter {
  readonly name = 'sandbox-sms';
  constructor(private readonly sink: SandboxSink) {}

  async send(message: SmsMessage): Promise<SendResult> {
    const ref = await this.sink({ channel: 'sms', recipient: message.to, body: message.body });
    console.log(`[SANDBOX SMS] to=${message.to}`);
    return { provider: this.name, providerRef: ref, sandbox: true };
  }
}

/** Stores objects on local disk using the same interface as S3. */
export class LocalStorageAdapter implements StorageAdapter {
  readonly name = 'local-storage';
  constructor(private readonly root: string) {}

  private resolve(key: string): string {
    const safe = path.normalize(key).replace(/^(\.\.(\/|\\|$))+/, '');
    const full = path.resolve(this.root, safe);
    if (!full.startsWith(path.resolve(this.root))) throw new Error('Invalid storage key');
    return full;
  }

  async put(key: string, body: Buffer, contentType: string): Promise<StoredObject> {
    const file = this.resolve(key);
    await fs.mkdir(path.dirname(file), { recursive: true });
    await fs.writeFile(file, body);
    await fs.writeFile(`${file}.meta.json`, JSON.stringify({ contentType }));
    return { key, contentType, size: body.length };
  }

  async get(key: string) {
    const file = this.resolve(key);
    try {
      const [body, meta] = await Promise.all([
        fs.readFile(file),
        fs.readFile(`${file}.meta.json`, 'utf8').catch(() => '{}'),
      ]);
      const contentType = (JSON.parse(meta) as { contentType?: string }).contentType ?? 'application/octet-stream';
      return { body, contentType };
    } catch {
      return null;
    }
  }

  async delete(key: string): Promise<void> {
    const file = this.resolve(key);
    await fs.rm(file, { force: true });
    await fs.rm(`${file}.meta.json`, { force: true });
  }
}

/** No map provider configured: plain address and an open map link. */
export class PlainMapsAdapter implements MapsAdapter {
  readonly name = 'plain-maps';

  async geocode(): Promise<null> {
    return null;
  }

  link(input: { latitude?: number | null; longitude?: number | null; address?: string | null }): string | null {
    if (input.latitude != null && input.longitude != null) {
      return `https://www.openstreetmap.org/?mlat=${input.latitude}&mlon=${input.longitude}#map=16/${input.latitude}/${input.longitude}`;
    }
    if (input.address) {
      return `https://www.openstreetmap.org/search?query=${encodeURIComponent(input.address)}`;
    }
    return null;
  }
}

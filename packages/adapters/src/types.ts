/**
 * Provider interfaces. Every external service sits behind one of these so it
 * can be replaced without touching business code. Sandbox implementations are
 * clearly labelled and never deliver anything to the outside world.
 */

export interface EmailAttachment {
  filename: string;
  contentType: string;
  /** base64 content */
  content: string;
}

export interface EmailMessage {
  to: string;
  subject: string;
  text: string;
  html?: string;
  attachments?: EmailAttachment[];
}

export interface SendResult {
  provider: string;
  providerRef: string;
  sandbox: boolean;
}

export interface EmailAdapter {
  readonly name: string;
  send(message: EmailMessage): Promise<SendResult>;
}

export interface SmsMessage {
  /** E.164 */
  to: string;
  body: string;
}

export interface SmsAdapter {
  readonly name: string;
  send(message: SmsMessage): Promise<SendResult>;
}

export interface StoredObject {
  key: string;
  contentType: string;
  size: number;
}

export interface StorageAdapter {
  readonly name: string;
  put(key: string, body: Buffer, contentType: string): Promise<StoredObject>;
  get(key: string): Promise<{ body: Buffer; contentType: string } | null>;
  delete(key: string): Promise<void>;
}

export interface GeocodeResult {
  latitude: number;
  longitude: number;
  formatted: string;
}

export interface MapsAdapter {
  readonly name: string;
  geocode(address: string): Promise<GeocodeResult | null>;
  /** A link that opens the location in a map service without an API key. */
  link(input: { latitude?: number | null; longitude?: number | null; address?: string | null }): string | null;
}

/** Where sandbox adapters record what they would have sent. */
export type SandboxSink = (record: {
  channel: 'email' | 'sms' | 'whatsapp';
  recipient: string;
  subject?: string;
  body: string;
  attachments?: unknown;
}) => Promise<string>;

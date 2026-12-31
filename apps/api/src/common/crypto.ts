import crypto from 'node:crypto';
import { env } from './env';

export function sha256(value: string): string {
  return crypto.createHash('sha256').update(value).digest('hex');
}

export function randomToken(bytes = 32): string {
  return crypto.randomBytes(bytes).toString('base64url');
}

export function randomOtp(): string {
  return String(crypto.randomInt(0, 1_000_000)).padStart(6, '0');
}

export function randomReference(prefix = 'EVR'): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = '';
  for (let i = 0; i < 8; i++) out += chars[crypto.randomInt(0, chars.length)];
  return `${prefix}-${out}`;
}

// ───────────── Signed stateless tokens (HMAC-SHA256) ─────────────

export interface AccessTokenPayload {
  sub: string;
  sid: string;
  aud: 'WEB' | 'ADMIN';
  mfa: boolean;
  exp: number;
}

export function signToken(payload: Record<string, unknown>, ttlSeconds: number): string {
  const exp = Math.floor(Date.now() / 1000) + ttlSeconds;
  const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const body = Buffer.from(JSON.stringify({ ...payload, exp })).toString('base64url');
  const sig = crypto
    .createHmac('sha256', env.authTokenSecret)
    .update(`${header}.${body}`)
    .digest('base64url');
  return `${header}.${body}.${sig}`;
}

export function verifyToken<T extends object>(token: string): (T & { exp?: number }) | null {
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [header, body, sig] = parts;
  const expected = crypto
    .createHmac('sha256', env.authTokenSecret)
    .update(`${header}.${body}`)
    .digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as T & {
      exp?: number;
    };
    if (typeof parsed.exp === 'number' && parsed.exp < Math.floor(Date.now() / 1000)) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

// ───────────── Guest Pass Security & Protected Media Tokens ─────────────

export function signPassAccessToken(reference: string, ttlSeconds = 60 * 60 * 24 * 180): string {
  return signToken({ typ: 'pass_access', ref: reference }, ttlSeconds);
}

export function verifyPassAccessToken(token: string, expectedRef?: string): boolean {
  const payload = verifyToken<{ typ?: string; ref?: string }>(token);
  if (!payload || payload.typ !== 'pass_access' || !payload.ref) return false;
  return expectedRef ? payload.ref === expectedRef : true;
}

export function signPassSessionToken(reference: string, ttlSeconds = 60 * 60 * 24): string {
  return signToken({ typ: 'pass_session', ref: reference }, ttlSeconds);
}

export function verifyPassSessionToken(token: string, expectedRef: string): boolean {
  const payload = verifyToken<{ typ?: string; ref?: string }>(token);
  return Boolean(payload && payload.typ === 'pass_session' && payload.ref === expectedRef);
}

export function signPassOtpChallenge(
  payload: { scope: 'pass' | 'lookup'; target: string; ref?: string; otpHash: string },
  ttlSeconds = 15 * 60,
): string {
  return signToken({ typ: 'pass_otp', ...payload }, ttlSeconds);
}

export function verifyPassOtpChallenge(token: string) {
  const payload = verifyToken<{
    typ?: string;
    scope?: 'pass' | 'lookup';
    target?: string;
    ref?: string;
    otpHash?: string;
  }>(token);
  if (!payload || payload.typ !== 'pass_otp' || !payload.scope || !payload.target || !payload.otpHash) {
    return null;
  }
  return payload as {
    scope: 'pass' | 'lookup';
    target: string;
    ref?: string;
    otpHash: string;
  };
}

export function signMediaToken(key: string, ttlSeconds = 60 * 60 * 24): string {
  return signToken({ typ: 'media_pass', key }, ttlSeconds);
}

export function verifyMediaToken(token: string, expectedKey: string): boolean {
  const payload = verifyToken<{ typ?: string; key?: string }>(token);
  return Boolean(payload && payload.typ === 'media_pass' && payload.key === expectedKey);
}

// ───────────── AES-256-GCM encryption for MFA secrets ─────────────

function deriveKey(): Buffer {
  return crypto.createHash('sha256').update(env.mfaEncryptionKey).digest();
}

export function encryptSecret(plain: string): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', deriveKey(), iv);
  const enc = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('base64url')}.${tag.toString('base64url')}.${enc.toString('base64url')}`;
}

export function decryptSecret(stored: string): string {
  const [ivB64, tagB64, encB64] = stored.split('.');
  const decipher = crypto.createDecipheriv(
    'aes-256-gcm',
    deriveKey(),
    Buffer.from(ivB64, 'base64url'),
  );
  decipher.setAuthTag(Buffer.from(tagB64, 'base64url'));
  return Buffer.concat([
    decipher.update(Buffer.from(encB64, 'base64url')),
    decipher.final(),
  ]).toString('utf8');
}

// ───────────── RFC 6238 TOTP (30-second step, 6 digits, SHA-1) ─────────────

const BASE32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export function generateTotpSecret(): string {
  const bytes = crypto.randomBytes(20);
  let bits = '';
  for (const b of bytes) bits += b.toString(2).padStart(8, '0');
  let out = '';
  for (let i = 0; i < bits.length; i += 5) {
    out += BASE32[parseInt(bits.slice(i, i + 5).padEnd(5, '0'), 2)];
  }
  return out;
}

function decodeBase32(secret: string): Buffer {
  const clean = secret.toUpperCase().replace(/[^A-Z2-7]/g, '');
  let bits = '';
  for (const ch of clean) {
    const idx = BASE32.indexOf(ch);
    if (idx >= 0) bits += idx.toString(2).padStart(5, '0');
  }
  const bytes: number[] = [];
  for (let i = 0; i + 8 <= bits.length; i += 8) {
    bytes.push(parseInt(bits.slice(i, i + 8), 2));
  }
  return Buffer.from(bytes);
}

export function totpCode(secret: string, timeMs = Date.now(), stepOffset = 0): string {
  const counter = Math.floor(timeMs / 1000 / 30) + stepOffset;
  const buf = Buffer.alloc(8);
  buf.writeBigUInt64BE(BigInt(counter));
  const hmac = crypto.createHmac('sha1', decodeBase32(secret)).update(buf).digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  const binary =
    ((hmac[offset] & 0x7f) << 24) |
    ((hmac[offset + 1] & 0xff) << 16) |
    ((hmac[offset + 2] & 0xff) << 8) |
    (hmac[offset + 3] & 0xff);
  return String(binary % 1_000_000).padStart(6, '0');
}

export function verifyTotp(secret: string, code: string, window = 1): boolean {
  const clean = code.trim();
  if (!/^\d{6}$/.test(clean)) return false;
  const now = Date.now();
  for (let i = -window; i <= window; i++) {
    const expected = totpCode(secret, now, i);
    if (crypto.timingSafeEqual(Buffer.from(clean), Buffer.from(expected))) {
      return true;
    }
  }
  return false;
}

export function totpUri(email: string, secret: string, issuer = 'Evlentia'): string {
  return `otpauth://totp/${encodeURIComponent(issuer)}:${encodeURIComponent(email)}?secret=${secret}&issuer=${encodeURIComponent(issuer)}&digits=6&period=30`;
}

// ───────────── Ed25519 Signed QR Ticket Tokens ─────────────

let cachedEd25519: { privateKey: crypto.KeyObject; publicKey: crypto.KeyObject } | null = null;

function getQrKeyPair() {
  if (cachedEd25519) return cachedEd25519;
  // Derive a deterministic 32-byte Ed25519 seed from AUTH_TOKEN_SECRET so keys stay
  // consistent across dev restarts; in production inject an explicit Ed25519 PEM key.
  const seed = crypto.createHash('sha256').update(`evlentia-qr-ed25519:${env.authTokenSecret}`).digest();
  // PKCS#8 DER prefix for a 32-byte Ed25519 private key
  const pkcs8Prefix = Buffer.from('302e020100300506032b657004220420', 'hex');
  const privateKey = crypto.createPrivateKey({
    key: Buffer.concat([pkcs8Prefix, seed]),
    format: 'der',
    type: 'pkcs8',
  });
  const publicKey = crypto.createPublicKey(privateKey);
  cachedEd25519 = { privateKey, publicKey };
  return cachedEd25519;
}

/**
 * Produces an opaque Ed25519-signed QR token: ev1.<payload_b64url>.<sig_b64url>
 * Contains only credential ID and version — no PII inside the QR code.
 */
export function signQrToken(credentialId: string, version = 1): string {
  const payload = Buffer.from(JSON.stringify({ c: credentialId, v: version })).toString('base64url');
  const body = `ev1.${payload}`;
  const sig = crypto.sign(null, Buffer.from(body, 'utf8'), getQrKeyPair().privateKey).toString('base64url');
  return `${body}.${sig}`;
}

export function verifyQrToken(token: string): { c: string; v: number } | null {
  const parts = token.split('.');
  if (parts.length !== 3 || parts[0] !== 'ev1') return null;
  const body = `${parts[0]}.${parts[1]}`;
  const sig = Buffer.from(parts[2], 'base64url');
  const ok = crypto.verify(null, Buffer.from(body, 'utf8'), getQrKeyPair().publicKey, sig);
  if (!ok) return null;
  try {
    return JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8')) as {
      c: string;
      v: number;
    };
  } catch {
    return null;
  }
}

export function getQrPublicKeyPem(): string {
  return getQrKeyPair().publicKey.export({ format: 'pem', type: 'spki' }).toString();
}

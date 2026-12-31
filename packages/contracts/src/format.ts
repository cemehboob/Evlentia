/**
 * International display helpers. Dates are shown unambiguously
 * (12 Mar 2027, 18:30 GMT+3) and money uses the currency's own decimals.
 */

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function parts(date: Date | string, timeZone: string) {
  const d = typeof date === 'string' ? new Date(date) : date;
  const fmt = new Intl.DateTimeFormat('en-GB', {
    timeZone,
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
    weekday: 'short',
    timeZoneName: 'short',
  });
  const out: Record<string, string> = {};
  for (const p of fmt.formatToParts(d)) out[p.type] = p.value;
  return out;
}

/** 12 Mar 2027 */
export function formatDate(date: Date | string, timeZone = 'UTC'): string {
  const p = parts(date, timeZone);
  return `${Number(p.day)} ${MONTHS[Number(p.month) - 1]} ${p.year}`;
}

/** 18:30 */
export function formatTime(date: Date | string, timeZone = 'UTC'): string {
  const p = parts(date, timeZone);
  return `${p.hour}:${p.minute}`;
}

/** Short timezone label such as GMT+3 or CET */
export function timeZoneLabel(date: Date | string, timeZone = 'UTC'): string {
  return parts(date, timeZone).timeZoneName ?? timeZone;
}

/** Fri, 12 Mar 2027, 18:30 GMT+3 */
export function formatDateTime(date: Date | string, timeZone = 'UTC', withWeekday = false): string {
  const p = parts(date, timeZone);
  const day = `${Number(p.day)} ${MONTHS[Number(p.month) - 1]} ${p.year}`;
  return `${withWeekday ? `${p.weekday}, ` : ''}${day}, ${p.hour}:${p.minute} ${p.timeZoneName}`;
}

/** 12 Mar 2027, 18:30 – 21:00 GMT+3 (or across days when needed) */
export function formatRange(start: Date | string, end: Date | string, timeZone = 'UTC'): string {
  const s = parts(start, timeZone);
  const e = parts(end, timeZone);
  const sDay = `${Number(s.day)} ${MONTHS[Number(s.month) - 1]} ${s.year}`;
  const eDay = `${Number(e.day)} ${MONTHS[Number(e.month) - 1]} ${e.year}`;
  if (sDay === eDay) {
    return `${sDay}, ${s.hour}:${s.minute} – ${e.hour}:${e.minute} ${e.timeZoneName}`;
  }
  return `${sDay}, ${s.hour}:${s.minute} – ${eDay}, ${e.hour}:${e.minute} ${e.timeZoneName}`;
}

/** Number of decimals for an ISO 4217 currency (JPY → 0, USD → 2, BHD → 3). */
export function currencyDecimals(currency: string): number {
  try {
    return (
      new Intl.NumberFormat('en', { style: 'currency', currency }).resolvedOptions()
        .maximumFractionDigits ?? 2
    );
  } catch {
    return 2;
  }
}

/** USD 8.00, BHD 1.500, JPY 1,200 — always with the currency code. */
export function formatMoney(amountMinor: number, currency: string): string {
  const decimals = currencyDecimals(currency);
  const major = amountMinor / 10 ** decimals;
  const n = new Intl.NumberFormat('en', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(major);
  return `${currency.toUpperCase()} ${n}`;
}

/**
 * Converts a USD minor-unit amount (cents) into a target ISO 4217 currency's
 * integer minor units using `rateFromUsd` (1 USD = rateFromUsd target units).
 */
export function convertUsdMinorToLocal(
  usdMinor: number,
  targetCurrency: string,
  rateFromUsd: number,
): number {
  const targetDec = currencyDecimals(targetCurrency);
  const usdMajor = usdMinor / 100;
  const localMajor = usdMajor * rateFromUsd;
  return Math.round(localMajor * 10 ** targetDec);
}

/**
 * Converts a local currency minor-unit amount back to USD minor units (cents).
 */
export function convertLocalMinorToUsd(
  localMinor: number,
  sourceCurrency: string,
  rateFromUsd: number,
): number {
  if (!rateFromUsd || rateFromUsd <= 0) return 0;
  const sourceDec = currencyDecimals(sourceCurrency);
  const localMajor = localMinor / 10 ** sourceDec;
  const usdMajor = localMajor / rateFromUsd;
  return Math.round(usdMajor * 100);
}

/** Converts a wall-clock time in a timezone (2027-03-12T18:30) to a UTC Date. */
export function zonedTimeToUtc(local: string, timeZone: string): Date {
  // local: YYYY-MM-DDTHH:mm[:ss]
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/.exec(local);
  if (!m) throw new Error(`Invalid local date-time: ${local}`);
  const [, y, mo, d, h, mi, s] = m;
  const asUtc = Date.UTC(+y, +mo - 1, +d, +h, +mi, s ? +s : 0);
  // Iterate twice to settle DST edges.
  let guess = asUtc;
  for (let i = 0; i < 2; i++) {
    const offset = tzOffsetMs(new Date(guess), timeZone);
    guess = asUtc - offset;
  }
  return new Date(guess);
}

/** Inverse of zonedTimeToUtc — returns YYYY-MM-DDTHH:mm in the timezone. */
export function utcToZonedInput(date: Date | string, timeZone: string): string {
  const p = parts(date, timeZone);
  const pad = (v: string | number) => String(v).padStart(2, '0');
  return `${p.year}-${pad(p.month)}-${pad(p.day)}T${p.hour}:${p.minute}`;
}

function tzOffsetMs(date: Date, timeZone: string): number {
  const fmt = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
  const p: Record<string, string> = {};
  for (const x of fmt.formatToParts(date)) p[x.type] = x.value;
  const asUtc = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second);
  return asUtc - Math.floor(date.getTime() / 1000) * 1000;
}

export function isValidTimeZone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat('en', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

export function isValidCurrency(code: string): boolean {
  if (!/^[A-Z]{3}$/.test(code)) return false;
  try {
    return (Intl as unknown as { supportedValuesOf(k: string): string[] })
      .supportedValuesOf('currency')
      .includes(code);
  } catch {
    return true;
  }
}

export function countryName(code: string): string {
  try {
    return new Intl.DisplayNames(['en'], { type: 'region' }).of(code) ?? code;
  } catch {
    return code;
  }
}

export function currencyName(code: string): string {
  try {
    return new Intl.DisplayNames(['en'], { type: 'currency' }).of(code) ?? code;
  } catch {
    return code;
  }
}

export function slugify(input: string): string {
  return input
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
}

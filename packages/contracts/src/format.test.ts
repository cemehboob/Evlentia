import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  canTransition,
  formatDate,
  formatMoney,
  formatRange,
  normalizePhone,
  zonedTimeToUtc,
  utcToZonedInput,
  slugify,
  registrationSchema,
  calcNetRevenueMinor,
  calcNoShowRate,
  sanitizeSpreadsheetCell,
  maskEmail,
} from './index';

test('formats dates unambiguously in the event timezone', () => {
  assert.equal(formatDate('2027-03-12T15:30:00Z', 'Asia/Bahrain'), '12 Mar 2027');
  assert.equal(formatDate('2027-03-12T23:30:00Z', 'Asia/Tokyo'), '13 Mar 2027');
  assert.match(formatRange('2027-03-12T15:30:00Z', '2027-03-12T18:00:00Z', 'Asia/Bahrain'), /^12 Mar 2027, 18:30 – 21:00 GMT\+3$/);
});

test('formats money by currency decimals with the code', () => {
  assert.equal(formatMoney(800, 'USD'), 'USD 8.00');
  assert.equal(formatMoney(1500, 'BHD'), 'BHD 1.500');
  assert.equal(formatMoney(1200, 'JPY'), 'JPY 1,200');
});

test('converts wall-clock time in a zone to UTC and back, including DST', () => {
  const d = zonedTimeToUtc('2027-03-12T18:30', 'Asia/Bahrain');
  assert.equal(d.toISOString(), '2027-03-12T15:30:00.000Z');
  const ny = zonedTimeToUtc('2027-07-04T20:00', 'America/New_York');
  assert.equal(ny.toISOString(), '2027-07-05T00:00:00.000Z');
  assert.equal(utcToZonedInput(ny, 'America/New_York'), '2027-07-04T20:00');
});

test('normalises international phone numbers to E.164', () => {
  assert.equal(normalizePhone('+973 3600 1234'), '+97336001234');
  assert.equal(normalizePhone('0044 20 7946 0958'), '+442079460958');
  assert.equal(normalizePhone('12345'), null);
});

test('enforces the event status lifecycle', () => {
  assert.equal(canTransition('DRAFT', 'PUBLISHED'), true);
  assert.equal(canTransition('CANCELLED', 'PUBLISHED'), false);
  assert.equal(canTransition('COMPLETED', 'SALES_OPEN'), false);
  assert.equal(canTransition('POSTPONED', 'SALES_OPEN'), true);
});

test('slugify handles Unicode titles', () => {
  assert.equal(slugify('Café Révolution 2027!'), 'cafe-revolution-2027');
});

test('registration requires consent and a session', () => {
  const r = registrationSchema.safeParse({ name: 'A', sessionIds: [], consent: false });
  assert.equal(r.success, false);
});

test('KPI definitions and formula-injection protection', () => {
  assert.equal(
    calcNetRevenueMinor({ grossMinor: 10000, discountMinor: 1000, refundMinor: 500, feeMinor: 250 }),
    8250,
  );
  assert.equal(calcNoShowRate(100, 75, false), null);
  assert.equal(calcNoShowRate(100, 75, true), 25);
  assert.equal(sanitizeSpreadsheetCell('=SUM(A1:A5)'), "'=SUM(A1:A5)");
  assert.equal(sanitizeSpreadsheetCell('+1234'), "'+1234");
  assert.equal(sanitizeSpreadsheetCell('Normal text'), 'Normal text');
  assert.equal(maskEmail('alice@evlentia.app'), 'al***@evlentia.app');
});

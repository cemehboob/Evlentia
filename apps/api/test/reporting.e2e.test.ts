import 'reflect-metadata';
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { config } from 'dotenv';
import { NestFactory } from '@nestjs/core';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import argon2 from 'argon2';
import sharp from 'sharp';

config({ path: path.resolve(__dirname, '../../../.env') });
process.env.NODE_ENV = 'test';
process.env.DISABLE_QUEUE = 'true';
process.env.DATABASE_URL =
  process.env.TEST_DATABASE_URL ?? 'postgresql://eventora@localhost:5433/eventora_test';

import { AppModule } from '../src/app.module';
import { configureApp } from '../src/main';
import { PrismaService } from '../src/common/prisma.service';
import { totpCode } from '../src/common/crypto';

let app: INestApplication;
let prisma: PrismaService;

before(async () => {
  app = await NestFactory.create(AppModule, { logger: false });
  configureApp(app);
  await app.init();
  prisma = app.get(PrismaService);

  await prisma.client.$executeRawUnsafe(`
    TRUNCATE TABLE
      "ReportExport", "ReportSchedule", "SavedView", "ReportSetting", "BrandAsset", "AnalyticsEvent",
      "TicketCredential", "Ticket", "OrderItem", "Payment", "Order", "TicketCategory",
      "Registration", "Attendee", "CustomField", "EventSession", "ModerationReport",
      "Event", "Membership", "Organization", "Session", "VerificationCode",
      "SandboxMessage", "Announcement", "FeatureFlag", "PlatformSetting", "User", "AuditLog"
    RESTART IDENTITY CASCADE;
  `);

  await prisma.client.platformSetting.create({
    data: {
      key: 'platform',
      value: {
        enabledCountries: [],
        blockedCountries: [],
        enabledCurrencies: ['USD', 'EUR', 'GBP', 'BHD'],
        channels: { email: true, sms: true, whatsapp: false },
        supportEmail: 'support@evlentia.local',
        requireOrganizerVerificationToPublish: false,
      },
    },
  });
});

after(async () => {
  await app?.close();
});

describe('Evlentia Reporting, Analytics, Exports & Branding — E2E', () => {
  let orgAToken = '';
  let orgBToken = '';
  let adminToken = '';
  let orgAId = '';
  let eventAId = '';
  let eventASlug = '';
  let sessionAId = '';
  let catAId = '';
  let assetV1Id = '';
  let assetV2Id = '';
  let exportV1Id = '';

  it('sets up Org A, Org B, Admin (with MFA), an event with paid sales, and analytics events', async () => {
    const regA = await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({
        name: 'Alice Analytics',
        email: 'alice@analytics.test',
        password: 'Password2027!',
        acceptTerms: true,
      })
      .expect(201);
    orgAToken = regA.body.accessToken;

    const orgA = await request(app.getHttpServer())
      .post('/api/v1/orgs')
      .set('Authorization', `Bearer ${orgAToken}`)
      .send({ name: 'Analytics Org A', country: 'BH', currency: 'BHD' })
      .expect(201);
    orgAId = orgA.body.id;

    const regB = await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({
        name: 'Bob Other',
        email: 'bob@other.test',
        password: 'Password2027!',
        acceptTerms: true,
      })
      .expect(201);
    orgBToken = regB.body.accessToken;

    await request(app.getHttpServer())
      .post('/api/v1/orgs')
      .set('Authorization', `Bearer ${orgBToken}`)
      .send({ name: 'Other Org B', country: 'US', currency: 'USD' })
      .expect(201);

    // Create & publish Event A with a paid category
    const ev = await request(app.getHttpServer())
      .post(`/api/v1/orgs/${orgAId}/events`)
      .set('Authorization', `Bearer ${orgAToken}`)
      .send({
        title: 'Bahrain FinTech Summit',
        category: 'CORPORATE',
        timezone: 'Asia/Bahrain',
        currency: 'BHD',
        startsAt: '2027-06-01T06:00:00.000Z',
        endsAt: '2027-06-01T14:00:00.000Z',
      })
      .expect(201);
    eventAId = ev.body.id;
    eventASlug = ev.body.slug;
    sessionAId = ev.body.sessions[0].id;

    await request(app.getHttpServer())
      .patch(`/api/v1/orgs/${orgAId}/events/${eventAId}`)
      .set('Authorization', `Bearer ${orgAToken}`)
      .send({ visibility: 'PUBLIC', capacity: 100 })
      .expect(200);

    const cat = await request(app.getHttpServer())
      .post(`/api/v1/orgs/${orgAId}/events/${eventAId}/categories`)
      .set('Authorization', `Bearer ${orgAToken}`)
      .send({ name: 'Standard', priceMinor: 10000, capacity: 100, admitCount: 1, maxPerOrder: 5 })
      .expect(201);
    catAId = cat.body.id;

    await request(app.getHttpServer())
      .post(`/api/v1/orgs/${orgAId}/events/${eventAId}/status`)
      .set('Authorization', `Bearer ${orgAToken}`)
      .send({ status: 'SALES_OPEN', notify: false })
      .expect(201);

    // Track funnel events
    await request(app.getHttpServer())
      .post(`/api/v1/public/events/${eventASlug}/track`)
      .send({ eventType: 'PAGE_VIEW', buyerCountry: 'BH' })
      .expect(201);

    // Book 2 tickets online (paid = 20000 minor = BHD 20.000) and 1 cash (pending = 10000 minor)
    await request(app.getHttpServer())
      .post(`/api/v1/public/events/${eventASlug}/register`)
      .send({
        name: 'Paid Guest',
        email: 'paid@guest.test',
        sessionIds: [sessionAId],
        categoryId: catAId,
        quantity: 2,
        paymentMethod: 'ONLINE_SANDBOX',
        answers: {},
        consent: true,
      })
      .expect(201);

    await request(app.getHttpServer())
      .post(`/api/v1/public/events/${eventASlug}/register`)
      .send({
        name: 'Cash Guest',
        email: 'cash@guest.test',
        sessionIds: [sessionAId],
        categoryId: catAId,
        quantity: 1,
        paymentMethod: 'CASH',
        answers: {},
        consent: true,
      })
      .expect(201);

    // Setup Super Admin with MFA
    await prisma.client.user.create({
      data: {
        name: 'Admin Analytics',
        email: 'admin@analytics.test',
        passwordHash: await argon2.hash('AdminPass2027!', { type: argon2.argon2id }),
        platformRole: 'SUPER_ADMIN',
        emailVerifiedAt: new Date(),
      },
    });
    const login = await request(app.getHttpServer())
      .post('/api/v1/auth/login?audience=admin')
      .send({ email: 'admin@analytics.test', password: 'AdminPass2027!' })
      .expect(201);
    const setup = await request(app.getHttpServer())
      .post('/api/v1/auth/mfa/setup-challenge')
      .send({ challengeToken: login.body.challengeToken })
      .expect(201);
    const verified = await request(app.getHttpServer())
      .post('/api/v1/auth/mfa/verify')
      .send({ challengeToken: login.body.challengeToken, code: totpCode(setup.body.secret) })
      .expect(201);
    adminToken = verified.body.accessToken;
  });

  it('reconciles organizer overview, sales, payments, attendance, delivery & promoter reports with DB', async () => {
    const ov = await request(app.getHttpServer())
      .get(`/api/v1/orgs/${orgAId}/analytics/overview`)
      .set('Authorization', `Bearer ${orgAToken}`)
      .expect(200);

    assert.equal(ov.body.kpis.ticketsSold.value, 2); // 2 paid tickets (pending cash not yet paid)
    assert.equal(ov.body.kpis.grossRevenueMinor.value, 20000); // paid online order = BHD 20.000

    const sales = await request(app.getHttpServer())
      .get(`/api/v1/orgs/${orgAId}/analytics/sales`)
      .set('Authorization', `Bearer ${orgAToken}`)
      .expect(200);
    assert.equal(sales.body.summary.grossMinor, 20000);
    assert.equal(sales.body.summary.paidOrders, 1);
    assert.ok(Array.isArray(sales.body.waterfall));

    const pay = await request(app.getHttpServer())
      .get(`/api/v1/orgs/${orgAId}/analytics/payments`)
      .set('Authorization', `Bearer ${orgAToken}`)
      .expect(200);
    assert.equal(pay.body.reconciliation.reconciled, true);
    assert.equal(pay.body.reconciliation.differenceMinor, 0);

    await request(app.getHttpServer())
      .get(`/api/v1/orgs/${orgAId}/analytics/attendance`)
      .set('Authorization', `Bearer ${orgAToken}`)
      .expect(200);

    await request(app.getHttpServer())
      .get(`/api/v1/orgs/${orgAId}/analytics/delivery`)
      .set('Authorization', `Bearer ${orgAToken}`)
      .expect(200);

    await request(app.getHttpServer())
      .get(`/api/v1/orgs/${orgAId}/analytics/promoters`)
      .set('Authorization', `Bearer ${orgAToken}`)
      .expect(200);
  });

  it('enforces strict tenant isolation on analytics, exports, views, and schedules', async () => {
    const authB = { Authorization: `Bearer ${orgBToken}` };
    await request(app.getHttpServer())
      .get(`/api/v1/orgs/${orgAId}/analytics/overview`)
      .set(authB)
      .expect(403);
    await request(app.getHttpServer())
      .get(`/api/v1/orgs/${orgAId}/analytics/sales`)
      .set(authB)
      .expect(403);
    await request(app.getHttpServer())
      .post(`/api/v1/orgs/${orgAId}/analytics/exports`)
      .set(authB)
      .send({ reportKey: 'sales', format: 'CSV' })
      .expect(403);
    await request(app.getHttpServer())
      .get(`/api/v1/orgs/${orgAId}/analytics/schedules`)
      .set(authB)
      .expect(403);
  });

  it('uploads branding logos, generates branded PDF/Excel/CSV exports, preserves old logo versions on replacement, and prevents deleting in-use assets', async () => {
    const png1 = await sharp({
      create: { width: 120, height: 40, channels: 4, background: { r: 11, g: 36, b: 114, alpha: 1 } },
    })
      .png()
      .toBuffer();

    const png2 = await sharp({
      create: { width: 120, height: 40, channels: 4, background: { r: 255, g: 154, b: 0, alpha: 1 } },
    })
      .png()
      .toBuffer();

    // Upload & activate Logo V1
    const up1 = await request(app.getHttpServer())
      .post('/api/v1/admin/branding/assets?variant=LIGHT')
      .set('Authorization', `Bearer ${adminToken}`)
      .attach('file', png1, 'logo-v1.png')
      .expect(201);
    assetV1Id = up1.body.id;

    await request(app.getHttpServer())
      .post(`/api/v1/admin/branding/assets/${assetV1Id}/activate`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(201);

    // Export PDF, Excel, and CSV with Logo V1 active
    const pdfExp = await request(app.getHttpServer())
      .post(`/api/v1/orgs/${orgAId}/analytics/exports`)
      .set('Authorization', `Bearer ${orgAToken}`)
      .send({ reportKey: 'sales', format: 'PDF', pageSize: 'A4', orientation: 'PORTRAIT' })
      .expect(201);
    exportV1Id = pdfExp.body.id;
    assert.equal(pdfExp.body.brandAssetId, assetV1Id);

    const pdfDownload = await request(app.getHttpServer())
      .get(`/api/v1/orgs/${orgAId}/analytics/exports/${exportV1Id}/download`)
      .set('Authorization', `Bearer ${orgAToken}`)
      .expect(200);
    assert.match(pdfDownload.headers['content-type'], /application\/pdf/);
    assert.ok(pdfDownload.body.length > 500);

    const xlsxExp = await request(app.getHttpServer())
      .post(`/api/v1/orgs/${orgAId}/analytics/exports`)
      .set('Authorization', `Bearer ${orgAToken}`)
      .send({ reportKey: 'sales', format: 'XLSX' })
      .expect(201);
    const xlsxDownload = await request(app.getHttpServer())
      .get(`/api/v1/orgs/${orgAId}/analytics/exports/${xlsxExp.body.id}/download`)
      .set('Authorization', `Bearer ${orgAToken}`)
      .expect(200);
    assert.match(xlsxDownload.headers['content-type'], /spreadsheetml/);

    const csvExp = await request(app.getHttpServer())
      .post(`/api/v1/orgs/${orgAId}/analytics/exports`)
      .set('Authorization', `Bearer ${orgAToken}`)
      .send({ reportKey: 'sales', format: 'CSV' })
      .expect(201);
    const csvDownload = await request(app.getHttpServer())
      .get(`/api/v1/orgs/${orgAId}/analytics/exports/${csvExp.body.id}/download`)
      .set('Authorization', `Bearer ${orgAToken}`)
      .expect(200);
    assert.match(csvDownload.headers['content-type'], /text\/csv/);

    // Upload & activate Logo V2 -> old report MUST still point to V1, and V1 cannot be deleted
    const up2 = await request(app.getHttpServer())
      .post('/api/v1/admin/branding/assets?variant=LIGHT')
      .set('Authorization', `Bearer ${adminToken}`)
      .attach('file', png2, 'logo-v2.png')
      .expect(201);
    assetV2Id = up2.body.id;

    await request(app.getHttpServer())
      .post(`/api/v1/admin/branding/assets/${assetV2Id}/activate`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(201);

    const savedExport = await prisma.client.reportExport.findUnique({ where: { id: exportV1Id } });
    assert.equal(savedExport?.brandAssetId, assetV1Id, 'Old report must keep original logo version');

    // Trying to permanently delete V1 (referenced by an export) must fail with 409 Conflict
    await request(app.getHttpServer())
      .delete(`/api/v1/admin/branding/assets/${assetV1Id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(409);

    // Live PDF branding preview works
    const preview = await request(app.getHttpServer())
      .get('/api/v1/admin/branding/preview-pdf')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    assert.match(preview.headers['content-type'], /application\/pdf/);

    // Admin platform analytics returns per-currency breakdown
    const platform = await request(app.getHttpServer())
      .get('/api/v1/admin/analytics/platform')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    assert.ok(Array.isArray(platform.body.volumeByCurrency));
  });
});

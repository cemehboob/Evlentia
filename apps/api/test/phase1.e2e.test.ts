import 'reflect-metadata';
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { config } from 'dotenv';
import { NestFactory } from '@nestjs/core';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import argon2 from 'argon2';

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

  // Clean test tables (AuditLog is append-only so truncate with CASCADE)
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
        blockedCountries: ['KP'],
        enabledCurrencies: ['USD', 'EUR', 'GBP', 'BHD', 'AED'],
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

describe('Evlentia Phase 1 — End-to-End', () => {
  let orgAToken = '';
  let orgBToken = '';
  let orgAId = '';
  let eventAId = '';
  let eventASlug = '';
  let sessionAId = '';
  let fieldAId = '';
  let attendeeAId = '';

  it('registers Organizer A, verifies email OTP from sandbox mailbox, and creates Organization A', async () => {
    const reg = await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({
        name: 'Alice Organizer',
        email: 'alice@orga.test',
        password: 'Password2027!',
        mobile: '+44 20 7946 0958',
        acceptTerms: true,
      })
      .expect(201);

    orgAToken = reg.body.accessToken;
    assert.ok(orgAToken);
    assert.equal(reg.body.user.mobile, '+442079460958');

    // Read OTP from sandbox messages
    const msg = await prisma.client.sandboxMessage.findFirst({
      where: { recipient: 'alice@orga.test', channel: 'email' },
      orderBy: { createdAt: 'desc' },
    });
    assert.ok(msg);
    const codeMatch = msg.body.match(/\b(\d{6})\b/);
    assert.ok(codeMatch, 'Verification code should be in sandbox email');

    const verified = await request(app.getHttpServer())
      .post('/api/v1/auth/verify-email/confirm')
      .set('Authorization', `Bearer ${orgAToken}`)
      .send({ code: codeMatch[1] })
      .expect(201);
    assert.ok(verified.body.user.emailVerifiedAt);

    // Blocked country is rejected
    await request(app.getHttpServer())
      .post('/api/v1/orgs')
      .set('Authorization', `Bearer ${orgAToken}`)
      .send({ name: 'Blocked Co', country: 'KP', currency: 'USD' })
      .expect(403);

    // Create Org A
    const org = await request(app.getHttpServer())
      .post('/api/v1/orgs')
      .set('Authorization', `Bearer ${orgAToken}`)
      .send({ name: 'Org Alpha', country: 'BH', currency: 'BHD' })
      .expect(201);
    orgAId = org.body.id;
    assert.equal(org.body.currency, 'BHD');
  });

  it('creates an event with sessions and custom fields, publishes it, and shows it publicly', async () => {
    const created = await request(app.getHttpServer())
      .post(`/api/v1/orgs/${orgAId}/events`)
      .set('Authorization', `Bearer ${orgAToken}`)
      .send({
        title: 'Manama Tech Forum 2027',
        category: 'CORPORATE',
        timezone: 'Asia/Bahrain',
        currency: 'BHD',
        startsAt: '2027-05-10T06:00:00.000Z',
        endsAt: '2027-05-10T14:00:00.000Z',
        summary: 'Annual engineering summit',
      })
      .expect(201);

    eventAId = created.body.id;
    eventASlug = created.body.slug;
    sessionAId = created.body.sessions[0].id;
    assert.equal(created.body.visibility, 'PRIVATE');
    assert.equal(created.body.status, 'DRAFT');

    // Update visibility to PUBLIC and add custom field
    await request(app.getHttpServer())
      .patch(`/api/v1/orgs/${orgAId}/events/${eventAId}`)
      .set('Authorization', `Bearer ${orgAToken}`)
      .send({
        visibility: 'PUBLIC',
        venueName: 'Bahrain Exhibition World',
        city: 'Manama',
        country: 'BH',
        capacity: 10,
      })
      .expect(200);

    const field = await request(app.getHttpServer())
      .post(`/api/v1/orgs/${orgAId}/events/${eventAId}/fields`)
      .set('Authorization', `Bearer ${orgAToken}`)
      .send({
        label: 'Dietary preference',
        type: 'SELECT',
        required: true,
        options: ['None', 'Halal', 'Vegetarian'],
      })
      .expect(201);
    fieldAId = field.body.id;

    // Publish and open registration
    const published = await request(app.getHttpServer())
      .post(`/api/v1/orgs/${orgAId}/events/${eventAId}/status`)
      .set('Authorization', `Bearer ${orgAToken}`)
      .send({ status: 'SALES_OPEN', notify: false })
      .expect(201);
    assert.equal(published.body.status, 'SALES_OPEN');

    // Public explore lists it
    const explore = await request(app.getHttpServer()).get('/api/v1/public/events').expect(200);
    assert.equal(explore.body.items.length, 1);
    assert.equal(explore.body.items[0].slug, eventASlug);
  });

  it('registers an attendee, enforces duplicate email rule, and sends .ics confirmation', async () => {
    const res = await request(app.getHttpServer())
      .post(`/api/v1/public/events/${eventASlug}/register`)
      .send({
        name: 'Zara Attendee',
        email: 'zara@attendee.test',
        sessionIds: [sessionAId],
        answers: { [fieldAId]: 'Halal' },
        consent: true,
      })
      .expect(201);

    assert.match(res.body.reference, /^EVR-/);
    attendeeAId = res.body.attendeeId;

    // Duplicate email rejected
    await request(app.getHttpServer())
      .post(`/api/v1/public/events/${eventASlug}/register`)
      .send({
        name: 'Zara Duplicate',
        email: 'zara@attendee.test',
        sessionIds: [sessionAId],
        answers: { [fieldAId]: 'Halal' },
        consent: true,
      })
      .expect(409);

    // Sandbox email contains QR Pass PNG and .ics attachment
    const email = await prisma.client.sandboxMessage.findFirst({
      where: { recipient: 'zara@attendee.test', channel: 'email' },
      orderBy: { createdAt: 'desc' },
    });
    assert.ok(email);
    assert.match(email.subject ?? '', /Your QR Pass/);
    const atts = email.attachments as Array<{ filename: string; contentType: string }> | null;
    assert.ok(atts && atts.some((a) => a.filename.endsWith('.png') && a.contentType === 'image/png'));
    assert.ok(atts && atts.some((a) => a.filename.endsWith('.ics')));
  });

  it('supports paid ticket categories, cash payment mode, QR pass delivery to email & mobile, and mark-cash-paid', async () => {
    const cat = await request(app.getHttpServer())
      .post(`/api/v1/orgs/${orgAId}/events/${eventAId}/categories`)
      .set('Authorization', `Bearer ${orgAToken}`)
      .send({ name: 'VIP Cash Pass', priceMinor: 15000, capacity: 20, admitCount: 1, maxPerOrder: 5 })
      .expect(201);

    // Booking paid ticket with FREE payment method is rejected
    await request(app.getHttpServer())
      .post(`/api/v1/public/events/${eventASlug}/register`)
      .send({
        name: 'Cash Buyer',
        email: 'cash@buyer.test',
        mobile: '+973 3600 9999',
        sessionIds: [sessionAId],
        categoryId: cat.body.id,
        quantity: 1,
        paymentMethod: 'FREE',
        answers: { [fieldAId]: 'None' },
        consent: true,
      })
      .expect(400);

    // Booking with CASH succeeds and issues QR pass to both email & mobile
    const booked = await request(app.getHttpServer())
      .post(`/api/v1/public/events/${eventASlug}/register`)
      .send({
        name: 'Cash Buyer',
        email: 'cash@buyer.test',
        mobile: '+973 3600 9999',
        sessionIds: [sessionAId],
        categoryId: cat.body.id,
        quantity: 1,
        paymentMethod: 'CASH',
        answers: { [fieldAId]: 'None' },
        consent: true,
      })
      .expect(201);

    assert.equal(booked.body.pass.paymentMethod, 'CASH');
    assert.equal(booked.body.pass.paymentStatus, 'PENDING_CASH');
    assert.equal(booked.body.pass.ticketStatus, 'PENDING_PAYMENT');
    assert.ok(booked.body.pass.qrDataUrl.startsWith('data:image/png;base64,'));

    // Verify SMS was sent to mobile
    const sms = await prisma.client.sandboxMessage.findFirst({
      where: { recipient: '+97336009999', channel: 'sms' },
      orderBy: { createdAt: 'desc' },
    });
    assert.ok(sms);
    assert.match(sms.body, /\/pass\/EVR-/);

    // Public pass endpoint returns QR pass
    const passRes = await request(app.getHttpServer())
      .get(`/api/v1/public/passes/${booked.body.reference}`)
      .expect(200);
    assert.equal(passRes.body.pass.paymentStatus, 'PENDING_CASH');
    assert.ok(passRes.body.pass.qrImageUrl);

    // Organizer marks cash collected -> ticket becomes ACTIVE & payment PAID
    await request(app.getHttpServer())
      .post(`/api/v1/orgs/${orgAId}/events/${eventAId}/attendees/${booked.body.attendeeId}/mark-paid`)
      .set('Authorization', `Bearer ${orgAToken}`)
      .expect(201);

    const updatedPass = await request(app.getHttpServer())
      .get(`/api/v1/public/passes/${booked.body.reference}`)
      .expect(200);
    assert.equal(updatedPass.body.pass.paymentStatus, 'PAID');
    assert.equal(updatedPass.body.pass.ticketStatus, 'ACTIVE');
  });

  it('enforces strict tenant isolation: Org B cannot read or mutate any Org A resource', async () => {
    const regB = await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({
        name: 'Bob Competitor',
        email: 'bob@orgb.test',
        password: 'Password2027!',
        acceptTerms: true,
      })
      .expect(201);
    orgBToken = regB.body.accessToken;

    await request(app.getHttpServer())
      .post('/api/v1/orgs')
      .set('Authorization', `Bearer ${orgBToken}`)
      .send({ name: 'Org Beta', country: 'US', currency: 'USD' })
      .expect(201);

    const auth = { Authorization: `Bearer ${orgBToken}` };

    await request(app.getHttpServer()).get(`/api/v1/orgs/${orgAId}`).set(auth).expect(403);
    await request(app.getHttpServer())
      .patch(`/api/v1/orgs/${orgAId}`)
      .set(auth)
      .send({ name: 'Hacked' })
      .expect(403);
    await request(app.getHttpServer()).get(`/api/v1/orgs/${orgAId}/members`).set(auth).expect(403);
    await request(app.getHttpServer()).get(`/api/v1/orgs/${orgAId}/events`).set(auth).expect(403);
    await request(app.getHttpServer())
      .get(`/api/v1/orgs/${orgAId}/events/${eventAId}`)
      .set(auth)
      .expect(403);
    await request(app.getHttpServer())
      .patch(`/api/v1/orgs/${orgAId}/events/${eventAId}`)
      .set(auth)
      .send({ title: 'Hijacked' })
      .expect(403);
    await request(app.getHttpServer())
      .post(`/api/v1/orgs/${orgAId}/events/${eventAId}/status`)
      .set(auth)
      .send({ status: 'CANCELLED', notify: false })
      .expect(403);
    await request(app.getHttpServer())
      .get(`/api/v1/orgs/${orgAId}/events/${eventAId}/attendees`)
      .set(auth)
      .expect(403);
    await request(app.getHttpServer())
      .delete(`/api/v1/orgs/${orgAId}/events/${eventAId}/attendees/${attendeeAId}`)
      .set(auth)
      .expect(403);
  });

  it('prevents overselling under concurrent last-seat registrations', async () => {
    const ev = await request(app.getHttpServer())
      .post(`/api/v1/orgs/${orgAId}/events`)
      .set('Authorization', `Bearer ${orgAToken}`)
      .send({
        title: 'One-Seat VIP Dinner',
        category: 'CORPORATE',
        timezone: 'UTC',
        currency: 'USD',
        startsAt: '2027-08-01T18:00:00.000Z',
        endsAt: '2027-08-01T21:00:00.000Z',
      })
      .expect(201);

    const sid = ev.body.sessions[0].id;
    await request(app.getHttpServer())
      .patch(`/api/v1/orgs/${orgAId}/events/${ev.body.id}`)
      .set('Authorization', `Bearer ${orgAToken}`)
      .send({ visibility: 'PUBLIC', capacity: 1 })
      .expect(200);

    await request(app.getHttpServer())
      .post(`/api/v1/orgs/${orgAId}/events/${ev.body.id}/status`)
      .set('Authorization', `Bearer ${orgAToken}`)
      .send({ status: 'SALES_OPEN', notify: false })
      .expect(201);

    // Fire 5 concurrent registrations for the single seat
    const results = await Promise.all(
      [1, 2, 3, 4, 5].map((i) =>
        request(app.getHttpServer())
          .post(`/api/v1/public/events/${ev.body.slug}/register`)
          .send({
            name: `Guest ${i}`,
            email: `guest${i}@race.test`,
            sessionIds: [sid],
            answers: {},
            consent: true,
          }),
      ),
    );

    const successes = results.filter((r) => r.status === 201);
    const rejections = results.filter((r) => r.status === 409 || r.status === 400);
    assert.equal(successes.length, 1, 'Exactly one concurrent registration must succeed');
    assert.equal(rejections.length, 4, 'All other four must be rejected');

    const count = await prisma.client.attendee.count({
      where: { eventId: ev.body.id, status: 'REGISTERED' },
    });
    assert.equal(count, 1);
  });

  it('enforces MFA for admin portal, verifies organizer, and enforces append-only audit log', async () => {
    // Non-admin blocked
    await request(app.getHttpServer())
      .get('/api/v1/admin/overview')
      .set('Authorization', `Bearer ${orgAToken}`)
      .expect(403);

    // Create super admin without MFA yet
    await prisma.client.user.create({
      data: {
        name: 'Super Admin',
        email: 'super@admin.test',
        passwordHash: await argon2.hash('SuperAdmin2027!', { type: argon2.argon2id }),
        platformRole: 'SUPER_ADMIN',
        emailVerifiedAt: new Date(),
      },
    });

    // Admin login demands MFA setup
    const login = await request(app.getHttpServer())
      .post('/api/v1/auth/login?audience=admin')
      .send({ email: 'super@admin.test', password: 'SuperAdmin2027!' })
      .expect(201);
    assert.equal(login.body.mfaSetupRequired, true);
    assert.ok(login.body.challengeToken);

    // Enrol TOTP via challenge
    const setup = await request(app.getHttpServer())
      .post('/api/v1/auth/mfa/setup-challenge')
      .send({ challengeToken: login.body.challengeToken })
      .expect(201);
    assert.ok(setup.body.secret);

    const code = totpCode(setup.body.secret);
    const verified = await request(app.getHttpServer())
      .post('/api/v1/auth/mfa/verify')
      .send({ challengeToken: login.body.challengeToken, code })
      .expect(201);
    const adminToken = verified.body.accessToken;
    assert.ok(adminToken);

    // Admin can now access overview & verify Org A
    const ov = await request(app.getHttpServer())
      .get('/api/v1/admin/overview')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    assert.ok(ov.body.counts.orgsTotal >= 2);

    const decided = await request(app.getHttpServer())
      .post(`/api/v1/admin/organizers/${orgAId}/decision`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ decision: 'VERIFY', note: 'Documents checked' })
      .expect(201);
    assert.equal(decided.body.verificationStatus, 'VERIFIED');

    // AuditLog DB trigger rejects UPDATE / DELETE
    const anyAudit = await prisma.client.auditLog.findFirst();
    assert.ok(anyAudit);
    await assert.rejects(
      () =>
        prisma.client.$executeRawUnsafe(
          `UPDATE "AuditLog" SET "action" = 'tampered' WHERE "id" = '${anyAudit.id}'`,
        ),
      /append-only/,
    );

    // ── Reporting, Analytics, Exports & Branding Acceptance Tests (§9) ──
    const overview = await request(app.getHttpServer())
      .get(`/api/v1/orgs/${orgAId}/analytics/overview?preset=30d`)
      .set('Authorization', `Bearer ${orgAToken}`)
      .expect(200);
    assert.ok(overview.body.kpis.ticketsSold.value >= 2);
    assert.equal(overview.body.kpis.grossRevenueMinor.value, 15000);

    const payReport = await request(app.getHttpServer())
      .get(`/api/v1/orgs/${orgAId}/analytics/payments?preset=30d`)
      .set('Authorization', `Bearer ${orgAToken}`)
      .expect(200);
    assert.equal(payReport.body.reconciliation.reconciled, true);

    // Tenant isolation: Org B cannot read Org A's analytics
    await request(app.getHttpServer())
      .get(`/api/v1/orgs/${orgAId}/analytics/overview`)
      .set('Authorization', `Bearer ${orgBToken}`)
      .expect(403);

    // Admin uploads logo v1 (1x1 valid PNG), generates PDF & Excel exports, then replaces with logo v2
    const tinyPng = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
      'base64',
    );
    const logoV1 = await request(app.getHttpServer())
      .post('/api/v1/admin/branding/assets?variant=LIGHT')
      .set('Authorization', `Bearer ${adminToken}`)
      .attach('file', tinyPng, 'logo-v1.png')
      .expect(201);
    assert.equal(logoV1.body.version, 1);

    const pdfExp = await request(app.getHttpServer())
      .post(`/api/v1/orgs/${orgAId}/analytics/exports`)
      .set('Authorization', `Bearer ${orgAToken}`)
      .send({ reportKey: 'sales', format: 'PDF', pageSize: 'A4', orientation: 'PORTRAIT', filters: {} })
      .expect(201);
    assert.equal(pdfExp.body.brandAssetId, logoV1.body.id);

    const pdfBin = await request(app.getHttpServer())
      .get(`/api/v1/orgs/${orgAId}/analytics/exports/${pdfExp.body.id}/download`)
      .set('Authorization', `Bearer ${orgAToken}`)
      .expect(200);
    assert.equal(pdfBin.body.subarray(0, 5).toString('utf8'), '%PDF-');

    // Cross-tenant export download blocked
    await request(app.getHttpServer())
      .get(`/api/v1/orgs/${orgAId}/analytics/exports/${pdfExp.body.id}/download`)
      .set('Authorization', `Bearer ${orgBToken}`)
      .expect(403);

    const xlsxExp = await request(app.getHttpServer())
      .post(`/api/v1/orgs/${orgAId}/analytics/exports`)
      .set('Authorization', `Bearer ${orgAToken}`)
      .send({ reportKey: 'sales', format: 'XLSX', filters: {} })
      .expect(201);
    const xlsxBin = await request(app.getHttpServer())
      .get(`/api/v1/orgs/${orgAId}/analytics/exports/${xlsxExp.body.id}/download`)
      .set('Authorization', `Bearer ${orgAToken}`)
      .buffer(true)
      .parse((res, cb) => {
        const chunks: Buffer[] = [];
        res.on('data', (c: Buffer) => chunks.push(c));
        res.on('end', () => cb(null, Buffer.concat(chunks)));
      })
      .expect(200);
    assert.equal((xlsxBin.body as Buffer).subarray(0, 2).toString('utf8'), 'PK');

    // Replace active logo with v2 -> v1 is archived, CANNOT be deleted (in use by stored reports!)
    const logoV2 = await request(app.getHttpServer())
      .post('/api/v1/admin/branding/assets?variant=LIGHT')
      .set('Authorization', `Bearer ${adminToken}`)
      .attach('file', tinyPng, 'logo-v2.png')
      .expect(201);
    assert.equal(logoV2.body.version, 2);

    await request(app.getHttpServer())
      .delete(`/api/v1/admin/branding/assets/${logoV1.body.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(409);
  });
});

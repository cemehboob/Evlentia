/**
 * Seed data. Everything created here is labelled as demo/seed data so it is
 * never mistaken for real content. Safe to run repeatedly (idempotent).
 */
import path from 'node:path';
import { config } from 'dotenv';
import argon2 from 'argon2';
import { createPrismaClient } from '../src/index';

config({ path: path.resolve(__dirname, '../../../.env') });

const prisma = createPrismaClient();

const DEFAULT_SETTINGS = {
  enabledCountries: [] as string[], // empty = all countries enabled
  blockedCountries: [] as string[],
  enabledCurrencies: ['USD', 'EUR', 'GBP', 'AED', 'SAR', 'BHD', 'KWD', 'QAR', 'OMR', 'INR', 'SGD', 'AUD', 'CAD', 'JPY', 'ZAR'],
  channels: { email: true, sms: true, whatsapp: false },
  supportEmail: 'support@evlentia.local',
  requireOrganizerVerificationToPublish: false,
  guestPassSecurityMode: 'SIGNED_LINK_OTP',
  maskGuestPiiOnPass: true,
  enforceTicketLicense: true,
  countFreeTicketsInLicense: true,
  restoreLicenseOnRefund: true,
  defaultTrialTickets: 25,
  minCustomTicketPurchase: 25,
};

const FLAGS = [
  { key: 'organizer.signup', description: 'Allow new organizations to be created', enabled: true },
  { key: 'public.explore', description: 'Show the public explore page', enabled: true },
  { key: 'registration.enabled', description: 'Allow attendees to register for free events', enabled: true },
];

async function hash(pw: string) {
  return argon2.hash(pw, { type: argon2.argon2id });
}

async function main() {
  await prisma.platformSetting.upsert({
    where: { key: 'platform' },
    update: {},
    create: { key: 'platform', value: DEFAULT_SETTINGS },
  });

  for (const f of FLAGS) {
    await prisma.featureFlag.upsert({ where: { key: f.key }, update: {}, create: f });
  }

  const adminEmail = (process.env.SEED_ADMIN_EMAIL ?? 'admin@evlentia.local').toLowerCase();
  const adminPassword = process.env.SEED_ADMIN_PASSWORD ?? 'ChangeMe!Admin2027';
  await prisma.user.upsert({
    where: { email: adminEmail },
    update: {},
    create: {
      name: 'Platform Administrator',
      email: adminEmail,
      passwordHash: await hash(adminPassword),
      platformRole: 'SUPER_ADMIN',
      emailVerifiedAt: new Date(),
    },
  });

  // ── Demo organizer (clearly labelled) ──
  const organizer = await prisma.user.upsert({
    where: { email: 'organizer@demo.evlentia.local' },
    update: {},
    create: {
      name: 'Demo Organizer',
      email: 'organizer@demo.evlentia.local',
      passwordHash: await hash('DemoOrganizer2027'),
      emailVerifiedAt: new Date(),
    },
  });

  const org = await prisma.organization.upsert({
    where: { slug: 'demo-events-co' },
    update: {},
    create: {
      name: 'Demo Events Co. (seed data)',
      slug: 'demo-events-co',
      country: 'BH',
      currency: 'BHD',
      contactEmail: 'organizer@demo.evlentia.local',
      memberships: { create: { userId: organizer.id, role: 'OWNER' } },
    },
  });

  const existing = await prisma.event.findUnique({ where: { slug: 'demo-product-summit-2027' } });
  if (!existing) {
    const day1 = new Date('2027-03-12T06:00:00Z'); // 09:00 Bahrain
    await prisma.event.create({
      data: {
        organizationId: org.id,
        title: '[Demo] Global Product Summit 2027',
        slug: 'demo-product-summit-2027',
        summary: 'Seed data — a sample two-day conference used to demonstrate Evlentia.',
        description:
          'This event is demo seed data created by the Evlentia setup script.\n\nIt shows a multi-day event with sessions, a venue, custom registration questions and capacity rules.',
        category: 'CORPORATE',
        visibility: 'PUBLIC',
        status: 'SALES_OPEN',
        timezone: 'Asia/Bahrain',
        currency: 'BHD',
        startsAt: day1,
        endsAt: new Date('2027-03-13T14:00:00Z'),
        capacity: 300,
        venueName: 'Demo Convention Centre',
        addressLine: 'Sample Road 1',
        city: 'Manama',
        country: 'BH',
        latitude: 26.2235,
        longitude: 50.5876,
        policies: 'Demo policy: registrations can be cancelled by contacting the organizer.',
        publishedAt: new Date(),
        settings: {
          registration: { duplicateRule: 'EMAIL', requireEmail: true, requireMobile: false },
          payment: {
            allowCash: true,
            allowOnline: true,
            cashInstructions: 'Pay in cash at the registration desk or to an authorized organizer representative.',
          },
        },
        ticketCategories: {
          create: [
            { name: 'Standard Pass', priceMinor: 10000, capacity: 200, sold: 0, held: 0, admitCount: 1, maxPerOrder: 5, audience: 'GENERAL' },
            { name: 'Student Pass (50% Off)', priceMinor: 5000, capacity: 60, sold: 0, held: 0, admitCount: 1, maxPerOrder: 2, audience: 'STUDENT' },
            { name: 'VIP Pass', priceMinor: 25000, capacity: 50, sold: 0, held: 0, admitCount: 1, maxPerOrder: 5, audience: 'VIP' },
            { name: 'Community Free Pass', priceMinor: 0, capacity: 50, sold: 0, held: 0, admitCount: 1, maxPerOrder: 2, audience: 'GENERAL' },
          ],
        },
        sessions: {
          create: [
            { name: 'Day 1 — Keynotes', startsAt: day1, endsAt: new Date('2027-03-12T14:00:00Z'), capacity: 300, position: 0 },
            { name: 'Day 2 — Workshops', startsAt: new Date('2027-03-13T06:00:00Z'), endsAt: new Date('2027-03-13T14:00:00Z'), capacity: 120, position: 1 },
          ],
        },
        customFields: {
          create: [
            { label: 'Company', type: 'TEXT', required: false, position: 0 },
            { label: 'Dietary requirements', type: 'SELECT', required: true, options: ['None', 'Vegetarian', 'Vegan', 'Halal', 'Gluten-free'], position: 1 },
          ],
        },
      },
    });
  }

  console.log('Seed complete.');
  console.log(`  Admin portal login: ${adminEmail} (MFA enrolment required at first login)`);
  console.log('  Demo organizer login: organizer@demo.evlentia.local / DemoOrganizer2027');

  // ── Seed default USD Exchange Rates ──
  const defaultRates: [string, number][] = [
    ['USD', 1],
    ['BHD', 0.376],
    ['AED', 3.6725],
    ['SAR', 3.75],
    ['KWD', 0.307],
    ['QAR', 3.64],
    ['OMR', 0.3845],
    ['EUR', 0.92],
    ['GBP', 0.79],
    ['PKR', 278.5],
    ['INR', 83.5],
    ['CAD', 1.36],
    ['AUD', 1.52],
    ['SGD', 1.34],
    ['JPY', 155.0],
    ['ZAR', 18.2],
  ];
  for (const [currencyCode, rateFromUsd] of defaultRates) {
    await prisma.exchangeRate.upsert({
      where: { currencyCode },
      update: {},
      create: { currencyCode, rateFromUsd, source: 'MANUAL' },
    });
  }

  // ── Seed default Admin Number-Based Ticket Rate Tiers (USD cents per ticket) ──
  const existingTiers = await prisma.ticketRateTier.count();
  if (existingTiers === 0) {
    await prisma.ticketRateTier.createMany({
      data: [
        { minTickets: 1, maxTickets: 499, pricePerTicketUsdMinor: 30, active: true },
        { minTickets: 500, maxTickets: 1999, pricePerTicketUsdMinor: 20, active: true },
        { minTickets: 2000, maxTickets: 9999, pricePerTicketUsdMinor: 15, active: true },
        { minTickets: 10000, maxTickets: null, pricePerTicketUsdMinor: 10, active: true },
      ],
    });
  }

  // ── Seed default Preset Ticket License Packages ──
  const existingPkgs = await prisma.ticketLicensePackage.count();
  if (existingPkgs === 0) {
    await prisma.ticketLicensePackage.createMany({
      data: [
        { name: 'Starter 100', description: 'Up to 100 tickets for small gatherings', ticketCount: 100, priceUsdMinor: 2900, sortOrder: 1 },
        { name: 'Growth 500', description: '500 ticket credits — most popular for conferences', ticketCount: 500, priceUsdMinor: 9900, sortOrder: 2 },
        { name: 'Pro 2,000', description: '2,000 ticket credits for large-scale events', ticketCount: 2000, priceUsdMinor: 29900, sortOrder: 3 },
        { name: 'Enterprise 10,000', description: '10,000 ticket credits for festivals & venues', ticketCount: 10000, priceUsdMinor: 99900, sortOrder: 4 },
      ],
    });
  }

  // ── Grant Demo Organization 500 ticket credits ──
  await prisma.organizationLicense.upsert({
    where: { organizationId: org.id },
    update: {},
    create: { organizationId: org.id, ticketsAllocated: 500, ticketsUsed: 0 },
  });
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());

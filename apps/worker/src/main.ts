import path from 'node:path';
import { config } from 'dotenv';
import { createPrismaClient, resolveDatabaseConfig } from '@eventora/db';
import {
  buildIcs,
  SandboxEmailAdapter,
  SandboxSmsAdapter,
  SmtpEmailAdapter,
  type EmailAdapter,
  type EmailMessage,
  type SmsMessage,
} from '@eventora/adapters';
import { formatRange } from '@eventora/contracts';

config({ path: path.resolve(__dirname, '../../../.env') });

const TOPICS = {
  SEND_EMAIL: 'evlentia.send-email',
  SEND_SMS: 'evlentia.send-sms',
  NOTIFY_POSTPONEMENT: 'evlentia.notify-postponement',
} as const;

const POLL_INTERVAL_MS = 1000;
const BATCH_SIZE = 10;
const STALE_LOCK_MS = 10 * 60 * 1000;

interface ClaimedJob {
  id: string;
  topic: string;
  payload: unknown;
  attempts: number;
  maxAttempts: number;
}

function backoffSeconds(attempt: number): number {
  // Exponential backoff: 30s, 2m, 8m, 30m, 60m
  return Math.min(3600, Math.round(30 * Math.pow(4, Math.max(0, attempt - 1))));
}

async function main() {
  const db = resolveDatabaseConfig();
  const prisma = createPrismaClient(db.url);

  const sink = async (record: {
    channel: 'email' | 'sms' | 'whatsapp';
    recipient: string;
    subject?: string;
    body: string;
    attachments?: unknown;
  }) => {
    const row = await prisma.sandboxMessage.create({
      data: {
        channel: record.channel,
        recipient: record.recipient,
        subject: record.subject ?? null,
        body: record.body,
        attachments: (record.attachments as object | undefined) ?? undefined,
      },
    });
    return row.id;
  };

  const emailProvider = (process.env.EMAIL_PROVIDER ?? 'sandbox').trim().toLowerCase();
  const smtpHost = (process.env.SMTP_HOST ?? '').trim();
  const smtpPort = Number(process.env.SMTP_PORT ?? 587);
  const smtpSecure =
    process.env.SMTP_SECURE === 'true'
      ? true
      : process.env.SMTP_SECURE === 'false'
        ? false
        : undefined;

  let email: EmailAdapter;
  if (emailProvider === 'smtp' && smtpHost) {
    email = new SmtpEmailAdapter({
      host: smtpHost,
      port: smtpPort,
      secure: smtpSecure,
      user: (process.env.SMTP_USER ?? '').trim() || undefined,
      pass: process.env.SMTP_PASS ?? undefined,
      from: process.env.EMAIL_FROM ?? 'Evlentia <no-reply@evlentia.local>',
    });
    console.log(`[worker] Using SMTP email adapter (${smtpHost}:${smtpPort})`);
  } else {
    email = new SandboxEmailAdapter(sink);
  }
  const sms = new SandboxSmsAdapter(sink);

  let stopping = false;

  async function processJob(job: ClaimedJob) {
    const payload =
      typeof job.payload === 'string' ? JSON.parse(job.payload) : (job.payload as Record<string, unknown>);

    if (job.topic === TOPICS.SEND_EMAIL) {
      await email.send(payload as unknown as EmailMessage);
      return;
    }

    if (job.topic === TOPICS.SEND_SMS) {
      await sms.send(payload as unknown as SmsMessage);
      return;
    }

    if (job.topic === TOPICS.NOTIFY_POSTPONEMENT) {
      const { eventId, reason } = payload as { eventId: string; reason?: string | null };
      const event = await prisma.event.findUnique({
        where: { id: eventId },
        include: {
          organization: true,
          attendees: {
            where: { status: 'REGISTERED', email: { not: null } },
            include: { registrations: { include: { session: true } } },
          },
        },
      });
      if (!event) return;

      for (const attendee of event.attendees) {
        if (!attendee.email) continue;
        const ics = buildIcs(
          attendee.registrations.map((r) => ({
            uid: `${attendee.reference}-${r.sessionId}@evlentia`,
            title: `${event.title} — ${r.session.name}`,
            start: r.session.startsAt,
            end: r.session.endsAt,
            location: event.venueName ?? event.onlineUrl ?? undefined,
            organizerName: event.organization.name,
            sequence: 1,
          })),
        );
        await email.send({
          to: attendee.email,
          subject: `Date updated: ${event.title}`,
          text: [
            `Hello ${attendee.name},`,
            '',
            `${event.title} has been postponed.`,
            `New schedule: ${formatRange(event.startsAt, event.endsAt, event.timezone)}`,
            reason ? `Note from organizer: ${reason}` : '',
            '',
            `Your registration reference (${attendee.reference}) remains valid.`,
          ]
            .filter(Boolean)
            .join('\n'),
          attachments: [
            {
              filename: `${event.slug}-updated.ics`,
              contentType: 'text/calendar; charset=utf-8',
              content: Buffer.from(ics, 'utf8').toString('base64'),
            },
          ],
        });
      }
      return;
    }

    throw new Error(`Unknown outbox topic: ${job.topic}`);
  }

  async function claimBatch(): Promise<ClaimedJob[]> {
    const now = new Date();
    const staleCutoff = new Date(now.getTime() - STALE_LOCK_MS);

    // Recover any stale PROCESSING locks (e.g. after a hard worker crash)
    await prisma.outboxJob.updateMany({
      where: { status: 'PROCESSING', lockedAt: { lt: staleCutoff } },
      data: { status: 'PENDING', lockedAt: null },
    });

    return prisma.$transaction(async (tx) => {
      const rows =
        db.provider === 'mysql'
          ? await tx.$queryRaw<ClaimedJob[]>`
              SELECT \`id\`, \`topic\`, \`payload\`, \`attempts\`, \`maxAttempts\`
              FROM \`OutboxJob\`
              WHERE \`status\` = 'PENDING' AND \`nextRunAt\` <= ${now}
              ORDER BY \`nextRunAt\` ASC
              LIMIT ${BATCH_SIZE}
              FOR UPDATE SKIP LOCKED`
          : await tx.$queryRaw<ClaimedJob[]>`
              SELECT "id", "topic", "payload", "attempts", "maxAttempts"
              FROM "OutboxJob"
              WHERE "status" = 'PENDING' AND "nextRunAt" <= ${now}
              ORDER BY "nextRunAt" ASC
              LIMIT ${BATCH_SIZE}
              FOR UPDATE SKIP LOCKED`;

      for (const row of rows) {
        await tx.outboxJob.update({
          where: { id: row.id },
          data: { status: 'PROCESSING', lockedAt: now, attempts: row.attempts + 1 },
        });
      }
      return rows.map((r) => ({ ...r, attempts: r.attempts + 1 }));
    });
  }

  async function pollOnce() {
    try {
      const batch = await claimBatch();
      for (const job of batch) {
        try {
          await processJob(job);
          await prisma.outboxJob.update({
            where: { id: job.id },
            data: { status: 'COMPLETED', completedAt: new Date(), lockedAt: null, lastError: null },
          });
        } catch (err) {
          const message = err instanceof Error ? err.message : String(err);
          const exhausted = job.attempts >= job.maxAttempts;
          const nextRunAt = new Date(Date.now() + backoffSeconds(job.attempts) * 1000);
          await prisma.outboxJob.update({
            where: { id: job.id },
            data: {
              status: exhausted ? 'DEAD_LETTER' : 'PENDING',
              lockedAt: null,
              lastError: message.slice(0, 1000),
              nextRunAt,
            },
          });
          console.error(
            `[worker] Job ${job.id} (${job.topic}) failed (attempt ${job.attempts}/${job.maxAttempts}): ${message}`,
          );
        }
      }
    } catch (err) {
      console.error('[worker] Outbox poll error:', err);
    }
  }

  async function sweepExpiredHoldsAndCash() {
    const now = new Date();
    // 1. Release expired 10-minute InventoryHolds
    const expiredHolds = await prisma.inventoryHold.findMany({
      where: { expiresAt: { lt: now }, releasedAt: null, consumedAt: null },
      take: 50,
    });
    for (const h of expiredHolds) {
      await prisma.$transaction([
        prisma.inventoryHold.update({
          where: { id: h.id },
          data: { releasedAt: now },
        }),
        prisma.ticketCategory.updateMany({
          where: { id: h.categoryId, held: { gte: h.quantity } },
          data: { held: { decrement: h.quantity } },
        }),
      ]);
    }

    // 2. Expire unpaid PENDING_CASH orders past their pay-by deadline
    const expiredCash = await prisma.order.findMany({
      where: { status: 'PENDING_CASH', cashExpiresAt: { lt: now } },
      include: { items: { include: { tickets: true } } },
      take: 25,
    });
    for (const ord of expiredCash) {
      const ticketIds = ord.items.flatMap((i) => i.tickets.map((t) => t.id));
      await prisma.$transaction([
        prisma.order.update({ where: { id: ord.id }, data: { status: 'EXPIRED' } }),
        prisma.ticket.updateMany({
          where: { id: { in: ticketIds } },
          data: { status: 'CANCELLED' },
        }),
      ]);
      for (const item of ord.items) {
        await prisma.ticketCategory.updateMany({
          where: { id: item.categoryId, sold: { gte: item.quantity } },
          data: { sold: { decrement: item.quantity } },
        });
      }
    }
  }

  console.log(`Evlentia outbox worker active (${db.provider} / ${db.mode}).`);

  let tick = 0;
  const loop = async () => {
    while (!stopping) {
      await pollOnce();
      tick++;
      if (tick % 30 === 0) {
        await sweepExpiredHoldsAndCash().catch((e) => console.error('[worker] sweep error:', e));
      }
      if (!stopping) {
        await new Promise((r) => setTimeout(r, POLL_INTERVAL_MS));
      }
    }
  };

  const shutdown = async () => {
    stopping = true;
    await prisma.$disconnect();
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);

  await loop();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});

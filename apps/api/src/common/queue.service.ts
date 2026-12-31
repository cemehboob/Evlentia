import { Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { env } from './env';
import { AdaptersService } from './adapters.service';
import { PrismaService } from './prisma.service';

export const QUEUES = {
  SEND_EMAIL: 'evlentia.send-email',
  SEND_SMS: 'evlentia.send-sms',
  NOTIFY_POSTPONEMENT: 'evlentia.notify-postponement',
} as const;

/**
 * Dual-engine transactional Outbox Queue (works identically on PostgreSQL & MySQL).
 * Jobs are persisted in the `OutboxJob` table and claimed by `apps/worker` via
 * `FOR UPDATE SKIP LOCKED` with retries, exponential backoff, and dead-letter handling.
 * In test mode (or when DISABLE_QUEUE=true), email/SMS run inline synchronously.
 */
@Injectable()
export class QueueService implements OnModuleInit, OnModuleDestroy {
  private enabled = false;

  constructor(
    private readonly adapters: AdaptersService,
    private readonly prisma: PrismaService,
  ) {}

  async onModuleInit() {
    // Run email/SMS inline in tests, serverless (Vercel), or when queue is explicitly disabled
    if (env.isTest || process.env.VERCEL === '1' || process.env.DISABLE_QUEUE === 'true') return;
    this.enabled = true;
    console.log(`[outbox] Transactional OutboxQueue active (${env.dbProvider} / ${env.dbMode})`);
  }

  async onModuleDestroy() {
    this.enabled = false;
  }

  isRunning() {
    return this.enabled;
  }

  async enqueue(
    topic: string,
    payload: Record<string, unknown>,
    options: { idempotencyKey?: string; maxAttempts?: number; runAt?: Date } = {},
  ): Promise<string> {
    if (options.idempotencyKey) {
      const existing = await this.prisma.client.outboxJob.findUnique({
        where: { idempotencyKey: options.idempotencyKey },
        select: { id: true },
      });
      if (existing) return existing.id;
    }
    const job = await this.prisma.client.outboxJob.create({
      data: {
        topic,
        payload: payload as object,
        idempotencyKey: options.idempotencyKey ?? null,
        maxAttempts: options.maxAttempts ?? 5,
        nextRunAt: options.runAt ?? new Date(),
      },
      select: { id: true },
    });
    return job.id;
  }

  async sendEmail(
    payload: {
      to: string;
      subject: string;
      text: string;
      html?: string;
      attachments?: { filename: string; contentType: string; content: string }[];
    },
    idempotencyKey?: string,
  ) {
    if (this.enabled) {
      return this.enqueue(QUEUES.SEND_EMAIL, payload, { idempotencyKey });
    }
    await this.adapters.email.send(payload);
    return null;
  }

  async sendSms(payload: { to: string; body: string }, idempotencyKey?: string) {
    if (this.enabled) {
      return this.enqueue(QUEUES.SEND_SMS, payload, { idempotencyKey });
    }
    await this.adapters.sms.send(payload);
    return null;
  }

  async enqueuePostponement(
    payload: { eventId: string; reason?: string | null },
    idempotencyKey?: string,
  ) {
    if (this.enabled) {
      return this.enqueue(QUEUES.NOTIFY_POSTPONEMENT, payload, { idempotencyKey });
    }
    return null;
  }

  async stats() {
    const grouped = await this.prisma.client.outboxJob.groupBy({
      by: ['status'],
      _count: { _all: true },
    });
    const counts: Record<string, number> = {
      PENDING: 0,
      PROCESSING: 0,
      COMPLETED: 0,
      DEAD_LETTER: 0,
    };
    for (const row of grouped) {
      counts[row.status] = row._count._all;
    }
    const deadLetters = await this.prisma.client.outboxJob.findMany({
      where: { status: 'DEAD_LETTER' },
      orderBy: { updatedAt: 'desc' },
      take: 25,
      select: {
        id: true,
        topic: true,
        attempts: true,
        maxAttempts: true,
        lastError: true,
        createdAt: true,
        updatedAt: true,
      },
    });
    return {
      running: this.enabled,
      engine: `outbox (${env.dbProvider})`,
      counts,
      deadLetters,
    };
  }

  async retryDeadLetter(jobId: string) {
    const job = await this.prisma.client.outboxJob.update({
      where: { id: jobId },
      data: {
        status: 'PENDING',
        attempts: 0,
        lastError: null,
        lockedAt: null,
        nextRunAt: new Date(),
      },
    });
    return job;
  }
}

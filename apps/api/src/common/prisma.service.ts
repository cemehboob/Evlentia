import { Injectable, OnModuleDestroy } from '@nestjs/common';
import { createPrismaClient, PrismaClient } from '@eventora/db';
import { env } from './env';

@Injectable()
export class PrismaService implements OnModuleDestroy {
  readonly client: PrismaClient;

  constructor() {
    this.client = createPrismaClient(env.databaseUrl);
  }

  async onModuleDestroy() {
    await this.client.$disconnect();
  }
}

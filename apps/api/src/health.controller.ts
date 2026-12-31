import { Controller, ForbiddenException, Get, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { containsInsensitive } from '@eventora/db';
import { PrismaService } from './common/prisma.service';
import { env } from './common/env';

@ApiTags('Health & Dev')
@Controller()
export class HealthController {
  constructor(private readonly prisma: PrismaService) {}

  @Get('health')
  async health() {
    await this.prisma.client.$queryRaw`SELECT 1`;
    return {
      status: 'ok',
      service: 'evlentia-api',
      dbProvider: env.dbProvider,
      dbMode: env.dbMode,
      timestamp: new Date().toISOString(),
    };
  }

  /**
   * Dev-only endpoint showing messages captured by labelled sandbox adapters.
   * Disabled when real email/SMS providers are configured.
   */
  @Get('dev/sandbox-messages')
  async sandboxMessages(@Query('recipient') recipient?: string) {
    if (env.emailProvider !== 'sandbox' && env.smsProvider !== 'sandbox') {
      throw new ForbiddenException('Sandbox mailbox is disabled');
    }
    const items = await this.prisma.client.sandboxMessage.findMany({
      where: recipient ? { recipient: containsInsensitive(recipient, env.dbProvider) } : {},
      orderBy: { createdAt: 'desc' },
      take: 50,
    });
    return { sandbox: true, items };
  }
}

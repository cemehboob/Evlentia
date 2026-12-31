import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaMariaDb } from '@prisma/adapter-mariadb';
import { PrismaClient } from './generated/prisma/client';
import { resolveDatabaseConfig } from './config';

export * from './generated/prisma/client';
export * from './config';

function parseMysqlConfig(url: string, ssl: boolean, rejectUnauthorized: boolean) {
  const parsed = new URL(url);
  return {
    host: parsed.hostname,
    port: parsed.port ? Number(parsed.port) : 3306,
    user: decodeURIComponent(parsed.username),
    password: decodeURIComponent(parsed.password),
    database: parsed.pathname.replace(/^\//, ''),
    ...(ssl ? { ssl: { rejectUnauthorized } } : {}),
  };
}

/**
 * Creates a Prisma client using the configured database engine (PostgreSQL or MySQL)
 * and deployment mode (local or remote, with automatic SSL for remote hosting).
 */
export function createPrismaClient(connectionString?: string): PrismaClient {
  const cfg = resolveDatabaseConfig(connectionString);

  if (cfg.provider === 'mysql') {
    const adapter = new PrismaMariaDb(
      parseMysqlConfig(cfg.url, cfg.ssl, cfg.sslRejectUnauthorized),
    );
    return new PrismaClient({ adapter } as any);
  }

  const adapter = new PrismaPg({
    connectionString: cfg.url,
    ...(cfg.ssl ? { ssl: { rejectUnauthorized: cfg.sslRejectUnauthorized } } : {}),
  });
  return new PrismaClient({ adapter });
}

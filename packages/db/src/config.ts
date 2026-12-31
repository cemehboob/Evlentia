export type DbProvider = 'postgresql' | 'mysql';
export type DbMode = 'local' | 'remote';

export interface ResolvedDatabaseConfig {
  provider: DbProvider;
  mode: DbMode;
  url: string;
  ssl: boolean;
  sslRejectUnauthorized: boolean;
}

export function normalizeDbProvider(raw?: string | null, urlHint?: string | null): DbProvider {
  const val = (raw ?? '').trim().toLowerCase();
  if (val === 'mysql' || val === 'mariadb') return 'mysql';
  if (val === 'postgresql' || val === 'postgres' || val === 'pg') return 'postgresql';
  if (urlHint) {
    const lower = urlHint.trim().toLowerCase();
    if (lower.startsWith('mysql://') || lower.startsWith('mariadb://')) return 'mysql';
  }
  return 'postgresql';
}

export function normalizeDbMode(raw?: string | null): DbMode {
  return (raw ?? '').trim().toLowerCase() === 'remote' ? 'remote' : 'local';
}

/**
 * Resolves the active database URL, engine (postgresql | mysql), deployment mode
 * (local | remote), and SSL settings from environment variables.
 *
 * Precedence for the connection URL:
 *   1. Explicit `overrideUrl` argument
 *   2. `DATABASE_URL` env var (common on PaaS / hosting platforms)
 *   3. Provider + mode matrix:
 *      - postgresql + local  -> DATABASE_URL_LOCAL_POSTGRES
 *      - postgresql + remote -> DATABASE_URL_REMOTE_POSTGRES
 *      - mysql      + local  -> DATABASE_URL_LOCAL_MYSQL
 *      - mysql      + remote -> DATABASE_URL_REMOTE_MYSQL
 */
export function resolveDatabaseConfig(overrideUrl?: string): ResolvedDatabaseConfig {
  const explicitUrl = (overrideUrl ?? process.env.DATABASE_URL ?? '').trim();
  const mode = normalizeDbMode(process.env.DB_MODE);
  const provider = normalizeDbProvider(process.env.DB_PROVIDER, explicitUrl);

  let url = explicitUrl;
  if (!url) {
    if (provider === 'mysql') {
      url =
        mode === 'remote'
          ? (process.env.DATABASE_URL_REMOTE_MYSQL ?? '').trim()
          : (process.env.DATABASE_URL_LOCAL_MYSQL ?? '').trim();
    } else {
      url =
        mode === 'remote'
          ? (process.env.DATABASE_URL_REMOTE_POSTGRES ?? '').trim()
          : (process.env.DATABASE_URL_LOCAL_POSTGRES ?? '').trim();
    }
  }

  if (!url) {
    const expectedVar =
      provider === 'mysql'
        ? mode === 'remote'
          ? 'DATABASE_URL_REMOTE_MYSQL'
          : 'DATABASE_URL_LOCAL_MYSQL'
        : mode === 'remote'
          ? 'DATABASE_URL_REMOTE_POSTGRES'
          : 'DATABASE_URL_LOCAL_POSTGRES';
    throw new Error(
      `No database URL configured for DB_PROVIDER=${provider}, DB_MODE=${mode}. ` +
        `Set ${expectedVar} or DATABASE_URL in .env.`,
    );
  }

  const sslRaw = (process.env.DB_SSL ?? 'auto').trim().toLowerCase();
  const urlLower = url.toLowerCase();
  let ssl = false;
  if (sslRaw === 'true' || sslRaw === '1' || sslRaw === 'require') {
    ssl = true;
  } else if (sslRaw === 'false' || sslRaw === '0' || sslRaw === 'disable') {
    ssl = false;
  } else {
    // auto: enable SSL in remote mode unless URL explicitly disables it
    ssl =
      mode === 'remote' &&
      !urlLower.includes('sslmode=disable') &&
      !urlLower.includes('ssl=false');
  }

  const sslRejectUnauthorized = process.env.DB_SSL_REJECT_UNAUTHORIZED === 'true';

  return { provider, mode, url, ssl, sslRejectUnauthorized };
}

/**
 * Cross-database case-insensitive substring filter for Prisma `where` clauses.
 * PostgreSQL requires `mode: 'insensitive'`; MySQL uses case-insensitive collation by default
 * and rejects the `mode` property.
 */
export function containsInsensitive(value: string, provider?: DbProvider) {
  const active = provider ?? normalizeDbProvider(process.env.DB_PROVIDER, process.env.DATABASE_URL);
  if (active === 'mysql') {
    return { contains: value };
  }
  return { contains: value, mode: 'insensitive' as const };
}

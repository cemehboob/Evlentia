import path from 'node:path';
import { config } from 'dotenv';
import { defineConfig } from 'prisma/config';
import { resolveDatabaseConfig } from './src/config';

config({ path: path.resolve(__dirname, '../../.env') });

const db = resolveDatabaseConfig();

export default defineConfig({
  schema: db.provider === 'mysql' ? 'prisma/schema.mysql.prisma' : 'prisma/schema.prisma',
  migrations: {
    path: db.provider === 'mysql' ? 'prisma/migrations-mysql' : 'prisma/migrations',
    seed: 'tsx prisma/seed.ts',
  },
  datasource: {
    url: db.url,
  },
});

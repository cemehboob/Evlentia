import { build } from 'esbuild';

// NestJS 12 core packages are pure ESM ("type": "module").
// Hoist them to top-level ESM `import` statements and bundle CJS NestJS plugins
// (@nestjs/throttler, @nestjs/swagger) so their internal require('@nestjs/common')
// resolves through `__evEsmMap` even when Node's require(esm) is disabled.
const esmPackages = [
  '@nestjs/core',
  '@nestjs/common',
  '@nestjs/platform-express',
];

const hoistedImports = esmPackages
  .map((pkg, i) => `import * as __esm_pkg_${i} from ${JSON.stringify(pkg)};`)
  .join('\n');

const esmPackageMap = esmPackages
  .map((pkg, i) => `  ${JSON.stringify(pkg)}: __esm_pkg_${i},`)
  .join('\n');

await build({
  entryPoints: ['dist/serverless.js'],
  bundle: true,
  platform: 'node',
  format: 'esm',
  external: [
    ...esmPackages,
    '@eventora/db',
    '@eventora/adapters',
    '@eventora/contracts',
    '@prisma/*',
    'argon2',
    'sharp',
    'pdfkit',
    'exceljs',
    'qrcode',
    'nodemailer',
    'pg',
    'pg-boss',
    'mysql2',
    'mariadb',
    'helmet',
    'cookie-parser',
    'reflect-metadata',
    'rxjs',
    'rxjs/*',
    'express',
    'dotenv',
    'zod',
    'libphonenumber-js',
    // Optional NestJS / Swagger peer deps not used by Evlentia
    '@fastify/*',
    'fastify',
    'fastify-swagger',
    'class-validator',
    'class-transformer',
    'class-transformer/*',
    '@nestjs/microservices',
    '@nestjs/microservices/*',
    '@nestjs/websockets',
    '@nestjs/websockets/*',
    '@nestjs/platform-fastify',
    'swagger-ui-express',
  ],
  outfile: 'dist/serverless.mjs',
  banner: {
    js: [
      `import { createRequire as __evCreateRequire } from 'node:module';`,
      `import { fileURLToPath as __evFileURLToPath } from 'node:url';`,
      `import { dirname as __evDirname } from 'node:path';`,
      hoistedImports,
      `const __evBaseRequire = __evCreateRequire(import.meta.url);`,
      `const __evEsmMap = {\n${esmPackageMap}\n};`,
      `const require = (id) => (Object.prototype.hasOwnProperty.call(__evEsmMap, id) ? __evEsmMap[id] : __evBaseRequire(id));`,
      `const __filename = __evFileURLToPath(import.meta.url);`,
      `const __dirname = __evDirname(__filename);`,
    ].join('\n'),
  },
});

console.log('✓ Bundled strict-ESM serverless entrypoint: dist/serverless.mjs');

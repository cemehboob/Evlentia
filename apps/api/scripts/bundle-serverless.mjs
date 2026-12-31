import { build } from 'esbuild';

// Bundle the entire NestJS + Prisma + Express API into a single self-contained
// strict-ESM serverless file (`dist/serverless.mjs`).
//
// Why bundle all pure-JS dependencies?
// 1. Eliminates ERR_REQUIRE_ESM on Vercel (NestJS 12 is pure ESM, while its
//    plugins like @nestjs/throttler are CJS).
// 2. Eliminates missing transitive pnpm symlink errors on Vercel Serverless
//    Functions (e.g. `Cannot find package 'reflect-metadata'`).
// 3. Only native binary / disk-asset packages (`argon2`, `sharp`, `pdfkit`)
//    remain external, and are traced directly by Next.js NFT via apps/web.
await build({
  entryPoints: ['dist/serverless.js'],
  bundle: true,
  platform: 'node',
  target: 'node20',
  format: 'esm',
  mainFields: ['module', 'main'],
  external: [
    // Native addons & disk-asset packages (traced by Next.js in apps/web)
    'argon2',
    'sharp',
    'pdfkit',
    // Optional native/peer dependencies not used at runtime
    'pg-native',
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
    'swagger-ui-dist',
    'swagger-ui-dist/*',
  ],
  outfile: 'dist/serverless.mjs',
  banner: {
    js: [
      `import { createRequire as __evCreateRequire } from 'node:module';`,
      `import { fileURLToPath as __evFileURLToPath } from 'node:url';`,
      `import { dirname as __evDirname, resolve as __evResolve } from 'node:path';`,
      `import { existsSync as __evExistsSync } from 'node:fs';`,
      `const __evApiRequire = __evCreateRequire(import.meta.url);`,
      `const __evWebPkg = __evResolve(process.cwd(), 'package.json');`,
      `const __evWebRequire = __evExistsSync(__evWebPkg) ? __evCreateRequire(__evWebPkg) : null;`,
      `const require = (id) => { try { return __evApiRequire(id); } catch (err) { if (__evWebRequire) return __evWebRequire(id); throw err; } };`,
      `const __filename = __evFileURLToPath(import.meta.url);`,
      `const __dirname = __evDirname(__filename);`,
    ].join('\n'),
  },
});

console.log('✓ Bundled self-contained strict-ESM serverless entrypoint: dist/serverless.mjs');

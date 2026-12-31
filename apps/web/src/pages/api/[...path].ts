import type { NextApiRequest, NextApiResponse } from 'next';
import type { IncomingMessage, ServerResponse } from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

export const config = {
  api: {
    bodyParser: false,
    externalResolver: true,
    responseLimit: false,
  },
};

type ApiModule = {
  handleApiRequest: (req: IncomingMessage, res: ServerResponse) => Promise<void>;
};

let cachedApiPromise: Promise<ApiModule> | null = null;

function loadApiModule(): Promise<ApiModule> {
  if (cachedApiPromise) return cachedApiPromise;

  // Use native ESM dynamic import() on the bundled dist/serverless.mjs so
  // NestJS 12 ESM packages (@nestjs/core, @nestjs/common, etc.) work on every
  // Node.js version (20, 22, 24, 26) without ERR_REQUIRE_ESM.
  const nativeImport = Function('specifier', 'return import(specifier)') as (
    specifier: string,
  ) => Promise<ApiModule>;

  const candidates = [
    path.resolve(process.cwd(), '../api/dist/serverless.mjs'),
    path.resolve(process.cwd(), 'apps/api/dist/serverless.mjs'),
  ];
  const entry = candidates.find((p) => fs.existsSync(p));
  if (!entry) {
    throw new Error(
      `Evlentia API serverless bundle not found. Checked: ${candidates.join(', ')} (cwd=${process.cwd()})`,
    );
  }

  cachedApiPromise = nativeImport(pathToFileURL(entry).href)
    .then((m: any) => (typeof m?.handleApiRequest === 'function' ? m : m?.default))
    .catch((err) => {
      cachedApiPromise = null;
      throw err;
    });
  return cachedApiPromise;
}

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  try {
    const api = await loadApiModule();
    await api.handleApiRequest(req, res);
  } catch (err) {
    console.error('[evlentia-serverless-api] Unhandled error:', err);
    if (!res.headersSent) {
      res.status(500).json({
        statusCode: 500,
        message: err instanceof Error ? err.message : 'Internal server error',
      });
    }
  }
}

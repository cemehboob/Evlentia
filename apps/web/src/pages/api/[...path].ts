import type { NextApiRequest, NextApiResponse } from 'next';
import type { IncomingMessage, ServerResponse } from 'node:http';
import fs from 'node:fs';
import path from 'node:path';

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

let cachedApiModule: ApiModule | null = null;

function loadApiModule(): ApiModule {
  if (cachedApiModule) return cachedApiModule;
  const nodeModule = Function('return process.getBuiltinModule("node:module")')() as typeof import('node:module');

  // Resolve directly to compiled apps/api/dist/serverless.js so pnpm workspace symlinks
  // are never required inside Vercel's /var/task bundle.
  const candidates = [
    path.resolve(process.cwd(), '../api/dist/serverless.js'),
    path.resolve(process.cwd(), 'apps/api/dist/serverless.js'),
  ];
  const entry = candidates.find((p) => fs.existsSync(p));
  if (entry) {
    const req = nodeModule.createRequire(entry);
    cachedApiModule = req(entry) as ApiModule;
    return cachedApiModule;
  }

  const fallbackReq = nodeModule.createRequire(path.join(process.cwd(), 'package.json'));
  cachedApiModule = fallbackReq('@eventora/api') as ApiModule;
  return cachedApiModule;
}

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  try {
    const api = loadApiModule();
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

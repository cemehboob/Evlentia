import type { NextApiRequest, NextApiResponse } from 'next';
import type { IncomingMessage, ServerResponse } from 'node:http';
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
  // Use native Node module loader at runtime so Turbopack does not replace `require`
  // or fail tracing NestJS optional peer dependencies (fastify, microservices, etc.)
  const nodeModule = (Function('return process.getBuiltinModule("node:module")')() as typeof import('node:module'));
  const req = nodeModule.createRequire(path.join(process.cwd(), 'package.json'));
  cachedApiModule = req('@eventora/api') as ApiModule;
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

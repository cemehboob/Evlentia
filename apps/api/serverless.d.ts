import type { IncomingMessage, ServerResponse } from 'node:http';

export function getServerlessHandler(): Promise<
  (req: IncomingMessage, res: ServerResponse) => void
>;
export function handleApiRequest(req: IncomingMessage, res: ServerResponse): Promise<void>;

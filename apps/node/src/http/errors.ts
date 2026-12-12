import type { Response } from 'express';
import { ZodError } from 'zod';

/** Map domain errors to HTTP statuses (403 for permission, 404 for missing, else 400). */
export function sendError(res: Response, e: unknown): void {
  if (e instanceof ZodError) {
    res.status(400).json({ error: e.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ') });
    return;
  }
  const msg = (e as Error).message;
  const status = /forbidden/i.test(msg) ? 403 : /not[_ ]found/i.test(msg) ? 404 : 400;
  res.status(status).json({ error: msg });
}

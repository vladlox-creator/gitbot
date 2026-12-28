import { createHmac, timingSafeEqual } from 'node:crypto';
import { createServer, type IncomingMessage } from 'node:http';
import type { Logger } from '../logger.ts';
import { parseEvent, type GitEvent } from './eventParser.ts';

const MAX_BODY_BYTES = 25 * 1024 * 1024; // GitHub caps webhook payloads at 25 MB

export function verifySignature(secret: string, body: Buffer, header: string | undefined): boolean {
  if (!header?.startsWith('sha256=')) return false;
  const expected = Buffer.from(`sha256=${createHmac('sha256', secret).update(body).digest('hex')}`);
  const actual = Buffer.from(header);
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

async function readBody(req: IncomingMessage): Promise<Buffer | null> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_BODY_BYTES) return null;
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

interface Options {
  secret: string;
  log: Logger;
  /** Called once per verified, tracked event. Should return quickly: GitHub waits for the response. */
  onEvent: (event: GitEvent) => void | Promise<void>;
}

/** POST /webhook receives GitHub events; GET /health is for uptime checks. */
export function createWebhookServer({ secret, log, onEvent }: Options) {
  return createServer(async (req, res) => {
    const reply = (status: number, text = '') => res.writeHead(status, { 'content-type': 'text/plain' }).end(text);
    try {
      if (req.method === 'GET' && req.url === '/health') return reply(200, 'ok');
      if (req.method !== 'POST' || req.url !== '/webhook') return reply(404, 'not found');

      const body = await readBody(req);
      if (!body) return reply(413, 'payload too large');
      if (!verifySignature(secret, body, req.headers['x-hub-signature-256'] as string | undefined)) {
        log.warn('Rejected webhook with a bad signature');
        return reply(401, 'bad signature');
      }

      const name = String(req.headers['x-github-event'] ?? '');
      const deliveryId = String(req.headers['x-github-delivery'] ?? '');
      if (name === 'ping') return reply(200, 'pong');
      if (!deliveryId) return reply(400, 'missing X-GitHub-Delivery');

      let payload;
      try {
        payload = JSON.parse(body.toString('utf8'));
      } catch {
        return reply(400, 'body is not JSON: set the webhook content type to application/json');
      }

      const event = parseEvent(name, deliveryId, payload);
      if (!event) return reply(204);
      await onEvent(event);
      reply(202, 'accepted');
    } catch (err) {
      log.error('Webhook handling failed', err);
      if (!res.headersSent) reply(500, 'internal error');
    }
  });
}

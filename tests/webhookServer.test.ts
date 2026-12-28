import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import { test } from 'node:test';
import type { GitEvent } from '../src/github/eventParser.ts';
import { createWebhookServer, verifySignature } from '../src/github/webhookServer.ts';
import { log } from '../src/logger.ts';
import * as fx from './fixtures.ts';

const SECRET = 'test-secret';
const sign = (body: string, secret = SECRET) => `sha256=${createHmac('sha256', secret).update(body).digest('hex')}`;

test('verifySignature accepts only the matching HMAC', () => {
  const body = Buffer.from('{"a":1}');
  assert.equal(verifySignature(SECRET, body, sign('{"a":1}')), true);
  assert.equal(verifySignature(SECRET, body, sign('{"a":1}', 'other')), false);
  assert.equal(verifySignature(SECRET, body, undefined), false);
  assert.equal(verifySignature(SECRET, body, 'sha256=short'), false);
});

test('webhook server: signed events are handled, bad ones rejected', async (t) => {
  const received: GitEvent[] = [];
  const server = createWebhookServer({ secret: SECRET, log, onEvent: (e) => void received.push(e) });
  await new Promise<void>((resolve) => server.listen(0, resolve));
  t.after(() => server.close());
  const url = `http://localhost:${(server.address() as AddressInfo).port}`;

  const post = (event: string, body: string, signature = sign(body)) =>
    fetch(`${url}/webhook`, {
      method: 'POST',
      body,
      headers: { 'x-github-event': event, 'x-github-delivery': 'abc', 'x-hub-signature-256': signature },
    });

  const body = JSON.stringify(fx.push);
  assert.equal((await post('push', body)).status, 202);
  assert.equal(received[0].title, '2 commits to main');

  assert.equal((await post('push', body, sign(body, 'wrong'))).status, 401);
  assert.equal((await post('ping', '{}')).status, 200);
  assert.equal((await post('star', '{}')).status, 204);
  assert.equal((await post('push', 'not json')).status, 400);
  assert.equal((await fetch(`${url}/health`)).status, 200);
  assert.equal((await fetch(`${url}/other`)).status, 404);
  assert.equal(received.length, 1);
});

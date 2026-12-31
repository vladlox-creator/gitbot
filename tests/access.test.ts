import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  PermissionFlagsBits, PermissionsBitField, type ButtonInteraction, type Interaction, type RepliableInteraction,
} from 'discord.js';
import { AccessRepository, REQUEST_EXPIRY_MS } from '../src/db/accessRepository.ts';
import { openDatabase } from '../src/db/database.ts';
import { canUseBot, handleAccessButton, requestAccess } from '../src/discord/access.ts';
import { execute } from '../src/discord/commands/access.ts';
import { log } from '../src/logger.ts';

/** A fake click on an access button, recording what the bot did. */
function fakeClick(customId: string, admin: boolean) {
  const done = { replies: [] as string[], updates: [] as { embeds?: { data: { footer?: { text: string } } }[]; components: unknown[] }[], dms: [] as string[] };
  const button = {
    customId,
    user: { id: '1', username: 'alex' },
    memberPermissions: new PermissionsBitField(admin ? PermissionFlagsBits.Administrator : PermissionFlagsBits.SendMessages),
    message: { embeds: [{ title: '🔑 Access request' }] },
    guild: { name: 'Example team' },
    client: { users: { send: async (_id: string, text: string) => done.dms.push(text) } },
    reply: async ({ content }: { content: string }) => done.replies.push(content),
    followUp: async ({ content }: { content: string }) => done.replies.push(content),
    update: async (u: (typeof done.updates)[number]) => done.updates.push(u),
  } as unknown as ButtonInteraction;
  return { button, done };
}

const fakeInteraction = (userId: string, admin: boolean) =>
  ({
    user: { id: userId },
    memberPermissions: new PermissionsBitField(admin ? PermissionFlagsBits.Administrator : PermissionFlagsBits.SendMessages),
  }) as unknown as Interaction;

test('requests, approval, revoking', () => {
  const access = new AccessRepository(openDatabase(':memory:'));
  assert.equal(access.isAllowed('1'), false);

  assert.equal(access.addRequest('1', 'ana'), true);
  assert.equal(access.addRequest('1', 'ana'), false, 'one pending request per member');
  assert.deepEqual(access.requests().map((r) => r.username), ['ana']);

  access.allow('1', 'ana', 'alex');
  assert.equal(access.isAllowed('1'), true);
  assert.equal(access.request('1'), null, 'approving clears the request');
  assert.deepEqual(access.allowed().map((u) => [u.username, u.approvedBy]), [['ana', 'alex']]);

  assert.equal(access.revoke('1'), true);
  assert.equal(access.revoke('1'), false);
  assert.equal(access.isAllowed('1'), false);

  access.addRequest('2', 'bo');
  assert.equal(access.removeRequest('2'), true, 'deny');
  assert.equal(access.removeRequest('2'), false, 'second admin clicking finds it already handled');
});

test('a command from someone without access sends one request; after a denial they can ask again', async () => {
  const access = new AccessRepository(openDatabase(':memory:'));
  const posted: unknown[] = [];
  const replies: string[] = [];
  const interaction = {
    user: { id: '7', username: 'ana' },
    client: { channels: { fetch: async () => ({ isSendable: () => true, send: async (m: unknown) => posted.push(m) }) } },
    reply: async ({ content }: { content: string }) => replies.push(content),
  } as unknown as RepliableInteraction;
  const quietLog = { ...log, info: () => {} };

  await requestAccess(interaction, access, 'admins', quietLog);
  assert.equal(posted.length, 1, 'first command posts a request for the admins');
  assert.match(replies[0], /sent an access request/);

  await requestAccess(interaction, access, 'admins', quietLog);
  assert.equal(posted.length, 1, 'no second request while one is waiting');
  assert.match(replies[1], /still waiting/);

  access.removeRequest('7'); // an admin clicks Deny
  await requestAccess(interaction, access, 'admins', quietLog);
  assert.equal(posted.length, 2, 'after a denial the next command sends a new request');

  access.allow('7', 'ana', 'alex'); // an admin clicks Approve
  assert.equal(access.isAllowed('7'), true);
});

test('Approve/Deny buttons: admins only, decide once, DM the member', async () => {
  const access = new AccessRepository(openDatabase(':memory:'));
  const quietLog = { ...log, info: () => {} };
  access.addRequest('7', 'ana');

  const notAdmin = fakeClick('access:approve:7', false);
  await handleAccessButton(notAdmin.button, access, 'admins', quietLog);
  assert.match(notAdmin.done.replies[0], /Only server admins/);
  assert.equal(access.isAllowed('7'), false, 'a non-admin click changes nothing');

  const approve = fakeClick('access:approve:7', true);
  await handleAccessButton(approve.button, access, 'admins', quietLog);
  assert.equal(access.isAllowed('7'), true);
  assert.equal(approve.done.updates[0].embeds?.[0].data.footer?.text, '✅ Approved by alex');
  assert.deepEqual(approve.done.updates[0].components, [], 'buttons removed after the decision');
  assert.match(approve.done.dms[0], /You now have access/);

  const again = fakeClick('access:deny:7', true);
  await handleAccessButton(again.button, access, 'admins', quietLog);
  assert.match(again.done.replies[0], /already handled/, 'a second admin cannot overturn it from a stale message');
  assert.equal(access.isAllowed('7'), true);

  access.addRequest('8', 'bo');
  const deny = fakeClick('access:deny:8', true);
  await handleAccessButton(deny.button, access, 'admins', quietLog);
  assert.equal(access.request('8'), null);
  assert.match(deny.done.dms[0], /declined/);
});

test('unanswered requests expire after 7 days, so a lost request message cannot block anyone', () => {
  const access = new AccessRepository(openDatabase(':memory:'));
  const asked = Date.parse('2026-11-01T00:00:00Z');
  assert.equal(access.addRequest('9', 'cy', asked), true);
  assert.equal(access.addRequest('9', 'cy', asked + REQUEST_EXPIRY_MS - 60_000), false, 'still waiting within 7 days');
  assert.equal(access.addRequest('9', 'cy', asked + REQUEST_EXPIRY_MS + 60_000), true, 'a fresh request after 7 days');
});

test('admins always pass, others only when approved', () => {
  const access = new AccessRepository(openDatabase(':memory:'));
  assert.equal(canUseBot(fakeInteraction('9', true), access), true);
  assert.equal(canUseBot(fakeInteraction('5', false), access), false);
  access.allow('5', 'cy', 'alex');
  assert.equal(canUseBot(fakeInteraction('5', false), access), true);
});

test('/access changes nothing for a member who is not an admin', async () => {
  const db = openDatabase(':memory:');
  const access = new AccessRepository(db);
  const run = async (admin: boolean) => {
    const replies: string[] = [];
    await execute({
      ...fakeInteraction('5', admin),
      user: { id: '1', username: 'alex' },
      options: { getSubcommand: () => 'add', getUser: () => ({ id: '5', username: 'cy' }) },
      reply: async (message: { content: string }) => replies.push(message.content),
    } as never, { db } as never);
    return replies[0];
  };
  assert.match(await run(false), /Only server admins/);
  assert.equal(access.isAllowed('5'), false);
  assert.match(await run(true), /can now use gitbot/);
  assert.equal(access.isAllowed('5'), true);
});

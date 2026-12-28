import assert from 'node:assert/strict';
import { test } from 'node:test';
import { loadConfig } from '../src/config.ts';
import { digestPatterns } from '../src/digest/scheduler.ts';
import { parseDuration } from '../src/duration.ts';

const minimal = { DISCORD_TOKEN: 't', DISCORD_GUILD_ID: 'g', FEED_CHANNEL_ID: 'f', GITHUB_WEBHOOK_SECRET: 's', GITHUB_REPO: 'example-org/example-repo' };

test('config: defaults, validation and routes', () => {
  const config = loadConfig(minimal);
  assert.equal(config.githubRepo, 'example-org/example-repo');
  assert.equal(config.digestChannelId, 'f', 'digest falls back to the feed channel');
  assert.equal(config.adminChannelId, 'f', 'access requests fall back to the feed channel');
  assert.equal(config.digestSchedule, 'weekly');
  assert.equal(config.feedEvents.length, 8, 'every kind of event by default');

  assert.throws(() => loadConfig({}), /Missing required settings: DISCORD_TOKEN/);
  assert.throws(() => loadConfig({ ...minimal, DIGEST_TIME: '9am' }), /DIGEST_TIME/);
  assert.throws(() => loadConfig({ ...minimal, TIMEZONE: 'Mars/Base' }), /TIMEZONE/);
  assert.throws(() => loadConfig({ ...minimal, FEED_EVENTS: 'push,stars' }), /Unknown event "stars"/);

  const routed = loadConfig({ ...minimal, FEED_EVENTS: 'push, release', FEED_ROUTES: 'release:123' });
  assert.deepEqual(routed.feedEvents, ['push', 'release']);
  assert.equal(routed.feedRoutes.get('release'), '123');
});

test('durations and digest schedules', () => {
  assert.equal(parseDuration('24h'), 86_400_000);
  assert.equal(parseDuration('7d'), 7 * 86_400_000);
  assert.equal(parseDuration('2w'), 14 * 86_400_000);
  assert.equal(parseDuration('soon'), null);

  assert.deepEqual(digestPatterns('weekly', '09:00'), [['weekly', '0 9 * * 1']]);
  assert.deepEqual(digestPatterns('daily', '18:30'), [['daily', '30 18 * * *']]);
  assert.deepEqual(digestPatterns('both', '09:00'), [['daily', '0 9 * * 0,2-6'], ['weekly', '0 9 * * 1']]);
  assert.deepEqual(digestPatterns('off', '09:00'), []);
});

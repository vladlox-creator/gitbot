import { dirname, join } from 'node:path';
import { loadConfig } from './config.ts';
import { openDatabase } from './db/database.ts';
import { EventRepository } from './db/eventRepository.ts';
import { startDigest } from './digest/scheduler.ts';
import { postMessage, startDiscord } from './discord/client.ts';
import { catchUpMessage, feedMessage } from './discord/embeds.ts';
import { syncHistory } from './github/backfill.ts';
import { createGitHubClient } from './github/client.ts';
import { createWebhookServer } from './github/webhookServer.ts';
import { log } from './logger.ts';
import { startMaintenance } from './maintenance.ts';

const config = loadConfig();
const db = openDatabase(config.databasePath);
const repo = new EventRepository(db);
const discord = await startDiscord(
  { token: config.discordToken, guildId: config.guildId, adminChannelId: config.adminChannelId },
  repo,
  log,
);

const github = createGitHubClient(config.githubRepo, config.githubToken);
syncHistory(repo, github, log)
  .then(async ({ firstRun, added }) => {
    // The first import is old history; only report what was missed during downtime.
    if (!firstRun && added.length) await postMessage(discord, config.feedChannelId, catchUpMessage(added));
  })
  .catch((err) => log.warn(`History sync failed (${err.message}). Trying again within the hour. If it keeps failing, check GITHUB_TOKEN.`));

const server = createWebhookServer({
  secret: config.webhookSecret,
  log,
  onEvent: (event) => {
    if (!repo.save(event)) return log.info(`Skipped duplicate delivery ${event.key}`);
    log.info(`Stored ${event.type}: ${event.title}`);
    if (!config.feedEvents.includes(event.type)) return;
    // Not awaited: GitHub only needs to know the event was stored.
    (async () => {
      // PR webhooks don't list files; fetch them so the message can say which projects the PR touches.
      if (event.number && event.action !== 'closed' && event.pullRequest) {
        event.files = await github.pullRequestFiles(event.number).catch(() => null);
        if (event.files) repo.setFiles(event.key, event.files);
      }
      const channel = config.feedRoutes.get(event.type) ?? config.feedChannelId;
      await postMessage(discord, channel, feedMessage(event));
    })().catch((err) => log.error('Posting to Discord failed', err));
  },
});
// Only the web server on this machine talks to the bot. Docker sets HOST=0.0.0.0, since there the port is mapped from outside.
const host = process.env.HOST || '127.0.0.1';
server.listen(config.port, host, () => log.info(`Webhook server listening on ${host}:${config.port}/webhook`));

const jobs = [
  ...startDigest(config, repo, (embed) => postMessage(discord, config.digestChannelId, { embeds: [embed] }), log),
  ...startMaintenance({
    db,
    repo,
    postMissed: (events) => postMessage(discord, config.feedChannelId, catchUpMessage(events, 'Missed by the live feed')),
    backupDir: join(dirname(config.databasePath), 'backups'),
    github,
    timezone: config.timezone,
    warnAdmins: (text) => postMessage(discord, config.adminChannelId, { content: text }),
    log,
  }),
];

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, async () => {
    log.info(`${signal}: shutting down`);
    jobs.forEach((job) => job.stop());
    server.close();
    await discord.destroy();
    db.close();
  });
}

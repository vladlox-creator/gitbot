import { mkdirSync, readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { Cron } from 'croner';
import type { EventRepository } from './db/eventRepository.ts';
import { recoverMissed } from './github/backfill.ts';
import type { GitHubClient } from './github/client.ts';
import type { GitEvent } from './github/eventParser.ts';
import { tokenWarning } from './github/tokenCheck.ts';
import type { Logger } from './logger.ts';

const KEEP_BACKUPS = 7;

/**
 * Copies the database to <dir>/history-YYYY-MM-DD.db (VACUUM INTO is safe while the bot runs) and deletes all but
 * the newest KEEP_BACKUPS copies. Returns the new file's path.
 */
export function backupDatabase(db: DatabaseSync, dir: string, now = new Date()): string {
  mkdirSync(dir, { recursive: true });
  const file = join(dir, `history-${now.toISOString().slice(0, 10)}.db`);
  rmSync(file, { force: true }); // VACUUM INTO refuses to overwrite; a second run the same day replaces it
  db.prepare('VACUUM INTO ?').run(file);
  const backups = readdirSync(dir).filter((f) => /^history-\d{4}-\d{2}-\d{2}\.db$/.test(f)).sort();
  for (const old of backups.slice(0, -KEEP_BACKUPS)) rmSync(join(dir, old));
  return file;
}

const DAY_MS = 86_400_000;

/**
 * Returns a check for a webhook that has gone quiet. It asks GitHub what changed; anything the webhook never
 * delivered goes to the feed, and the admins are told at most once a day.
 */
export function createWebhookCheck({ repo, github, postMissed, warnAdmins, log, graceMs, now = Date.now }:
  Pick<Options, 'repo' | 'github' | 'postMissed' | 'warnAdmins' | 'log'> & { graceMs?: number; now?: () => number }) {
  let warnedAt = -Infinity;
  return async () => {
    try {
      const missed = await recoverMissed(repo, github, log, graceMs);
      if (!missed.length) return;
      await postMissed(missed);
      if (now() - warnedAt < DAY_MS) return;
      await warnAdmins(
        `⚠️ **GitHub's webhook missed ${missed.length} change${missed.length === 1 ? '' : 's'}.** I got ${missed.length === 1 ? 'it' : 'them'} from GitHub ` +
          'another way, so the history is complete, but live posts may have stopped. To see why, open the repository on GitHub and go to ' +
          '**Settings → Webhooks → Recent Deliveries**. A wrong address or a server that was down are the usual reasons.',
      );
      warnedAt = now();
    } catch (err) {
      log.warn(`Checking for missed changes failed (${(err as Error).message}). Trying again in an hour.`);
    }
  };
}

interface Options {
  db: DatabaseSync;
  repo: EventRepository;
  /** Posts changes the webhook never delivered. */
  postMissed: (events: GitEvent[]) => Promise<void>;
  backupDir: string;
  github: GitHubClient;
  timezone: string;
  /** Posts a warning to the admins. */
  warnAdmins: (text: string) => Promise<void>;
  log: Logger;
}

/** An hourly check that the webhook still works, and daily jobs: a database backup at 03:00 and a GitHub token expiry check at 09:00 (also once at start). */
export function startMaintenance({ db, repo, postMissed, backupDir, github, timezone, warnAdmins, log }: Options): Cron[] {
  const checkToken = async () => {
    const warning = tokenWarning(await github.tokenExpiry().catch(() => null));
    if (warning) await warnAdmins(warning).catch((err) => log.error('Posting the token warning failed', err));
  };
  void checkToken();
  return [
    new Cron('0 3 * * *', { timezone, protect: true }, () => {
      try {
        log.info(`Database backed up to ${backupDatabase(db, backupDir)}`);
      } catch (err) {
        log.error('Database backup failed', err);
      }
    }),
    new Cron('0 9 * * *', { timezone, protect: true }, checkToken),
    new Cron('30 * * * *', { protect: true }, createWebhookCheck({ repo, github, postMissed, warnAdmins, log })),
  ];
}

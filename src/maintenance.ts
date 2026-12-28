import { mkdirSync, readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { Cron } from 'croner';
import type { GitHubClient } from './github/client.ts';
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

interface Options {
  db: DatabaseSync;
  backupDir: string;
  github: GitHubClient;
  timezone: string;
  /** Posts a warning to the admins. */
  warnAdmins: (text: string) => Promise<void>;
  log: Logger;
}

/** Daily jobs: a database backup at 03:00 and a GitHub token expiry check at 09:00 (also once at start). */
export function startMaintenance({ db, backupDir, github, timezone, warnAdmins, log }: Options): Cron[] {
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
  ];
}

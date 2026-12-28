import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { openDatabase } from '../src/db/database.ts';
import { EventRepository } from '../src/db/eventRepository.ts';
import { tokenWarning } from '../src/github/tokenCheck.ts';
import { parseEvent } from '../src/github/eventParser.ts';
import { backupDatabase } from '../src/maintenance.ts';
import * as fx from './fixtures.ts';

test('token warning: 7, 3 and 1 days before, then weekly once expired', () => {
  const now = Date.parse('2026-11-01T09:00:00Z');
  const inDays = (d: number) => new Date(now + d * 86_400_000);
  assert.equal(tokenWarning(null, now), null, 'tokens without expiry never warn');
  const warnedDays = [20, 8, 7, 6, 5, 4, 3, 2, 1, 0, -1, -6, -7, -8, -14].filter((d) => tokenWarning(inDays(d), now));
  assert.deepEqual(warnedDays, [7, 3, 1, 0, -7, -14]);
  assert.match(tokenWarning(inDays(7), now)!, /expires in 7 days/);
  assert.match(tokenWarning(inDays(1), now)!, /expires in 1 day\*\*/);
  assert.match(tokenWarning(inDays(-7), now)!, /expired/);
});

test('backups are real copies, one per day, newest 7 kept', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'gitbot-backup-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const db = openDatabase(':memory:');
  new EventRepository(db).save(parseEvent('push', 'p1', fx.push)!);

  for (let day = 1; day <= 9; day++) backupDatabase(db, dir, new Date(`2026-10-0${day}T03:00:00Z`));
  backupDatabase(db, dir, new Date('2026-10-09T05:00:00Z')); // same day again: replaced, not duplicated
  writeFileSync(join(dir, 'notes.txt'), 'not a backup');

  const files = readdirSync(dir).filter((f) => f.endsWith('.db')).sort();
  assert.deepEqual(files, [3, 4, 5, 6, 7, 8, 9].map((d) => `history-2026-10-0${d}.db`));
  assert.ok(readdirSync(dir).includes('notes.txt'), 'other files are left alone');

  const copy = new DatabaseSync(join(dir, files.at(-1)!), { readOnly: true });
  assert.equal((copy.prepare('SELECT count(*) AS n FROM commits').get() as { n: number }).n, 2, 'the copy has the data');
  copy.close();
});

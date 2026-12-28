import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openDatabase } from '../src/db/database.ts';
import { EventRepository } from '../src/db/eventRepository.ts';
import { syncHistory } from '../src/github/backfill.ts';
import type { GitHubClient } from '../src/github/client.ts';
import { parseEvent } from '../src/github/eventParser.ts';
import { log } from '../src/logger.ts';
import { createWebhookCheck } from '../src/maintenance.ts';
import * as fx from './fixtures.ts';

const quietLog = { ...log, info: () => {} };
const commit = (sha: string, date: string) => ({
  sha, html_url: `https://github.com/c/${sha}`, author: { login: 'alex' },
  commit: { message: `Commit ${sha}`, author: { name: 'Alex', date } },
});
const pr = (number: number, state: 'open' | 'closed', mergedAt: string | null = null, updatedAt = '2026-10-01T00:00:00Z') => ({
  number, title: `PR ${number}`, state, html_url: `https://github.com/p/${number}`, user: { login: 'sam' },
  base: { ref: 'main' }, created_at: '2026-10-01T00:00:00Z', updated_at: updatedAt, merged_at: mergedAt, closed_at: state === 'closed' ? mergedAt ?? updatedAt : null,
});

let sinceAsked: string | undefined;

/** A fake GitHub whose commits and PRs the test changes between "restarts". */
function fakeGitHub(state: { commits: ReturnType<typeof commit>[]; prs: ReturnType<typeof pr>[] }) {
  return {
    fullName: 'example-org/example-repo',
    defaultBranch: async () => 'main',
    listCommits: async (since?: string) => {
      sinceAsked = since;
      return state.commits;
    },
    listPullRequests: async () => state.prs,
    commitFiles: async () => ({ added: [], modified: ['apps/mobile/app.js'], removed: [] }),
    pullRequestFiles: async () => ({ added: [], modified: [], removed: [] }),
  } as unknown as GitHubClient;
}

test('first start imports history; later starts add only what was missed', async () => {
  const repo = new EventRepository(openDatabase(':memory:'));
  const state = { commits: [commit('a1', '2026-10-01T10:00:00Z')], prs: [pr(1, 'open')] };
  const github = fakeGitHub(state);

  const first = await syncHistory(repo, github, quietLog);
  assert.equal(first.firstRun, true);
  assert.equal(first.added.length, 2, 'the commit and the opened PR');
  assert.deepEqual(repo.commits({ project: 'Mobile app', limit: 5 }).map((c) => c.sha), ['a1'], 'commits get their projects');

  const nothingNew = await syncHistory(repo, github, quietLog);
  assert.deepEqual([nothingNew.firstRun, nothingNew.added.length], [false, 0], 'a restart with no changes adds nothing');

  // While the bot was offline: a new commit landed and PR #1 was merged.
  state.commits.unshift(commit('b2', '2026-10-02T10:00:00Z'));
  state.prs = [pr(1, 'closed', '2026-10-02T11:00:00Z')];
  const caughtUp = await syncHistory(repo, github, quietLog);
  assert.deepEqual(caughtUp.added.map((e) => [e.type, e.action, e.title]), [
    ['push', 'backfill', 'Commit b2'],
    ['pull_request', 'merged', '#1 PR 1'],
  ]);
  assert.equal(repo.pullRequestState(1), 'merged');
});

test('a PR closed, reopened and closed again while offline ends up right every time', async () => {
  const repo = new EventRepository(openDatabase(':memory:'));
  const state = { commits: [commit('a1', '2026-10-01T10:00:00Z')], prs: [pr(1, 'open')] };
  const github = fakeGitHub(state);
  await syncHistory(repo, github, quietLog);

  const steps = [['closed', '02', 'closed'], ['open', '03', 'reopened'], ['closed', '04', 'closed']] as const;
  for (const [now, day, action] of steps) {
    state.prs = [pr(1, now, null, `2026-10-${day}T00:00:00Z`)];
    const { added } = await syncHistory(repo, github, quietLog);
    assert.deepEqual(added.map((e) => e.action), [action]);
    assert.equal(repo.pullRequestState(1), now);
  }
});

test('a PR merged while the files are loading is not reported as reopened', async () => {
  const repo = new EventRepository(openDatabase(':memory:'));
  const state = { commits: [commit('a1', '2026-10-01T10:00:00Z')], prs: [pr(1, 'open')] };
  const github = fakeGitHub(state);
  await syncHistory(repo, github, quietLog);

  state.commits.push(commit('b2', '2026-10-02T10:00:00Z'));
  const slow = { ...github, commitFiles: async () => {
    state.prs = [pr(1, 'closed', '2026-10-02T11:00:00Z')];
    await syncHistory(repo, fakeGitHub({ commits: [], prs: state.prs }), quietLog); // the webhook's news, stored first
    return { added: [], modified: [], removed: [] };
  } } as unknown as GitHubClient;
  const { added } = await syncHistory(repo, slow, quietLog);
  assert.deepEqual(added.map((e) => e.type), ['push']);
  assert.equal(repo.pullRequestState(1), 'merged');
});

test('a commit dated in the future does not hide the ones made after it', async () => {
  const repo = new EventRepository(openDatabase(':memory:'));
  const github = fakeGitHub({ commits: [commit('a1', '2099-01-01T00:00:00Z')], prs: [] });
  await syncHistory(repo, github, quietLog);
  await syncHistory(repo, github, quietLog);
  assert.ok(Date.parse(sinceAsked!) < Date.now());
});

test('a quiet webhook: missed changes are posted, admins are told once a day, late deliveries are not reported', async (t) => {
  // The check's wait never keeps a stopping bot alive, so something else has to keep this test running
  const running = setInterval(() => {}, 1000);
  t.after(() => clearInterval(running));
  const repo = new EventRepository(openDatabase(':memory:'));
  const state = { commits: [commit('a1', '2026-10-01T10:00:00Z')], prs: [pr(1, 'open')] };
  const github = fakeGitHub(state);
  const posted: string[][] = [];
  const warnings: string[] = [];
  let time = 0;
  const check = createWebhookCheck({
    repo, github, log: quietLog, graceMs: 20, now: () => time,
    postMissed: async (events) => void posted.push(events.map((e) => e.title)),
    warnAdmins: async (text) => void warnings.push(text),
  });

  await check();
  assert.deepEqual([posted, warnings], [[], []], 'the first import is old history, not something missed');
  await check();
  assert.deepEqual([posted, warnings], [[], []], 'nothing changed, nothing said');

  state.commits.unshift(commit('b2', '2026-10-02T10:00:00Z'));
  await check();
  assert.deepEqual(posted, [['Commit b2']]);
  assert.match(warnings[0], /missed 1 change\.\*\* I got it/);

  time += 3_600_000;
  state.commits.unshift(commit('c3', '2026-10-03T10:00:00Z'));
  await check();
  assert.deepEqual([posted.length, warnings.length], [2, 1], 'an hour later the change is posted without a second warning');

  time += 86_400_000;
  state.commits.unshift(commit('d4', '2026-10-04T10:00:00Z'));
  await check();
  assert.equal(warnings.length, 2, 'still broken the next day, so it warns again');

  // This delivery is only slow: it arrives while the check is waiting
  state.commits.unshift(commit('e5', '2026-10-05T10:00:00Z'));
  const checking = check();
  const late = parseEvent('push', 'late', fx.push)!;
  late.commits = [{ ...late.commits[0], sha: 'e5' }];
  setTimeout(() => repo.save(late), 5);
  await checking;
  assert.deepEqual([posted.length, warnings.length], [3, 2]);
});

test('a failing GitHub does not stop the checks', async () => {
  const check = createWebhookCheck({
    repo: new EventRepository(openDatabase(':memory:')), log: { ...quietLog, warn: () => {} },
    github: { fullName: 'a/b', defaultBranch: async () => { throw new Error('GitHub is down'); },
      listCommits: async () => [], listPullRequests: async () => [] } as unknown as GitHubClient,
    postMissed: async () => assert.fail(), warnAdmins: async () => assert.fail(),
  });
  await check();
});

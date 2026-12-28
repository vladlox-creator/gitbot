import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openDatabase } from '../src/db/database.ts';
import { EventRepository } from '../src/db/eventRepository.ts';
import { syncHistory } from '../src/github/backfill.ts';
import type { GitHubClient } from '../src/github/client.ts';
import { log } from '../src/logger.ts';

const quietLog = { ...log, info: () => {} };
const commit = (sha: string, date: string) => ({
  sha, html_url: `https://github.com/c/${sha}`, author: { login: 'alex' },
  commit: { message: `Commit ${sha}`, author: { name: 'Alex', date } },
});
const pr = (number: number, state: 'open' | 'closed', mergedAt: string | null = null) => ({
  number, title: `PR ${number}`, state, html_url: `https://github.com/p/${number}`, user: { login: 'sam' },
  base: { ref: 'main' }, created_at: '2026-10-01T00:00:00Z', merged_at: mergedAt, closed_at: mergedAt,
});

/** A fake GitHub whose commits and PRs the test changes between "restarts". */
function fakeGitHub(state: { commits: ReturnType<typeof commit>[]; prs: ReturnType<typeof pr>[] }) {
  return {
    fullName: 'example-org/example-repo',
    defaultBranch: async () => 'main',
    listCommits: async () => state.commits,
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

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openDatabase } from '../src/db/database.ts';
import { EventRepository } from '../src/db/eventRepository.ts';
import { buildDigest } from '../src/digest/buildDigest.ts';
import { parseEvent } from '../src/github/eventParser.ts';
import * as fx from './fixtures.ts';

function seeded() {
  const repo = new EventRepository(openDatabase(':memory:'));
  repo.save(parseEvent('push', 'p1', fx.push)!);
  repo.save(parseEvent('pull_request', 'pr1', fx.pullRequest('opened'))!);
  repo.save(parseEvent('pull_request', 'pr2', fx.pullRequest('closed', true))!);
  repo.save(parseEvent('issues', 'i1', fx.issue('opened'))!);
  repo.save(parseEvent('release', 'r1', fx.release)!);
  return repo;
}

test('redelivered webhooks are stored once', () => {
  const repo = new EventRepository(openDatabase(':memory:'));
  assert.equal(repo.save(parseEvent('push', 'same', fx.push)!), true);
  assert.equal(repo.hasBackfilled(), false, 'webhook events alone do not count as a backfill');
  assert.equal(repo.save(parseEvent('push', 'same', fx.push)!), false);
  assert.equal(repo.recent(10).length, 1);
  assert.equal(repo.commits({ limit: 10 }).length, 2);

  assert.deepEqual(repo.eventFiles('same')?.added, ['apps/mobile/app.js'], 'push files are kept for the button');
  repo.setFiles('same', { added: [], modified: ['x'], removed: [] });
  assert.deepEqual(repo.eventFiles('same')?.modified, ['x']);
  assert.equal(repo.eventFiles('missing'), null);

  const full = repo.fullEvent('same')!;
  assert.equal(full.title, '2 commits to main', 'See more rebuilds the event from its stored payload');
  assert.deepEqual(full.files?.modified, ['x'], 'with the latest stored files');
  assert.equal(repo.fullEvent('missing'), null);
});

test('history, commit filters and PR timeline', () => {
  const repo = seeded();
  assert.equal(repo.recent(10).length, 5);
  assert.deepEqual(repo.recent(10, 'pull_request').map((e) => e.action), ['merged', 'opened']);
  assert.deepEqual(repo.commits({ author: 'ALEX', limit: 10 }).map((c) => c.sha), ['aaaaaaa1111'], 'author match ignores case');
  assert.equal(repo.commits({ branch: 'dev', limit: 10 }).length, 0);

  const found = repo.pullRequest(42)!;
  assert.equal(found.pr.state, 'merged');
  assert.deepEqual(found.timeline.map((e) => e.action), ['opened', 'merged']);
  assert.equal(repo.pullRequest(999), null);

  assert.equal(repo.since('2026-10-27T11:00:00.000Z').length, 2, 'only the issue and the release are that recent');
});

test('projects, search, open PRs and contributors', () => {
  const repo = seeded();
  const since = '2026-10-20T00:00:00.000Z';
  assert.deepEqual(repo.commits({ project: 'Mobile app', limit: 10 }).map((c) => c.sha), ['bbbbbbb2222', 'aaaaaaa1111']);
  assert.deepEqual(repo.commits({ project: 'Other files', limit: 10 }).map((c) => c.projects), [['Mobile app', 'Other files']]);

  const summary = repo.projects(since);
  assert.deepEqual(summary.map((s) => [s.project, s.totalCommits, s.lastAuthor]), [['Mobile app', 2, 'sam'], ['Other files', 1, 'alex']]);

  assert.deepEqual(repo.search('typo').commits.map((c) => c.sha), ['bbbbbbb2222']);
  assert.equal(repo.search('garage').prs[0].number, 42);
  assert.equal(repo.search('100%').commits.length, 0, '% is matched literally');

  const open = new EventRepository(openDatabase(':memory:'));
  open.save(parseEvent('pull_request', 'x', fx.pullRequest('opened'))!);
  assert.deepEqual(open.openPullRequests().map((pr) => pr.number), [42]);
  assert.equal(repo.openPullRequests().length, 0, 'merged PRs are not open');

  const alex = repo.contributor('ALEX', since);
  assert.deepEqual({ ...alex, lastActive: undefined }, {
    commits: 1, openedPrs: 0, mergedPrs: 0, lastActive: undefined,
    projects: [{ project: 'Mobile app', commits: 1 }, { project: 'Other files', commits: 1 }],
  });
  assert.equal(repo.contributor('sam', since).mergedPrs, 1);
});

test('stats and digest', () => {
  const repo = seeded();
  const stats = repo.stats('2026-10-20T00:00:00.000Z');
  assert.deepEqual(
    { ...stats, topContributors: undefined },
    {
      commits: 2, openedPrs: 1, mergedPrs: 1, openedIssues: 1, closedIssues: 0, releases: 1, topContributors: undefined,
      projects: [{ project: 'Mobile app', commits: 2 }, { project: 'Other files', commits: 1 }],
    },
  );
  assert.equal(stats.topContributors.length, 2);

  const weekly = buildDigest(repo, 'weekly', Date.parse('2026-10-28T09:00:00Z'));
  assert.equal(weekly?.data.title, 'Weekly digest: last 7 days');
  assert.equal(buildDigest(repo, 'daily', Date.parse('2026-12-01T09:00:00Z')), null, 'quiet periods are skipped');
});

test('reviews appear in the PR timeline and can be opened from their button', () => {
  const repo = new EventRepository(openDatabase(':memory:'));
  repo.save(parseEvent('pull_request', 'o', fx.pullRequest('opened'))!);
  repo.save(parseEvent('pull_request_review', 'r', fx.review('approved'))!);
  repo.save(parseEvent('pull_request', 'm', fx.pullRequest('closed', true))!);
  const { pr, timeline } = repo.pullRequest(42)!;
  assert.deepEqual(timeline.map((e) => e.action).sort(), ['approved', 'merged', 'opened']);
  assert.equal(pr.additions, 120);
  assert.equal(repo.fullEvent('r')?.body, 'Looks good');
});

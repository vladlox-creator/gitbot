import { setTimeout as sleep } from 'node:timers/promises';
import type { EventRepository } from '../db/eventRepository.ts';
import type { Logger } from '../logger.ts';
import { projectsOf } from '../projects.ts';
import type { GitHubClient } from './client.ts';
import { iso, pullRequestRecord, type FileChanges, type GitEvent } from './eventParser.ts';

const PARALLEL_REQUESTS = 8;
/** Look back a bit further than the newest stored commit, in case commits arrived out of order. */
const CATCH_UP_OVERLAP_MS = 2 * 86_400_000;

/** Runs fn over items, a few at a time, so a long history doesn't fire hundreds of requests at once. */
async function mapLimited<T, R>(items: T[], fn: (item: T) => Promise<R>): Promise<R[]> {
  const results: R[] = [];
  for (let i = 0; i < items.length; i += PARALLEL_REQUESTS) {
    results.push(...(await Promise.all(items.slice(i, i + PARALLEL_REQUESTS).map(fn))));
  }
  return results;
}

/**
 * Brings the stored history up to date with GitHub. Runs at every start, and when the webhook misses something:
 * - first run (nothing imported yet): imports all past commits on the default branch and all PRs;
 * - later runs: adds only commits and PR changes that happened while the bot was offline.
 * Each commit becomes a one-commit push event (with its files, to know which projects it touched);
 * each PR gets an "opened" and, once finished, a "merged"/"closed" event.
 */
export async function syncHistory(
  repo: EventRepository,
  github: GitHubClient,
  log: Logger,
): Promise<{ firstRun: boolean; added: GitEvent[] }> {
  const firstRun = !repo.hasBackfilled();
  log.info(firstRun ? `Importing history for ${github.fullName}…` : `Checking ${github.fullName} for missed changes…`);
  const events = await findMissing(repo, github);
  const added = events.filter((e) => repo.save(e)).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  log.info(`History sync done: ${added.length} new events`);
  return { firstRun, added };
}

/**
 * Finds changes GitHub has but its webhook never delivered, and stores them. A change that is missing at first gets
 * graceMs to arrive, because a delivery can simply be late.
 */
export async function recoverMissed(repo: EventRepository, github: GitHubClient, log: Logger, graceMs = 5 * 60_000): Promise<GitEvent[]> {
  // The import at start failed, for example because GitHub was down: try it again. Old history is not news.
  if (!repo.hasBackfilled()) {
    await syncHistory(repo, github, log);
    return [];
  }
  if (!(await findMissing(repo, github)).length) return [];
  await sleep(graceMs, undefined, { ref: false });
  return (await syncHistory(repo, github, log)).added;
}

/** Commits and PR changes on GitHub that are not in the history yet. Saves nothing. */
async function findMissing(repo: EventRepository, github: GitHubClient): Promise<GitEvent[]> {
  const firstRun = !repo.hasBackfilled();
  const latest = repo.latestCommitAt();
  // A commit made on a computer whose clock runs ahead has a date in the future; counting from it would skip real ones
  const since = !firstRun && latest ? new Date(Math.min(Date.parse(latest), Date.now()) - CATCH_UP_OVERLAP_MS).toISOString() : undefined;

  const [branch, commits] = await Promise.all([github.defaultBranch(), github.listCommits(since)]);
  const newCommits = commits.filter((c) => !repo.hasCommit(c.sha));
  const commitFiles = await mapLimited(newCommits, (c) => github.commitFiles(c.sha));
  // Last, because loading files takes a while: a PR merged meanwhile would look reopened next to an old list
  const prs = await github.listPullRequests();

  const events: GitEvent[] = [];
  newCommits.forEach((c, i) => {
    if (repo.hasCommit(c.sha)) return; // its webhook arrived while the files were loading
    const files: FileChanges = commitFiles[i];
    const paths = [...files.added, ...files.modified, ...files.removed];
    const author = c.author?.login ?? c.commit.author?.name ?? 'unknown';
    const committedAt = iso(c.commit.author?.date);
    events.push({
      key: `backfill:commit:${c.sha}`,
      type: 'push',
      action: 'backfill',
      author,
      branch,
      title: c.commit.message.split('\n')[0],
      url: c.html_url,
      number: null,
      createdAt: committedAt,
      commits: [{
        sha: c.sha, message: c.commit.message, author, branch, url: c.html_url,
        filesChanged: paths.length, committedAt, projects: projectsOf(paths),
      }],
      pullRequest: null,
      files,
      body: null,
      raw: null,
    });
  });

  for (const raw of prs) {
    const pr = pullRequestRecord(raw);
    const stored = repo.pullRequestState(pr.number);
    if (stored === pr.state) continue; // nothing new since the bot last saw it
    const base = { type: 'pull_request' as const, author: pr.author, branch: raw.base.ref, title: `#${pr.number} ${pr.title}`,
      url: pr.url, number: pr.number, commits: [], pullRequest: pr, files: null, body: null, raw: null };
    if (!stored) events.push({ ...base, key: `backfill:pr:${pr.number}:opened`, action: 'opened', createdAt: pr.createdAt });
    const finishedAt = pr.mergedAt ?? pr.closedAt;
    // These keys hold the time, because a PR can be closed and reopened more than once
    if (stored && !finishedAt) {
      const reopenedAt = iso(raw.updated_at);
      events.push({ ...base, key: `backfill:pr:${pr.number}:reopened:${reopenedAt}`, action: 'reopened', createdAt: reopenedAt });
    } else if (finishedAt) {
      const action = pr.mergedAt ? 'merged' : 'closed';
      events.push({ ...base, key: `backfill:pr:${pr.number}:${action}:${finishedAt}`, action, createdAt: finishedAt });
    }
  }

  return events;
}

import { projectsOf } from '../projects.ts';

export const EVENT_TYPES = ['push', 'pull_request', 'pull_request_review', 'workflow_run', 'issues', 'release', 'create', 'delete'] as const;
export type EventType = (typeof EVENT_TYPES)[number];

export interface CommitRecord {
  sha: string;
  message: string;
  author: string;
  branch: string;
  url: string;
  filesChanged: number | null;
  committedAt: string;
  /** Projects this commit touched (see src/projects.ts). */
  projects: string[];
}

export interface PullRequestRecord {
  number: number;
  title: string;
  state: 'open' | 'closed' | 'merged';
  author: string;
  url: string;
  createdAt: string;
  mergedAt: string | null;
  closedAt: string | null;
  additions: number | null;
  deletions: number | null;
  changedFiles: number | null;
  /** Only on fresh webhook events; not stored. */
  headBranch?: string;
}

export interface FileChanges {
  added: string[];
  modified: string[];
  removed: string[];
}

/** The standard record every GitHub event is turned into. */
export interface GitEvent {
  /** Unique per event; a redelivered webhook has the same key, so it is stored once. */
  key: string;
  type: EventType;
  action: string | null;
  author: string;
  branch: string | null;
  title: string;
  url: string;
  number: number | null;
  createdAt: string;
  commits: CommitRecord[];
  pullRequest: PullRequestRecord | null;
  /** Net file changes of a push. */
  files: FileChanges | null;
  /** PR, issue or release description. */
  body: string | null;
  raw: unknown;
}

// Webhook bodies are only parsed after the signature check, so they come from GitHub.
type Payload = Record<string, any>;

/** Normalises any GitHub timestamp to UTC ISO, so stored dates sort as strings. */
export const iso = (value: string | null | undefined): string => new Date(value ?? Date.now()).toISOString();

export function pullRequestRecord(pr: Payload): PullRequestRecord {
  return {
    number: pr.number,
    title: pr.title,
    state: pr.merged_at ? 'merged' : pr.state,
    author: pr.user?.login ?? 'unknown',
    url: pr.html_url,
    createdAt: iso(pr.created_at),
    mergedAt: pr.merged_at ? iso(pr.merged_at) : null,
    closedAt: pr.closed_at ? iso(pr.closed_at) : null,
    additions: pr.additions ?? null,
    deletions: pr.deletions ?? null,
    changedFiles: pr.changed_files ?? null,
    headBranch: pr.head?.ref,
  };
}

/** Net effect of a push: a file added and then edited counts as added, added and then removed disappears. */
export function collectFiles(commits: Payload[]): FileChanges {
  const state = new Map<string, keyof FileChanges>();
  for (const c of commits) {
    for (const f of c.added ?? []) state.set(f, state.get(f) === 'removed' ? 'modified' : 'added');
    for (const f of c.modified ?? []) if (state.get(f) !== 'added') state.set(f, 'modified');
    for (const f of c.removed ?? []) {
      if (state.get(f) === 'added') state.delete(f);
      else state.set(f, 'removed');
    }
  }
  const files: FileChanges = { added: [], modified: [], removed: [] };
  for (const [file, kind] of state) files[kind].push(file);
  return files;
}

/** How a GitHub Actions run can end badly. "cancelled" is left out: someone did that on purpose. */
const FAILED_RUNS = ['failure', 'timed_out', 'startup_failure'];

/** Returns null for events and actions the bot does not track. */
export function parseEvent(name: string, deliveryId: string, payload: Payload): GitEvent | null {
  const base = {
    key: deliveryId, author: payload.sender?.login ?? 'unknown', commits: [], pullRequest: null, files: null, body: null, raw: payload,
  };

  switch (name) {
    case 'push': {
      if (payload.deleted || !payload.ref?.startsWith('refs/heads/') || !payload.commits?.length) return null;
      const branch = payload.ref.slice('refs/heads/'.length);
      const commits: CommitRecord[] = payload.commits.map((c: Payload) => ({
        sha: c.id,
        message: c.message,
        author: c.author?.username ?? c.author?.name ?? 'unknown',
        branch,
        url: c.url,
        filesChanged: (c.added?.length ?? 0) + (c.removed?.length ?? 0) + (c.modified?.length ?? 0),
        committedAt: iso(c.timestamp),
        projects: projectsOf([...(c.added ?? []), ...(c.modified ?? []), ...(c.removed ?? [])]),
      }));
      const n = commits.length;
      return {
        ...base,
        type: 'push',
        action: null,
        branch,
        title: `${n} commit${n === 1 ? '' : 's'} to ${branch}`,
        url: payload.compare,
        number: null,
        createdAt: iso(payload.head_commit?.timestamp),
        commits,
        files: collectFiles(payload.commits),
      };
    }

    case 'pull_request': {
      const pr = payload.pull_request;
      const action = payload.action === 'closed' && pr.merged ? 'merged' : payload.action;
      if (!['opened', 'closed', 'reopened', 'merged', 'ready_for_review'].includes(action)) return null;
      const at = { opened: pr.created_at, merged: pr.merged_at, closed: pr.closed_at }[action as string] ?? pr.updated_at;
      return {
        ...base,
        type: 'pull_request',
        action,
        branch: pr.base?.ref ?? null,
        title: `#${pr.number} ${pr.title}${action === 'opened' && pr.draft ? ' (draft)' : ''}`,
        url: pr.html_url,
        number: pr.number,
        createdAt: iso(at),
        pullRequest: pullRequestRecord(pr),
        body: pr.body || null,
      };
    }

    case 'pull_request_review': {
      // Plain comments are left out, or a busy review would flood the feed
      const { review, pull_request: pr } = payload;
      if (payload.action !== 'submitted' || !['approved', 'changes_requested'].includes(review.state)) return null;
      return {
        ...base,
        type: 'pull_request_review',
        action: review.state,
        branch: pr.base?.ref ?? null,
        title: `#${pr.number} ${pr.title}`,
        url: review.html_url,
        number: pr.number,
        createdAt: iso(review.submitted_at),
        body: review.body || null,
      };
    }

    case 'workflow_run': {
      const run = payload.workflow_run;
      if (payload.action !== 'completed' || !FAILED_RUNS.includes(run.conclusion)) return null;
      return {
        ...base,
        type: 'workflow_run',
        action: 'failed',
        branch: run.head_branch ?? null,
        title: `${run.name} on ${run.head_branch}`,
        url: run.html_url,
        number: null,
        createdAt: iso(run.updated_at),
        body: run.display_title || null,
      };
    }

    case 'issues': {
      if (!['opened', 'closed', 'reopened'].includes(payload.action)) return null;
      const issue = payload.issue;
      return {
        ...base,
        type: 'issues',
        action: payload.action,
        branch: null,
        title: `#${issue.number} ${issue.title}`,
        url: issue.html_url,
        number: issue.number,
        createdAt: iso(payload.action === 'closed' ? issue.closed_at : issue.updated_at),
        body: payload.action === 'opened' ? issue.body || null : null,
      };
    }

    case 'release': {
      if (payload.action !== 'published') return null;
      const release = payload.release;
      return {
        ...base,
        type: 'release',
        action: 'published',
        branch: release.target_commitish ?? null,
        title: release.name || release.tag_name,
        url: release.html_url,
        number: null,
        createdAt: iso(release.published_at),
        body: release.body || null,
      };
    }

    case 'create':
    case 'delete': {
      const kind = payload.ref_type === 'tag' ? 'Tag' : 'Branch';
      const repoUrl = payload.repository?.html_url ?? '';
      return {
        ...base,
        type: name,
        action: payload.ref_type,
        branch: payload.ref_type === 'branch' ? payload.ref : null,
        title: `${kind} ${payload.ref} ${name === 'create' ? 'created' : 'deleted'}`,
        url: name === 'create' ? `${repoUrl}/tree/${payload.ref}` : repoUrl,
        number: null,
        createdAt: iso(null),
      };
    }

    default:
      return null;
  }
}

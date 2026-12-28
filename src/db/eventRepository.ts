import type { DatabaseSync } from 'node:sqlite';
import { parseEvent, type CommitRecord, type EventType, type FileChanges, type GitEvent, type PullRequestRecord } from '../github/eventParser.ts';

export type StoredEvent = Pick<GitEvent, 'type' | 'action' | 'author' | 'branch' | 'title' | 'url' | 'number' | 'createdAt'>;

export interface ProjectCount {
  project: string;
  commits: number;
}

export interface Stats {
  commits: number;
  openedPrs: number;
  mergedPrs: number;
  openedIssues: number;
  closedIssues: number;
  releases: number;
  topContributors: { author: string; commits: number }[];
  projects: ProjectCount[];
}

export interface ProjectSummary {
  project: string;
  totalCommits: number;
  recentCommits: number;
  lastChange: string;
  lastAuthor: string;
}

export interface ContributorStats {
  commits: number;
  openedPrs: number;
  mergedPrs: number;
  lastActive: string | null;
  projects: ProjectCount[];
}

const EVENT_COLUMNS = 'type, action, author, branch, title, url, number, created_at AS createdAt';
const COMMIT_COLUMNS = `sha, message, author, branch, url, files_changed AS filesChanged, committed_at AS committedAt,
  (SELECT group_concat(project, '|') FROM commit_projects WHERE commit_projects.sha = commits.sha) AS projects`;
const PR_COLUMNS = `number, title, state, author, url, created_at AS createdAt, merged_at AS mergedAt,
  closed_at AS closedAt, additions, deletions, changed_files AS changedFiles`;

type CommitRow = Omit<CommitRecord, 'projects'> & { projects: string | null };
const toCommit = (row: CommitRow): CommitRecord => ({ ...row, projects: row.projects ? row.projects.split('|').sort() : [] });
/** For LIKE: matches the text anywhere, treating % and _ literally. */
const likePattern = (text: string) => `%${text.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;

/** Saves events and answers every history question the bot asks. */
export class EventRepository {
  readonly db: DatabaseSync;

  constructor(db: DatabaseSync) {
    this.db = db;
  }

  /** Returns false when the event was already stored (e.g. a redelivered webhook). */
  save(event: GitEvent): boolean {
    this.db.exec('BEGIN');
    try {
      const { changes } = this.db
        .prepare(
          `INSERT OR IGNORE INTO events (key, type, action, author, branch, title, url, number, created_at, raw, files)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(event.key, event.type, event.action, event.author, event.branch, event.title, event.url,
          event.number, event.createdAt, JSON.stringify(event.raw), event.files && JSON.stringify(event.files));
      if (changes === 0) {
        this.db.exec('ROLLBACK');
        return false;
      }

      const insertCommit = this.db.prepare(
        `INSERT OR IGNORE INTO commits (sha, message, author, branch, url, files_changed, committed_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      );
      const insertProject = this.db.prepare('INSERT OR IGNORE INTO commit_projects (sha, project) VALUES (?, ?)');
      for (const c of event.commits) {
        insertCommit.run(c.sha, c.message, c.author, c.branch, c.url, c.filesChanged, c.committedAt);
        for (const project of c.projects) insertProject.run(c.sha, project);
      }

      const pr = event.pullRequest;
      if (pr) {
        this.db
          .prepare(
            `INSERT INTO pull_requests (number, title, state, author, url, created_at, merged_at, closed_at,
               additions, deletions, changed_files)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
             ON CONFLICT (number) DO UPDATE SET title = excluded.title, state = excluded.state,
               merged_at = excluded.merged_at, closed_at = excluded.closed_at,
               additions = coalesce(excluded.additions, additions),
               deletions = coalesce(excluded.deletions, deletions),
               changed_files = coalesce(excluded.changed_files, changed_files)`,
          )
          .run(pr.number, pr.title, pr.state, pr.author, pr.url, pr.createdAt, pr.mergedAt, pr.closedAt,
            pr.additions, pr.deletions, pr.changedFiles);
      }
      this.db.exec('COMMIT');
      return true;
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }
  }

  /** For PRs, whose files are fetched from the API after the event is stored. */
  setFiles(key: string, files: FileChanges) {
    this.db.prepare('UPDATE events SET files = ? WHERE key = ?').run(JSON.stringify(files), key);
  }

  /** Rebuilds a stored webhook event from its payload, for the See more button. Null for unknown or backfilled events. */
  fullEvent(key: string): GitEvent | null {
    const row = this.db.prepare('SELECT type, raw, files FROM events WHERE key = ?').get(key) as
      { type: string; raw: string | null; files: string | null } | undefined;
    const payload = row?.raw ? JSON.parse(row.raw) : null;
    const event = payload && parseEvent(row!.type, key, payload);
    if (!event) return null;
    if (row!.files) event.files = JSON.parse(row!.files);
    return event;
  }

  eventFiles(key: string): FileChanges | null {
    const row = this.db.prepare('SELECT files FROM events WHERE key = ?').get(key) as { files: string | null } | undefined;
    return row?.files ? JSON.parse(row.files) : null;
  }

  hasCommit(sha: string): boolean {
    return !!this.db.prepare('SELECT 1 FROM commits WHERE sha = ?').get(sha);
  }

  latestCommitAt(): string | null {
    return (this.db.prepare('SELECT max(committed_at) AS at FROM commits').get() as { at: string | null }).at;
  }

  pullRequestState(number: number): PullRequestRecord['state'] | null {
    const row = this.db.prepare('SELECT state FROM pull_requests WHERE number = ?').get(number) as { state: PullRequestRecord['state'] } | undefined;
    return row?.state ?? null;
  }

  hasBackfilled(): boolean {
    return !!this.db.prepare(`SELECT 1 FROM events WHERE key LIKE 'backfill:%' LIMIT 1`).get();
  }

  recent(limit: number, type?: EventType): StoredEvent[] {
    return this.db
      .prepare(`SELECT ${EVENT_COLUMNS} FROM events WHERE ($type IS NULL OR type = $type)
                ORDER BY created_at DESC, id DESC LIMIT $limit`)
      .all({ type: type ?? null, limit }) as unknown as StoredEvent[];
  }

  since(sinceIso: string, limit = 500): StoredEvent[] {
    return this.db
      .prepare(`SELECT ${EVENT_COLUMNS} FROM events WHERE created_at >= ? ORDER BY created_at DESC, id DESC LIMIT ?`)
      .all(sinceIso, limit) as unknown as StoredEvent[];
  }

  commits({ author, branch, project, limit }: { author?: string; branch?: string; project?: string; limit: number }): CommitRecord[] {
    const rows = this.db
      .prepare(`SELECT ${COMMIT_COLUMNS} FROM commits
                WHERE ($author IS NULL OR author = $author COLLATE NOCASE)
                  AND ($branch IS NULL OR branch = $branch)
                  AND ($project IS NULL OR sha IN (SELECT sha FROM commit_projects WHERE project = $project))
                ORDER BY committed_at DESC LIMIT $limit`)
      .all({ author: author ?? null, branch: branch ?? null, project: project ?? null, limit }) as unknown as CommitRow[];
    return rows.map(toCommit);
  }

  pullRequest(number: number): { pr: PullRequestRecord; timeline: StoredEvent[] } | null {
    const pr = this.db.prepare(`SELECT ${PR_COLUMNS} FROM pull_requests WHERE number = ?`).get(number);
    if (!pr) return null;
    const timeline = this.db
      .prepare(`SELECT ${EVENT_COLUMNS} FROM events WHERE type = 'pull_request' AND number = ? ORDER BY created_at, id`)
      .all(number) as unknown as StoredEvent[];
    return { pr: pr as unknown as PullRequestRecord, timeline };
  }

  openPullRequests(): PullRequestRecord[] {
    return this.db
      .prepare(`SELECT ${PR_COLUMNS} FROM pull_requests WHERE state = 'open' ORDER BY created_at DESC`)
      .all() as unknown as PullRequestRecord[];
  }

  /** Commit messages and PR titles containing the text, newest first. */
  search(text: string, limit = 100): { commits: CommitRecord[]; prs: PullRequestRecord[] } {
    const pattern = likePattern(text);
    const commits = this.db
      .prepare(`SELECT ${COMMIT_COLUMNS} FROM commits WHERE message LIKE ? ESCAPE '\\' ORDER BY committed_at DESC LIMIT ?`)
      .all(pattern, limit) as unknown as CommitRow[];
    const prs = this.db
      .prepare(`SELECT ${PR_COLUMNS} FROM pull_requests WHERE title LIKE ? ESCAPE '\\' ORDER BY created_at DESC LIMIT ?`)
      .all(pattern, limit) as unknown as PullRequestRecord[];
    return { commits: commits.map(toCommit), prs };
  }

  /** Every project with its all-time and recent commit counts, most recently changed first. */
  projects(sinceIso: string): ProjectSummary[] {
    return this.db
      .prepare(`SELECT p.project, count(*) AS totalCommits, sum(c.committed_at >= ?) AS recentCommits,
                  max(c.committed_at) AS lastChange,
                  (SELECT c2.author FROM commits c2 JOIN commit_projects p2 USING (sha)
                   WHERE p2.project = p.project ORDER BY c2.committed_at DESC LIMIT 1) AS lastAuthor
                FROM commit_projects p JOIN commits c USING (sha)
                GROUP BY p.project ORDER BY lastChange DESC`)
      .all(sinceIso) as unknown as ProjectSummary[];
  }

  private projectCounts(sinceIso: string, author: string | null): ProjectCount[] {
    return this.db
      .prepare(`SELECT p.project, count(*) AS commits FROM commit_projects p JOIN commits c USING (sha)
                WHERE c.committed_at >= $since AND ($author IS NULL OR c.author = $author COLLATE NOCASE)
                GROUP BY p.project ORDER BY commits DESC, p.project LIMIT 5`)
      .all({ since: sinceIso, author })
      .map((row) => ({ project: String(row.project), commits: Number(row.commits) }));
  }

  stats(sinceIso: string): Stats {
    const count = (sql: string) => (this.db.prepare(sql).get(sinceIso) as { n: number }).n;
    const eventCount = (type: string, action: string) =>
      count(`SELECT count(*) AS n FROM events WHERE type = '${type}' AND action = '${action}' AND created_at >= ?`);
    return {
      commits: count('SELECT count(*) AS n FROM commits WHERE committed_at >= ?'),
      openedPrs: count('SELECT count(*) AS n FROM pull_requests WHERE created_at >= ?'),
      mergedPrs: count('SELECT count(*) AS n FROM pull_requests WHERE merged_at >= ?'),
      openedIssues: eventCount('issues', 'opened'),
      closedIssues: eventCount('issues', 'closed'),
      releases: eventCount('release', 'published'),
      topContributors: this.db
        .prepare(`SELECT author, count(*) AS commits FROM commits WHERE committed_at >= ?
                  GROUP BY author ORDER BY commits DESC, author LIMIT 5`)
        .all(sinceIso) as unknown as Stats['topContributors'],
      projects: this.projectCounts(sinceIso, null),
    };
  }

  contributor(author: string, sinceIso: string): ContributorStats {
    const one = (sql: string) => this.db.prepare(sql).get({ author, since: sinceIso }) as Record<string, any>;
    const commits = one(`SELECT count(*) AS n, max(committed_at) AS last FROM commits
                         WHERE author = $author COLLATE NOCASE AND committed_at >= $since`);
    const prs = one(`SELECT sum(created_at >= $since) AS opened, sum(merged_at >= $since) AS merged FROM pull_requests
                     WHERE author = $author COLLATE NOCASE`);
    return {
      commits: commits.n,
      openedPrs: prs.opened ?? 0,
      mergedPrs: prs.merged ?? 0,
      lastActive: commits.last,
      projects: this.projectCounts(sinceIso, author),
    };
  }
}

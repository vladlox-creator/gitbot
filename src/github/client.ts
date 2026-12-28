import { Octokit } from '@octokit/rest';
import type { FileChanges } from './eventParser.ts';

/** GitHub's file status → our three buckets. A rename counts as a modification. */
function toFileChanges(files: { filename: string; status: string }[]): FileChanges {
  const changes: FileChanges = { added: [], modified: [], removed: [] };
  for (const f of files) {
    const kind = f.status === 'added' ? 'added' : f.status === 'removed' ? 'removed' : 'modified';
    changes[kind].push(f.filename);
  }
  return changes;
}

/** Read-only GitHub API access for the one tracked repository. A token is optional for public repos. */
export function createGitHubClient(fullName: string, token?: string) {
  const [owner, repo] = fullName.split('/');
  const octokit = new Octokit({ auth: token, userAgent: 'gitbot' });
  return {
    fullName,
    defaultBranch: async () => (await octokit.rest.repos.get({ owner, repo })).data.default_branch,
    /** Commits on the default branch, optionally only those since an ISO date. */
    listCommits: (since?: string) => octokit.paginate(octokit.rest.repos.listCommits, { owner, repo, since, per_page: 100 }),
    listPullRequests: () => octokit.paginate(octokit.rest.pulls.list, { owner, repo, state: 'all', per_page: 100 }),
    commitFiles: async (sha: string) =>
      toFileChanges((await octokit.rest.repos.getCommit({ owner, repo, ref: sha })).data.files ?? []),
    /** When the token stops working, from the header GitHub adds to every response. Null if it never expires. */
    tokenExpiry: async () => {
      const { headers } = await octokit.request('GET /rate_limit');
      const value = headers['github-authentication-token-expiration'] as string | undefined; // "2026-11-28 09:00:00 UTC"
      return value ? new Date(value.replace(' UTC', 'Z').replace(' ', 'T')) : null;
    },
    pullRequestFiles: async (number: number) =>
      toFileChanges(await octokit.paginate(octokit.rest.pulls.listFiles, { owner, repo, pull_number: number, per_page: 100 })),
  };
}

export type GitHubClient = ReturnType<typeof createGitHubClient>;

// Minimal GitHub webhook payloads: only the fields the bot reads.
const repository = { html_url: 'https://github.com/example-org/example-repo' };
const sender = { login: 'alex' };

export const push = {
  ref: 'refs/heads/main',
  deleted: false,
  compare: 'https://github.com/example-org/example-repo/compare/a...b',
  head_commit: { timestamp: '2026-10-27T10:00:00+01:00' },
  commits: [
    { id: 'aaaaaaa1111', message: 'Add hero section\n\nDetails', url: 'https://github.com/c/aaa', timestamp: '2026-10-27T09:00:00+01:00',
      author: { name: 'Alex', username: 'alex' }, added: ['apps/mobile/app.js'], removed: [], modified: ['index.html', 'apps/mobile/style.css'] },
    { id: 'bbbbbbb2222', message: 'Fix typo', url: 'https://github.com/c/bbb', timestamp: '2026-10-27T10:00:00+01:00',
      author: { name: 'Sam', username: 'sam' }, added: [], removed: [], modified: ['apps/mobile/app.js'] },
  ],
  repository,
  sender,
};

export const pullRequest = (action: string, merged = false) => ({
  action,
  pull_request: {
    number: 42, title: 'Garage site', state: action === 'opened' ? 'open' : 'closed', merged,
    html_url: 'https://github.com/example-org/example-repo/pull/42', user: { login: 'sam' },
    base: { ref: 'main' }, head: { ref: 'feature-garage' }, body: 'Adds the garage page.', created_at: '2026-10-26T08:00:00Z', updated_at: '2026-10-27T08:00:00Z',
    merged_at: merged ? '2026-10-27T08:00:00Z' : null, closed_at: action === 'closed' ? '2026-10-27T08:00:00Z' : null,
    additions: 120, deletions: 7, changed_files: 4,
  },
  repository,
  sender,
});

export const issue = (action: string) => ({
  action,
  issue: { number: 7, title: 'Broken link', html_url: 'https://github.com/x/issues/7',
    updated_at: '2026-10-27T12:00:00Z', closed_at: action === 'closed' ? '2026-10-27T12:00:00Z' : null },
  repository,
  sender,
});

export const release = {
  action: 'published',
  release: { name: 'v1.0', tag_name: 'v1.0', html_url: 'https://github.com/x/releases/v1.0',
    target_commitish: 'main', published_at: '2026-10-27T13:00:00Z' },
  repository,
  sender,
};

export const createBranch = { ref: 'feature-bot', ref_type: 'branch', repository, sender };

export const review = (state: string, action = 'submitted') => ({
  action,
  review: { state, body: 'Looks good', html_url: 'https://github.com/x/pull/42#pullrequestreview-1', submitted_at: '2026-10-27T07:00:00Z' },
  pull_request: { number: 42, title: 'Garage site', base: { ref: 'main' } },
  repository,
  sender: { login: 'reviewer' },
});

export const workflowRun = (conclusion: string | null, action = 'completed') => ({
  action,
  workflow_run: { name: 'Tests', head_branch: 'feature-garage', conclusion, display_title: 'Add the garage page',
    html_url: 'https://github.com/x/actions/runs/1', updated_at: '2026-10-27T07:30:00Z' },
  repository,
  sender: { login: 'starter' },
});

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { eventEmbed, feedMessage, fileListLines, filesButton, summaryLine } from '../src/discord/embeds.ts';
import { collectFiles, parseEvent } from '../src/github/eventParser.ts';
import { projectOf, shortPath } from '../src/projects.ts';
import * as fx from './fixtures.ts';

test('push becomes one event with its commits', () => {
  const e = parseEvent('push', 'd1', fx.push)!;
  assert.equal(e.type, 'push');
  assert.equal(e.branch, 'main');
  assert.equal(e.title, '2 commits to main');
  assert.equal(e.key, 'd1');
  assert.equal(e.createdAt, '2026-10-27T09:00:00.000Z', 'timestamps are normalised to UTC');
  assert.deepEqual(e.commits.map((c) => [c.sha, c.author, c.filesChanged]), [['aaaaaaa1111', 'alex', 3], ['bbbbbbb2222', 'sam', 1]]);
});

test('push files are the net change across its commits', () => {
  assert.deepEqual(parseEvent('push', 'd', fx.push)!.files, {
    added: ['apps/mobile/app.js'], modified: ['index.html', 'apps/mobile/style.css'], removed: [],
  });
  assert.deepEqual(
    collectFiles([{ added: ['tmp.txt', 'x'] }, { removed: ['tmp.txt', 'old'] }, { added: ['old'] }]),
    { added: ['x'], modified: ['old'], removed: [] },
    'added-then-removed vanishes, removed-then-added is a modification',
  );
});

test('projects: paths map to project names', () => {
  assert.equal(projectOf('apps/mobile/app.js'), 'Mobile app');
  assert.equal(projectOf('apps/web/src/main.js'), 'Web app');
  assert.equal(projectOf('docs/setup.md'), 'Docs');
  assert.equal(projectOf('.github/workflows/ci.yml'), 'CI');
  assert.equal(projectOf('index.html'), 'Other files');
  assert.equal(shortPath('apps/mobile/app.js'), 'app.js');
  assert.equal(shortPath('index.html'), 'index.html');
  assert.deepEqual(parseEvent('push', 'd', fx.push)!.commits.map((c) => c.projects), [['Mobile app', 'Other files'], ['Mobile app']]);
});

test('feed embed says what happened and which projects changed', () => {
  const event = parseEvent('push', 'd1', fx.push)!;
  const push = eventEmbed(event).toJSON();
  assert.equal(push.author?.name, '📦 Pushed by alex');
  assert.match(
    push.description!,
    /^🗂️ \*\*Mobile app\*\* — 2 files \(1 added, 1 modified\)\n🗂️ \*\*Other files\*\* — 1 file \(1 modified\)/,
    'one line per project, biggest first',
  );
  assert.doesNotMatch(push.description!, /app\.js/, 'file names stay behind the button');
  assert.equal(push.fields, undefined);

  const button = filesButton(event)[0].toJSON().components[0] as { custom_id: string; label: string };
  assert.deepEqual([button.custom_id, button.label], ['files:d1', 'Show 3 files']);
  assert.deepEqual(fileListLines(event.files!), [
    '🗂️ **Mobile app** — 2 files (1 added, 1 modified)', '🟢 `app.js`', '🟡 `style.css`',
    '🗂️ **Other files** — 1 file (1 modified)', '🟡 `index.html`',
  ]);
  assert.deepEqual(filesButton(parseEvent('release', 'r', fx.release)!), [], 'no button without files');
});

test('feed message is one line with See more and Show files buttons', () => {
  const [text, buttons, spacer] = feedMessage(parseEvent('push', 'd1', fx.push)!).components.map((c) => c.toJSON());
  assert.equal(
    (text as { content: string }).content,
    '📦 Pushed by **alex** to `main`: [Fix typo](https://github.com/example-org/example-repo/compare/a...b)' +
      ' (+1 more commit) · 🗂️ Mobile app, Other files',
  );
  const ids = (buttons as { components: { custom_id: string }[] }).components.map((b) => b.custom_id);
  assert.deepEqual(ids, ['more:d1', 'files:d1']);
  assert.deepEqual(
    [(spacer as { divider: boolean }).divider, (spacer as { spacing: number }).spacing],
    [false, 2],
    'an invisible large gap after the buttons',
  );

  const merged = parseEvent('pull_request', 'p', fx.pullRequest('closed', true))!;
  merged.files = { added: [], modified: ['docs/setup.md'], removed: [] };
  assert.equal(
    summaryLine(merged),
    '🟣 PR merged by **alex**: [#42 Garage site](https://github.com/example-org/example-repo/pull/42)' +
      ' · `feature-garage` → `main` · 🗂️ Docs',
  );
  assert.equal(
    summaryLine(parseEvent('create', 'c', fx.createBranch)!),
    '🌿 Branch created by **alex**: [`feature-bot`](https://github.com/example-org/example-repo/tree/feature-bot)',
  );
  const release = feedMessage(parseEvent('release', 'r', fx.release)!);
  assert.equal((release.components[1].toJSON() as { components: unknown[] }).components.length, 1, 'See more only, no files');

  const pr = eventEmbed(parseEvent('pull_request', 'd', fx.pullRequest('closed', true))!).toJSON();
  assert.equal(pr.author?.name, '🟣 PR merged by alex');
  assert.match(pr.description!, /`feature-garage` → `main`/);
  assert.match(pr.description!, /Adds the garage page/);
});

test('push without commits, branch deletes and tag pushes are ignored', () => {
  assert.equal(parseEvent('push', 'd', { ...fx.push, commits: [] }), null);
  assert.equal(parseEvent('push', 'd', { ...fx.push, deleted: true }), null);
  assert.equal(parseEvent('push', 'd', { ...fx.push, ref: 'refs/tags/v1' }), null);
});

test('pull_request: opened, merged, closed without merge, ignored actions', () => {
  const opened = parseEvent('pull_request', 'd', fx.pullRequest('opened'))!;
  assert.equal(opened.action, 'opened');
  assert.equal(opened.pullRequest!.state, 'open');
  assert.equal(opened.number, 42);

  const merged = parseEvent('pull_request', 'd', fx.pullRequest('closed', true))!;
  assert.equal(merged.action, 'merged');
  assert.equal(merged.pullRequest!.state, 'merged');
  assert.equal(merged.pullRequest!.additions, 120);

  assert.equal(parseEvent('pull_request', 'd', fx.pullRequest('closed'))!.action, 'closed');
  assert.equal(parseEvent('pull_request', 'd', fx.pullRequest('labeled')), null);
});

test('issues, release, create and unknown events', () => {
  assert.equal(parseEvent('issues', 'd', fx.issue('opened'))!.title, '#7 Broken link');
  assert.equal(parseEvent('issues', 'd', fx.issue('labeled')), null);
  assert.equal(parseEvent('release', 'd', fx.release)!.title, 'v1.0');
  assert.equal(parseEvent('release', 'd', { ...fx.release, action: 'created' }), null);

  const branch = parseEvent('create', 'd', fx.createBranch)!;
  assert.equal(branch.title, 'Branch feature-bot created');
  assert.equal(branch.url, 'https://github.com/example-org/example-repo/tree/feature-bot');
  assert.equal(parseEvent('delete', 'd', fx.createBranch)!.title, 'Branch feature-bot deleted');

  assert.equal(parseEvent('star', 'd', {}), null);
});

test('titles are shown as typed, so they cannot break the link or the formatting', () => {
  const issue = fx.issue('opened');
  issue.issue.title = '[bug] *all* rows_with_names](https://evil.example)';
  assert.match(
    summaryLine(parseEvent('issues', 'i', issue)!),
    /\[#7 \\\[bug\\\] \\\*all\\\* rows\\_with\\_names\\\]\(https:\/\/evil\.example\)\]\(https:\/\/github\.com/,
  );
});

test('reviews: approvals and change requests are followed, plain comments are not', () => {
  const approved = parseEvent('pull_request_review', 'r', fx.review('approved'))!;
  assert.equal(summaryLine(approved), '👍 PR approved by **reviewer**: [#42 Garage site](https://github.com/x/pull/42#pullrequestreview-1)');
  assert.equal(approved.pullRequest, null, 'a review must not replace what is stored about the PR');
  assert.equal(parseEvent('pull_request_review', 'r', fx.review('changes_requested'))!.action, 'changes_requested');
  assert.equal(parseEvent('pull_request_review', 'r', fx.review('commented')), null);
  assert.equal(parseEvent('pull_request_review', 'r', fx.review('approved', 'dismissed')), null);
});

test('failed checks are followed; passing, cancelled and unfinished ones are not', () => {
  const failed = parseEvent('workflow_run', 'w', fx.workflowRun('failure'))!;
  assert.equal(summaryLine(failed), '❌ Check failed, started by **starter**: [Tests on feature-garage](https://github.com/x/actions/runs/1)');
  assert.ok(parseEvent('workflow_run', 'w', fx.workflowRun('timed_out')));
  assert.equal(parseEvent('workflow_run', 'w', fx.workflowRun('success')), null);
  assert.equal(parseEvent('workflow_run', 'w', fx.workflowRun('cancelled')), null);
  assert.equal(parseEvent('workflow_run', 'w', fx.workflowRun(null, 'requested')), null);
});

test('drafts say so, and say when they are ready', () => {
  const draft = fx.pullRequest('opened');
  Object.assign(draft.pull_request, { draft: true });
  assert.equal(parseEvent('pull_request', 'd', draft)!.title, '#42 Garage site (draft)');
  const ready = { ...draft, action: 'ready_for_review' };
  assert.match(summaryLine(parseEvent('pull_request', 'd', ready)!), /^🟢 PR ready for review by \*\*\w+\*\*: \[#42 Garage site\]/);
});

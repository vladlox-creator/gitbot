import {
  ActionRowBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder, escapeMarkdown, MessageFlags, SeparatorBuilder, SeparatorSpacingSize, TextDisplayBuilder,
} from 'discord.js';
import type { ProjectCount, Stats, StoredEvent } from '../db/eventRepository.ts';
import type { CommitRecord, FileChanges, GitEvent } from '../github/eventParser.ts';
import { groupByProject, shortPath } from '../projects.ts';

const COLORS: Record<string, number> = {
  push: 0x2f81f7,
  'pull_request:opened': 0x3fb950,
  'pull_request:reopened': 0x3fb950,
  'pull_request:ready_for_review': 0x3fb950,
  'pull_request:merged': 0xa371f7,
  'pull_request:closed': 0xf85149,
  'pull_request_review:approved': 0x3fb950,
  'pull_request_review:changes_requested': 0xd29922,
  workflow_run: 0xf85149,
  'issues:opened': 0x3fb950,
  'issues:reopened': 0x3fb950,
  'issues:closed': 0x8b949e,
  release: 0xd29922,
};
const DEFAULT_COLOR = 0x8b949e;

/** Plain-language name for each kind of event, keyed by "type:action" with "type" as fallback. */
const LABELS: Record<string, string> = {
  push: '📦 Pushed',
  'push:backfill': '📦 Commit',
  'pull_request:opened': '🟢 PR opened',
  'pull_request:reopened': '🟢 PR reopened',
  'pull_request:ready_for_review': '🟢 PR ready for review',
  'pull_request:merged': '🟣 PR merged',
  'pull_request:closed': '🔴 PR closed',
  'pull_request_review:approved': '👍 PR approved',
  'pull_request_review:changes_requested': '✏️ Changes requested',
  workflow_run: '❌ Check failed',
  'issues:opened': '🐛 Issue opened',
  'issues:reopened': '🐛 Issue reopened',
  'issues:closed': '✅ Issue closed',
  release: '🚀 Release',
  'create:branch': '🌿 Branch created',
  'create:tag': '🏷️ Tag created',
  'delete:branch': '🗑️ Branch deleted',
  'delete:tag': '🗑️ Tag deleted',
};

const MAX_COMMITS_SHOWN = 10;
const MAX_PROJECT_LINES = 8;
const FILE_MARKS: [keyof FileChanges, string][] = [['added', '🟢'], ['modified', '🟡'], ['removed', '🔴']];

type Kind = Pick<GitEvent, 'type' | 'action'>;
export const colorFor = (e: Kind) => COLORS[`${e.type}:${e.action}`] ?? COLORS[e.type] ?? DEFAULT_COLOR;
export const labelFor = (e: Kind) => LABELS[`${e.type}:${e.action}`] ?? LABELS[e.type] ?? e.type;

/** A failed check was only started by someone; "by" would blame them for the failure. */
const by = (e: Kind) => (e.type === 'workflow_run' ? ', started by' : ' by');

const truncate = (text: string, max: number) => (text.length > max ? `${text.slice(0, max - 1)}…` : text);
const firstLine = (text: string) => text.split('\n')[0];
/** Text from GitHub, shortened and shown exactly as typed: *stars* and [brackets] would otherwise break the link around it. */
export const plainText = (text: string, max = 100) => escapeMarkdown(truncate(firstLine(text), max)).replace(/[[\]]/g, '\\$&');
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;
/** Discord timestamp markup: renders in each viewer's own timezone. */
export const discordTime = (isoDate: string, style: 'd' | 'f' | 'R' = 'd') => `<t:${Math.floor(Date.parse(isoDate) / 1000)}:${style}>`;
const isLogin = (name: string) => /^[A-Za-z0-9-]+(\[bot\])?$/.test(name);

const fileCount = (f: FileChanges) => f.added.length + f.modified.length + f.removed.length;

/** "🗂️ **Mobile app** — 3 files (1 added, 2 modified)": one line per project; the files themselves are behind a button. */
function projectLine(project: string, files: FileChanges): string {
  const counts = FILE_MARKS.filter(([kind]) => files[kind].length).map(([kind]) => `${files[kind].length} ${kind}`).join(', ');
  return `🗂️ **${project}** — ${plural(fileCount(files), 'file')} (${counts})`;
}

/** Every file, grouped under its project, for the "Show files" button. */
export function fileListLines(files: FileChanges): string[] {
  return groupByProject(files).flatMap(([project, group]) => [
    projectLine(project, group),
    ...FILE_MARKS.flatMap(([kind, mark]) => group[kind].map((f) => `${mark} \`${shortPath(f)}\``)),
  ]);
}

export const FILES_BUTTON_PREFIX = 'files:';
export const MORE_BUTTON_PREFIX = 'more:';
const MAX_PROJECTS_IN_LINE = 4;

const button = (id: string, label: string, emoji: string) =>
  new ButtonBuilder().setCustomId(id).setLabel(label).setEmoji(emoji).setStyle(ButtonStyle.Secondary);
const showFilesButton = (event: GitEvent) =>
  event.files && fileCount(event.files)
    ? [button(`${FILES_BUTTON_PREFIX}${event.key}`, `Show ${plural(fileCount(event.files), 'file')}`, '📄')]
    : [];

/** A "Show files" button for the See more view; the click is handled in client.ts. */
export function filesButton(event: GitEvent): ActionRowBuilder<ButtonBuilder>[] {
  const buttons = showFilesButton(event);
  return buttons.length ? [new ActionRowBuilder<ButtonBuilder>().addComponents(buttons)] : [];
}

/**
 * The one line posted to the feed: what happened, by whom, and which projects changed.
 * "📦 Pushed by **alex** to `main`: [Add booking page](…) (+1 more commit) · 🗂️ Mobile app, Other files"
 */
export function summaryLine(event: GitEvent): string {
  const latest = event.commits.at(-1);
  const headline =
    latest ? plainText(latest.message)
    : event.type === 'create' || event.type === 'delete' ? `\`${(event.raw as { ref?: string } | null)?.ref ?? event.title}\``
    : plainText(event.title);
  const parts = [`${labelFor(event)}${by(event)} **${plainText(event.author)}**${latest ? ` to \`${event.branch}\`` : ''}: [${headline}](${event.url})`];
  if (event.commits.length > 1) parts[0] += ` (+${plural(event.commits.length - 1, 'more commit')})`;

  const pr = event.pullRequest;
  if (pr?.headBranch && event.branch) parts.push(`\`${pr.headBranch}\` → \`${event.branch}\``);
  const projects = event.files ? groupByProject(event.files).map(([project]) => project) : [];
  if (projects.length) {
    const extra = projects.length - MAX_PROJECTS_IN_LINE;
    parts.push(`🗂️ ${projects.slice(0, MAX_PROJECTS_IN_LINE).join(', ')}${extra > 0 ? ` +${extra}` : ''}`);
  }
  return truncate(parts.join(' · '), 2000);
}

/**
 * The feed message: one summary line, See more (full details) and, when files changed, Show files.
 * Uses Discord's component layout so an invisible separator can sit *below* the buttons: Discord packs consecutive
 * messages from one sender tightly, and plain message text always renders above its buttons.
 */
export function feedMessage(event: GitEvent) {
  return {
    components: [
      new TextDisplayBuilder().setContent(summaryLine(event)),
      new ActionRowBuilder<ButtonBuilder>().addComponents(
        button(`${MORE_BUTTON_PREFIX}${event.key}`, 'See more', 'ℹ️'),
        ...showFilesButton(event),
      ),
      new SeparatorBuilder().setDivider(false).setSpacing(SeparatorSpacingSize.Large),
    ],
    flags: MessageFlags.IsComponentsV2,
  } as const;
}

const MAX_CATCH_UP_LINES = 15;

/** One line per change the live feed missed, oldest first. */
export function catchUpMessage(events: StoredEvent[], reason = 'While gitbot was offline') {
  const lines = events.slice(-MAX_CATCH_UP_LINES).map(eventLine);
  const hidden = events.length - lines.length;
  return {
    content: truncate(
      [
        `📬 **${reason}: ${plural(events.length, 'change')}**`,
        ...(hidden > 0 ? [`…${hidden} earlier, see \`/changes\``] : []),
        ...lines,
      ].join('\n'),
      2000,
    ),
    flags: MessageFlags.SuppressEmbeds,
  } as const;
}

/** Full details of one event, shown by the See more button. */
export function eventEmbed(event: GitEvent): EmbedBuilder {
  const embed = new EmbedBuilder()
    .setColor(colorFor(event))
    .setTitle(truncate(event.title, 256))
    .setURL(event.url || null)
    .setAuthor({
      name: `${labelFor(event)}${by(event)} ${event.author}`,
      iconURL: isLogin(event.author) ? `https://github.com/${event.author}.png?size=64` : undefined,
      url: isLogin(event.author) ? `https://github.com/${event.author}` : undefined,
    })
    .setTimestamp(new Date(event.createdAt));

  const groups = event.files ? groupByProject(event.files) : [];
  const description: string[] = [];
  if (groups.length) {
    const lines = groups.slice(0, MAX_PROJECT_LINES).map(([project, files]) => projectLine(project, files));
    if (groups.length > MAX_PROJECT_LINES) lines.push(`…and ${plural(groups.length - MAX_PROJECT_LINES, 'more project')}`);
    description.push(lines.join('\n'));
  }
  const pr = event.pullRequest;
  if (pr?.headBranch && event.branch) description.push(`\`${pr.headBranch}\` → \`${event.branch}\``);
  if (event.body) description.push(truncate(event.body.trim(), 400));
  if (event.commits.length) {
    const shown = event.commits.slice(-MAX_COMMITS_SHOWN).map(commitLine);
    const hidden = event.commits.length - shown.length;
    description.push([...shown, ...(hidden > 0 ? [`…and ${hidden} earlier`] : [])].join('\n'));
  }
  if (description.length) embed.setDescription(truncate(description.join('\n\n'), 4096));


  if (pr && pr.additions !== null) {
    embed.addFields(
      { name: 'Lines', value: `+${pr.additions} / -${pr.deletions}`, inline: true },
      { name: 'Files', value: String(pr.changedFiles ?? '?'), inline: true },
    );
  }
  return embed;
}

export function commitLine(c: CommitRecord): string {
  const files = c.filesChanged ? ` · ${plural(c.filesChanged, 'file')}` : '';
  const projects = c.projects.length ? ` · ${c.projects.join(', ')}` : '';
  return `[\`${c.sha.slice(0, 7)}\`](${c.url}) ${plainText(c.message, 80)} — ${plainText(c.author)}${files}${projects}`;
}

/** One line in /history and /changes. */
export function eventLine(e: StoredEvent): string {
  return `${discordTime(e.createdAt)} ${labelFor(e)}: [${plainText(e.title, 90)}](${e.url}) — ${plainText(e.author)}`;
}

/** Summary card used by /stats and the digest. */
export function statsEmbed(title: string, stats: Stats): EmbedBuilder {
  const contributors = stats.topContributors.map((c, i) => `${i + 1}. ${c.author} — ${plural(c.commits, 'commit')}`).join('\n');
  return new EmbedBuilder()
    .setColor(DEFAULT_COLOR)
    .setTitle(title)
    .addFields(
      { name: '📦 Commits', value: String(stats.commits), inline: true },
      { name: '🟢 PRs opened', value: String(stats.openedPrs), inline: true },
      { name: '🟣 PRs merged', value: String(stats.mergedPrs), inline: true },
      { name: '🐛 Issues opened', value: String(stats.openedIssues), inline: true },
      { name: '✅ Issues closed', value: String(stats.closedIssues), inline: true },
      { name: '🚀 Releases', value: String(stats.releases), inline: true },
      { name: '🏆 Top contributors', value: contributors || 'Nobody yet', inline: true },
      { name: '🗂️ Most changed projects', value: projectList(stats.projects), inline: true },
    );
}

export const projectList = (projects: ProjectCount[]) =>
  projects.map((p) => `${p.project} — ${plural(p.commits, 'commit')}`).join('\n') || 'None';

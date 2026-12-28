import { SlashCommandBuilder, type ChatInputCommandInteraction } from 'discord.js';
import type { EventRepository } from '../../db/eventRepository.ts';
import { commitLine, discordTime, labelFor, plainText } from '../embeds.ts';
import { replyPaginated } from '../paginate.ts';

export const data = new SlashCommandBuilder()
  .setName('search')
  .setDescription('Find commits and pull requests by text')
  .addStringOption((o) => o.setName('text').setDescription('Words to look for, e.g. "booking" or "fix"').setRequired(true).setMinLength(2).setMaxLength(100));

export async function execute(interaction: ChatInputCommandInteraction, repo: EventRepository) {
  const text = interaction.options.getString('text', true);
  const { commits, prs } = repo.search(text);
  const prLines = prs.map((pr) => {
    const label = labelFor({ type: 'pull_request', action: pr.state === 'open' ? 'opened' : pr.state });
    return `${discordTime(pr.createdAt)} ${label}: [#${pr.number} ${plainText(pr.title)}](${pr.url}) — ${plainText(pr.author)}`;
  });
  const commitLines = commits.map((c) => `${discordTime(c.committedAt)} ${commitLine(c)}`);
  await replyPaginated(interaction, `🔎 "${text}": ${prs.length} PRs, ${commits.length} commits`, [...prLines, ...commitLines]);
}

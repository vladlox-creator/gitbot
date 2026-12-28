import { SlashCommandBuilder, type ChatInputCommandInteraction } from 'discord.js';
import type { EventRepository } from '../../db/eventRepository.ts';
import { discordTime, plainText } from '../embeds.ts';
import { replyPaginated } from '../paginate.ts';

export const data = new SlashCommandBuilder()
  .setName('prs')
  .setDescription('Pull requests that are still open and waiting for review or merge');

export async function execute(interaction: ChatInputCommandInteraction, repo: EventRepository) {
  const lines = repo.openPullRequests().map(
    (pr) => `🟢 [#${pr.number} ${plainText(pr.title)}](${pr.url}) — ${plainText(pr.author)} · opened ${discordTime(pr.createdAt, 'R')}`,
  );
  await replyPaginated(interaction, '🟢 Open pull requests', lines);
}

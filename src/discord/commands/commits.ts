import { SlashCommandBuilder, type ChatInputCommandInteraction } from 'discord.js';
import type { EventRepository } from '../../db/eventRepository.ts';
import { commitLine, discordTime } from '../embeds.ts';
import { replyPaginated } from '../paginate.ts';

export const data = new SlashCommandBuilder()
  .setName('commits')
  .setDescription('Commits, filtered by author or branch')
  .addStringOption((o) => o.setName('author').setDescription('GitHub username').setMaxLength(39))
  .addStringOption((o) => o.setName('branch').setDescription('Branch name, e.g. main').setMaxLength(100))
  .addIntegerOption((o) => o.setName('limit').setDescription('How many commits (default 50)').setMinValue(1).setMaxValue(200));

export async function execute(interaction: ChatInputCommandInteraction, repo: EventRepository) {
  const author = interaction.options.getString('author') ?? undefined;
  const branch = interaction.options.getString('branch') ?? undefined;
  const commits = repo.commits({ author, branch, limit: interaction.options.getInteger('limit') ?? 50 });
  const filters = [author && `by ${author}`, branch && `on ${branch}`].filter(Boolean).join(' ');
  await replyPaginated(
    interaction,
    `Commits ${filters}`.trim(),
    commits.map((c) => `${discordTime(c.committedAt)} ${commitLine(c)}`),
  );
}

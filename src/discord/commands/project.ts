import { SlashCommandBuilder, type ChatInputCommandInteraction } from 'discord.js';
import type { EventRepository } from '../../db/eventRepository.ts';
import { PROJECT_NAMES } from '../../projects.ts';
import { commitLine, discordTime } from '../embeds.ts';
import { replyPaginated } from '../paginate.ts';

export const data = new SlashCommandBuilder()
  .setName('project')
  .setDescription('Recent changes to one project')
  .addStringOption((o) =>
    o.setName('name').setDescription('Which project').setRequired(true)
      .addChoices(...PROJECT_NAMES.map((name) => ({ name, value: name }))),
  )
  .addIntegerOption((o) => o.setName('limit').setDescription('How many commits (default 30)').setMinValue(1).setMaxValue(200));

export async function execute(interaction: ChatInputCommandInteraction, repo: EventRepository) {
  const name = interaction.options.getString('name', true);
  const commits = repo.commits({ project: name, limit: interaction.options.getInteger('limit') ?? 30 });
  await replyPaginated(interaction, `🗂️ Changes to ${name}`, commits.map((c) => `${discordTime(c.committedAt)} ${commitLine(c)}`));
}

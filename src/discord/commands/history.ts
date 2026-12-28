import { SlashCommandBuilder, type ChatInputCommandInteraction } from 'discord.js';
import type { EventRepository } from '../../db/eventRepository.ts';
import type { EventType } from '../../github/eventParser.ts';
import { eventLine } from '../embeds.ts';
import { replyPaginated } from '../paginate.ts';

const TYPE_NAMES: Record<EventType, string> = {
  push: 'Pushes and commits',
  pull_request: 'Pull requests',
  pull_request_review: 'Reviews',
  workflow_run: 'Failed checks',
  issues: 'Issues',
  release: 'Releases',
  create: 'Branches and tags created',
  delete: 'Branches and tags deleted',
};

export const data = new SlashCommandBuilder()
  .setName('history')
  .setDescription('Most recent repository events')
  .addIntegerOption((o) => o.setName('limit').setDescription('How many events (default 20)').setMinValue(1).setMaxValue(200))
  .addStringOption((o) =>
    o.setName('type').setDescription('Only this kind of event')
      .addChoices(...Object.entries(TYPE_NAMES).map(([value, name]) => ({ name, value }))),
  );

export async function execute(interaction: ChatInputCommandInteraction, repo: EventRepository) {
  const limit = interaction.options.getInteger('limit') ?? 20;
  const type = (interaction.options.getString('type') ?? undefined) as EventType | undefined;
  const events = repo.recent(limit, type);
  await replyPaginated(interaction, type ? `Recent: ${TYPE_NAMES[type]}` : 'Recent events', events.map(eventLine));
}

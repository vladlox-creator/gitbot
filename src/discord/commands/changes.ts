import { MessageFlags, SlashCommandBuilder, type ChatInputCommandInteraction } from 'discord.js';
import type { EventRepository } from '../../db/eventRepository.ts';
import { isoSince, parseDuration } from '../../duration.ts';
import { eventLine } from '../embeds.ts';
import { replyPaginated } from '../paginate.ts';

export const data = new SlashCommandBuilder()
  .setName('changes')
  .setDescription('Everything that changed in a time window')
  .addStringOption((o) => o.setName('since').setDescription('Window like 24h, 7d or 2w (default 7d)'));

export async function execute(interaction: ChatInputCommandInteraction, repo: EventRepository) {
  const since = interaction.options.getString('since') ?? '7d';
  const ms = parseDuration(since);
  if (!ms) return interaction.reply({ content: 'Use a window like 24h, 7d or 2w.', flags: MessageFlags.Ephemeral });
  await replyPaginated(interaction, `Changes in the last ${since}`, repo.since(isoSince(ms)).map(eventLine));
}

import { MessageFlags, SlashCommandBuilder, type ChatInputCommandInteraction } from 'discord.js';
import type { EventRepository } from '../../db/eventRepository.ts';
import { isoSince, parseDuration } from '../../duration.ts';
import { statsEmbed } from '../embeds.ts';

export const data = new SlashCommandBuilder()
  .setName('stats')
  .setDescription('Top contributors, commit counts, merged PRs')
  .addStringOption((o) => o.setName('period').setDescription('Window like 7d, 30d or 4w (default 30d)'));

export async function execute(interaction: ChatInputCommandInteraction, repo: EventRepository) {
  const period = interaction.options.getString('period') ?? '30d';
  const ms = parseDuration(period);
  if (!ms) return interaction.reply({ content: 'Use a period like 7d, 30d or 4w.', flags: MessageFlags.Ephemeral });
  await interaction.reply({ embeds: [statsEmbed(`Stats for the last ${period}`, repo.stats(isoSince(ms)))] });
}

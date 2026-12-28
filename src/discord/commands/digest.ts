import { MessageFlags, SlashCommandBuilder, type ChatInputCommandInteraction } from 'discord.js';
import type { EventRepository } from '../../db/eventRepository.ts';
import { buildDigest, type DigestPeriod } from '../../digest/buildDigest.ts';

export const data = new SlashCommandBuilder()
  .setName('digest')
  .setDescription('Preview the daily or weekly summary right now (only you see it)')
  .addStringOption((o) =>
    o.setName('period').setDescription('Which summary (default weekly)')
      .addChoices({ name: 'Weekly (last 7 days)', value: 'weekly' }, { name: 'Daily (last 24 hours)', value: 'daily' }),
  );

export async function execute(interaction: ChatInputCommandInteraction, repo: EventRepository) {
  const period = (interaction.options.getString('period') ?? 'weekly') as DigestPeriod;
  const embed = buildDigest(repo, period);
  await interaction.reply(
    embed
      ? { embeds: [embed], flags: MessageFlags.Ephemeral }
      : { content: `Nothing changed in that period, so the ${period} digest would be skipped.`, flags: MessageFlags.Ephemeral },
  );
}

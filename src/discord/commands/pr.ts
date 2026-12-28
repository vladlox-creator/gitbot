import { EmbedBuilder, SlashCommandBuilder, type ChatInputCommandInteraction } from 'discord.js';
import type { EventRepository } from '../../db/eventRepository.ts';
import { colorFor, discordTime, labelFor } from '../embeds.ts';

export const data = new SlashCommandBuilder()
  .setName('pr')
  .setDescription('Details and timeline of one pull request')
  .addIntegerOption((o) => o.setName('number').setDescription('PR number').setRequired(true).setMinValue(1));

export async function execute(interaction: ChatInputCommandInteraction, repo: EventRepository) {
  const number = interaction.options.getInteger('number', true);
  const found = repo.pullRequest(number);
  if (!found) return interaction.reply({ content: `PR #${number} is not in the history.` });

  const { pr, timeline } = found;
  const embed = new EmbedBuilder()
    .setColor(colorFor({ type: 'pull_request', action: pr.state === 'open' ? 'opened' : pr.state }))
    .setTitle(`#${pr.number} ${pr.title}`.slice(0, 256))
    .setURL(pr.url)
    .addFields(
      { name: 'State', value: pr.state, inline: true },
      { name: 'Author', value: pr.author, inline: true },
      { name: 'Changes', value: pr.additions === null ? 'unknown' : `+${pr.additions} / -${pr.deletions}`, inline: true },
      {
        name: 'Timeline',
        // The newest events: more than about 12 would not fit in Discord's 1024 characters
        value: timeline.slice(-12).map((e) => `${discordTime(e.createdAt, 'f')} ${labelFor(e)} by ${e.author}`).join('\n').slice(0, 1024) || 'No events',
      },
    );
  await interaction.reply({ embeds: [embed] });
}

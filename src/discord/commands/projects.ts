import { EmbedBuilder, SlashCommandBuilder, type ChatInputCommandInteraction } from 'discord.js';
import type { EventRepository } from '../../db/eventRepository.ts';
import { isoSince } from '../../duration.ts';
import { PROJECT_NAMES } from '../../projects.ts';
import { discordTime } from '../embeds.ts';

const RECENT_DAYS = 30;

export const data = new SlashCommandBuilder()
  .setName('projects')
  .setDescription('Every project: when it last changed, by whom, and how active it is');

export async function execute(interaction: ChatInputCommandInteraction, repo: EventRepository) {
  const summaries = new Map(repo.projects(isoSince(RECENT_DAYS * 86_400_000)).map((s) => [s.project, s]));
  const lines = PROJECT_NAMES.map((name) => {
    const s = summaries.get(name);
    if (!s) return `**${name}**\nNo changes recorded yet`;
    return `**${name}**\nLast changed ${discordTime(s.lastChange, 'R')} by ${s.lastAuthor} · ` +
      `${s.recentCommits} commits in ${RECENT_DAYS} days · ${s.totalCommits} total`;
  });
  const embed = new EmbedBuilder()
    .setTitle('🗂️ Projects')
    .setDescription(lines.join('\n\n'))
    .setFooter({ text: 'Use /project to see the changes to one project.' });
  await interaction.reply({ embeds: [embed] });
}

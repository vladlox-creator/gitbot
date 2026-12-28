import { EmbedBuilder, MessageFlags, SlashCommandBuilder, type ChatInputCommandInteraction } from 'discord.js';
import type { EventRepository } from '../../db/eventRepository.ts';
import { isoSince, parseDuration } from '../../duration.ts';
import { discordTime, projectList } from '../embeds.ts';

export const data = new SlashCommandBuilder()
  .setName('contributor')
  .setDescription("One person's activity: commits, PRs and the projects they worked on")
  .addStringOption((o) => o.setName('user').setDescription('GitHub username, e.g. octocat').setRequired(true).setMaxLength(39))
  .addStringOption((o) => o.setName('period').setDescription('Window like 7d, 30d or 4w (default 30d)'));

export async function execute(interaction: ChatInputCommandInteraction, repo: EventRepository) {
  const user = interaction.options.getString('user', true);
  const period = interaction.options.getString('period') ?? '30d';
  const ms = parseDuration(period);
  if (!ms) return interaction.reply({ content: 'Use a period like 7d, 30d or 4w.', flags: MessageFlags.Ephemeral });

  const s = repo.contributor(user, isoSince(ms));
  const embed = new EmbedBuilder()
    .setTitle(`👤 ${user}: last ${period}`)
    .setURL(/^[A-Za-z0-9-]+$/.test(user) ? `https://github.com/${user}` : null)
    .addFields(
      { name: '📦 Commits', value: String(s.commits), inline: true },
      { name: '🟢 PRs opened', value: String(s.openedPrs), inline: true },
      { name: '🟣 PRs merged', value: String(s.mergedPrs), inline: true },
      { name: '🕒 Last commit', value: s.lastActive ? discordTime(s.lastActive, 'R') : 'None in this period' },
      { name: '🗂️ Projects worked on', value: projectList(s.projects) },
    );
  await interaction.reply({ embeds: [embed] });
}

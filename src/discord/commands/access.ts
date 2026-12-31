import { EmbedBuilder, MessageFlags, PermissionFlagsBits, SlashCommandBuilder, type ChatInputCommandInteraction } from 'discord.js';
import { AccessRepository } from '../../db/accessRepository.ts';
import type { EventRepository } from '../../db/eventRepository.ts';
import { isAdmin } from '../access.ts';
import { discordTime } from '../embeds.ts';

export const data = new SlashCommandBuilder()
  .setName('access')
  .setDescription('Admins: manage who besides admins can use the bot')
  // Discord hides the command from everyone without this permission.
  .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
  .addSubcommand((s) => s.setName('list').setDescription('Approved members and pending requests'))
  .addSubcommand((s) =>
    s.setName('add').setDescription('Give a member access')
      .addUserOption((o) => o.setName('user').setDescription('Member to approve').setRequired(true)),
  )
  .addSubcommand((s) =>
    s.setName('remove').setDescription("Take a member's access away")
      .addUserOption((o) => o.setName('user').setDescription('Member to remove').setRequired(true)),
  )
  .addSubcommand((s) =>
    s.setName('deny').setDescription("Deny a member's pending request, e.g. if its message was deleted")
      .addUserOption((o) => o.setName('user').setDescription('Member whose request to deny').setRequired(true)),
  );

export async function execute(interaction: ChatInputCommandInteraction, repo: EventRepository) {
  const access = new AccessRepository(repo.db);
  const reply = (content: string) => interaction.reply({ content, flags: MessageFlags.Ephemeral });
  // A server can give a command to other roles in its settings, so Discord hiding it is not enough
  if (!isAdmin(interaction)) return reply('Only server admins can manage access.');
  const sub = interaction.options.getSubcommand();

  if (sub === 'add') {
    const user = interaction.options.getUser('user', true);
    access.allow(user.id, user.username, interaction.user.username);
    return reply(`✅ <@${user.id}> can now use gitbot.`);
  }
  if (sub === 'remove') {
    const user = interaction.options.getUser('user', true);
    return reply(access.revoke(user.id)
      ? `🔒 <@${user.id}> can no longer use gitbot.`
      : `<@${user.id}> wasn't on the list. Server admins always have access.`);
  }
  if (sub === 'deny') {
    const user = interaction.options.getUser('user', true);
    return reply(access.removeRequest(user.id)
      ? `✖️ Request from <@${user.id}> denied. Their next command sends a new one.`
      : `<@${user.id}> has no pending request.`);
  }

  const allowed = access.allowed().map((u) => `<@${u.userId}> · approved by ${u.approvedBy} ${discordTime(u.approvedAt, 'R')}`);
  const pending = access.requests().map((r) => `<@${r.userId}> · asked ${discordTime(r.requestedAt, 'R')}`);
  const embed = new EmbedBuilder()
    .setTitle('🔑 gitbot access')
    .setDescription(
      'Server admins always have access. Approve or deny requests with the buttons on each request message, or with ' +
        '`/access add` / `/access deny`. Unanswered requests expire after 7 days.',
    )
    .addFields(
      { name: `Approved members (${allowed.length})`, value: allowed.join('\n').slice(0, 1024) || 'None yet' },
      { name: `Pending requests (${pending.length})`, value: pending.join('\n').slice(0, 1024) || 'None' },
    );
  await interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
}

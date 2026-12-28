import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  EmbedBuilder,
  MessageFlags,
  PermissionFlagsBits,
  type ButtonInteraction,
  type Client,
  type Interaction,
  type RepliableInteraction,
} from 'discord.js';
import type { AccessRepository } from '../db/accessRepository.ts';
import type { Logger } from '../logger.ts';

export const ACCESS_PREFIX = 'access:';
const REQUEST_ID = `${ACCESS_PREFIX}request`;

/** Server admins always may use the bot; everyone else needs to be on the whitelist. */
export function canUseBot(interaction: Interaction, access: AccessRepository): boolean {
  return !!interaction.memberPermissions?.has(PermissionFlagsBits.Administrator) || access.isAllowed(interaction.user.id);
}

const isAdmin = (interaction: Interaction) => !!interaction.memberPermissions?.has(PermissionFlagsBits.Administrator);

/**
 * What a member without access gets instead of the command result: their first try sends a request to the admins;
 * while it waits, further tries only say so. A denied request is removed, so the next try sends a new one.
 */
export async function requestAccess(interaction: RepliableInteraction, access: AccessRepository, adminChannelId: string, log: Logger) {
  const reply = (content: string) => interaction.reply({ content, flags: MessageFlags.Ephemeral });
  const { id, username } = interaction.user;
  if (!access.addRequest(id, username)) {
    return reply('🔒 Your access request is still waiting for an admin. You\'ll get a DM when they decide.');
  }
  const channel = await interaction.client.channels.fetch(adminChannelId);
  if (!channel?.isSendable()) {
    access.removeRequest(id);
    throw new Error(`Admin channel ${adminChannelId} not found or the bot can't post there`);
  }
  await channel.send(requestMessage(id, username));
  log.info(`Access requested by ${username} (${id})`);
  return reply(
    '🔒 gitbot is limited to devs and approved members, so I sent an access request to the admins. ' +
      "You'll get a DM when they decide; until then, you can't send another request.",
  );
}

function requestMessage(userId: string, username: string) {
  return {
    embeds: [
      new EmbedBuilder()
        .setColor(0xd29922)
        .setTitle('🔑 Access request')
        .setDescription(`<@${userId}> (${username}) wants to use gitbot.`)
        .setTimestamp(new Date()),
    ],
    components: [
      new ActionRowBuilder<ButtonBuilder>().addComponents(
        new ButtonBuilder().setCustomId(`${ACCESS_PREFIX}approve:${userId}`).setLabel('Approve').setEmoji('✅').setStyle(ButtonStyle.Success),
        new ButtonBuilder().setCustomId(`${ACCESS_PREFIX}deny:${userId}`).setLabel('Deny').setEmoji('✖️').setStyle(ButtonStyle.Danger),
      ),
    ],
  };
}

/** Tells the member the outcome. DMs can be turned off, so a failure is only logged. */
async function notify(client: Client, userId: string, text: string, log: Logger) {
  await client.users.send(userId, text).catch((err) => log.warn(`Couldn't DM ${userId}: ${err.message}`));
}

/** Handles the Approve / Deny buttons (and the Request access button on older replies). */
export async function handleAccessButton(button: ButtonInteraction, access: AccessRepository, adminChannelId: string, log: Logger) {
  const reply = (content: string) => button.reply({ content, flags: MessageFlags.Ephemeral });

  if (button.customId === REQUEST_ID) {
    if (canUseBot(button, access)) return reply('You already have access. Try your command again.');
    return requestAccess(button, access, adminChannelId, log);
  }

  const [, decision, userId] = button.customId.split(':');
  if (!isAdmin(button)) return reply('Only server admins can approve or deny requests.');
  const request = access.request(userId);
  const admin = button.user.username;
  if (!request) {
    await button.update({ components: [] });
    return button.followUp({ content: 'This request was already handled.', flags: MessageFlags.Ephemeral });
  }

  const approved = decision === 'approve';
  if (approved) access.allow(userId, request.username, admin);
  else access.removeRequest(userId);
  log.info(`Access for ${request.username} ${approved ? 'approved' : 'denied'} by ${admin}`);

  const embed = EmbedBuilder.from(button.message.embeds[0])
    .setColor(approved ? 0x3fb950 : 0xf85149)
    .setFooter({ text: `${approved ? '✅ Approved' : '✖️ Denied'} by ${admin}` });
  await button.update({ embeds: [embed], components: [] });
  await notify(
    button.client,
    userId,
    approved
      ? `✅ You now have access to gitbot in **${button.guild?.name ?? 'the server'}**. Type \`/help\` to see the commands.`
      : `Your request to use gitbot in **${button.guild?.name ?? 'the server'}** was declined.`,
    log,
  );
}

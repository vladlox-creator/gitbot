import {
  Client, Events, GatewayIntentBits, MessageFlags, type ButtonInteraction, type MessageCreateOptions,
} from 'discord.js';
import { AccessRepository } from '../db/accessRepository.ts';
import type { EventRepository } from '../db/eventRepository.ts';
import type { Logger } from '../logger.ts';
import { ACCESS_PREFIX, canUseBot, handleAccessButton, requestAccess } from './access.ts';
import { commands, deployCommands } from './deployCommands.ts';
import { eventEmbed, FILES_BUTTON_PREFIX, fileListLines, filesButton, MORE_BUTTON_PREFIX } from './embeds.ts';
import { replyPaginated } from './paginate.ts';

const gone = { content: 'The details for this change are no longer available.', flags: MessageFlags.Ephemeral } as const;

/** "See more" under a feed message: the full details, visible only to whoever clicked. */
async function showMore(button: ButtonInteraction, repo: EventRepository) {
  const event = repo.fullEvent(button.customId.slice(MORE_BUTTON_PREFIX.length));
  if (!event) return button.reply(gone);
  await button.reply({ embeds: [eventEmbed(event)], components: filesButton(event), flags: MessageFlags.Ephemeral });
}

/** "Show files": the full file list, visible only to whoever clicked. */
async function showFiles(button: ButtonInteraction, repo: EventRepository) {
  const key = button.customId.slice(FILES_BUTTON_PREFIX.length);
  const files = repo.eventFiles(key);
  if (!files) return button.reply(gone);
  const title = repo.fullEvent(key)?.title ?? 'Changed files';
  await replyPaginated(button, `📄 ${title}`, fileListLines(files), { ephemeral: true });
}

interface DiscordOptions {
  token: string;
  guildId: string;
  /** Where access requests are posted for admins. */
  adminChannelId: string;
}

/** Logs in, registers slash commands and answers them. Resolves once the bot is online. */
export async function startDiscord({ token, guildId, adminChannelId }: DiscordOptions, repo: EventRepository, log: Logger): Promise<Client<true>> {
  const client = new Client({
    intents: [GatewayIntentBits.Guilds],
    // Commit messages and titles are other people's text: "@everyone" in one must not ping the server
    allowedMentions: { parse: [] },
  });
  const access = new AccessRepository(repo.db);

  client.on(Events.InteractionCreate, async (interaction) => {
    const id = interaction.isButton() ? interaction.customId : '';
    const name = interaction.isChatInputCommand() ? `/${interaction.commandName}`
      : id.startsWith(MORE_BUTTON_PREFIX) ? 'See more'
      : id.startsWith(FILES_BUTTON_PREFIX) ? 'Show files'
      : id.startsWith(ACCESS_PREFIX) ? 'Access button' : null;
    if (!name || !interaction.isRepliable()) return;
    try {
      if (interaction.isButton() && id.startsWith(ACCESS_PREFIX)) {
        await handleAccessButton(interaction, access, adminChannelId, log);
      } else if (!canUseBot(interaction, access)) {
        await requestAccess(interaction, access, adminChannelId, log);
      } else if (interaction.isChatInputCommand()) {
        await commands.get(interaction.commandName)?.execute(interaction, repo);
      } else if (interaction.isButton()) {
        await (id.startsWith(MORE_BUTTON_PREFIX) ? showMore(interaction, repo) : showFiles(interaction, repo));
      }
    } catch (err) {
      log.error(`${name} failed`, err);
      const reply = { content: "Sorry, that didn't work. The reason is in the bot's log, so an admin can look it up.", flags: MessageFlags.Ephemeral } as const;
      await (interaction.replied || interaction.deferred ? interaction.followUp(reply) : interaction.reply(reply)).catch(() => {});
    }
  });
  client.on(Events.Error, (err) => log.error('Discord client error', err));

  const ready = new Promise<Client<true>>((resolve) => client.once(Events.ClientReady, resolve));
  await client.login(token);
  const online = await ready;
  await deployCommands(token, online.application.id, guildId);
  log.info(`Discord: logged in as ${online.user.tag}, ${commands.size} slash commands registered`);
  return online;
}

export async function postMessage(client: Client<true>, channelId: string, message: MessageCreateOptions) {
  const channel = await client.channels.fetch(channelId);
  if (!channel?.isSendable()) throw new Error(`Channel ${channelId} not found or the bot can't post there`);
  await channel.send(message);
}

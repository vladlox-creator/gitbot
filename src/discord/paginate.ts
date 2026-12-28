import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ComponentType,
  EmbedBuilder,
  MessageFlags,
  type ButtonInteraction,
  type ChatInputCommandInteraction,
} from 'discord.js';

const PER_PAGE = 10;
const BUTTONS_LIVE_MS = 5 * 60_000;

/**
 * Replies with a list split into pages, with Previous/Next buttons when there is more than one page.
 * With ephemeral, only the person who triggered it sees the reply.
 */
export async function replyPaginated(
  interaction: ChatInputCommandInteraction | ButtonInteraction,
  title: string,
  lines: string[],
  { ephemeral = false } = {},
) {
  const flags = ephemeral ? MessageFlags.Ephemeral : undefined;
  if (!lines.length) return interaction.reply({ content: `${title}: nothing found.`, flags });

  const pages: string[][] = [];
  for (let i = 0; i < lines.length; i += PER_PAGE) pages.push(lines.slice(i, i + PER_PAGE));
  let page = 0;

  const view = () => ({
    embeds: [
      new EmbedBuilder()
        .setTitle(title)
        .setDescription(pages[page].join('\n').slice(0, 4096))
        .setFooter({ text: `Page ${page + 1} of ${pages.length} · ${lines.length} results` }),
    ],
    components:
      pages.length === 1
        ? []
        : [
            new ActionRowBuilder<ButtonBuilder>().addComponents(
              new ButtonBuilder().setCustomId('prev').setLabel('Previous').setStyle(ButtonStyle.Secondary).setDisabled(page === 0),
              new ButtonBuilder().setCustomId('next').setLabel('Next').setStyle(ButtonStyle.Secondary).setDisabled(page === pages.length - 1),
            ),
          ],
  });

  const response = await interaction.reply({ ...view(), withResponse: true, flags });
  const message = response.resource?.message;
  if (pages.length === 1 || !message) return;

  const collector = message.createMessageComponentCollector({ componentType: ComponentType.Button, time: BUTTONS_LIVE_MS });
  collector.on('collect', async (button) => {
    if (button.user.id !== interaction.user.id) {
      await button.reply({ content: 'Only the person who ran the command can turn pages.', flags: MessageFlags.Ephemeral });
      return;
    }
    page = Math.min(pages.length - 1, Math.max(0, page + (button.customId === 'next' ? 1 : -1)));
    await button.update(view());
  });
  collector.on('end', () => {
    interaction.editReply({ components: [] }).catch(() => {}); // message may have been deleted
  });
}

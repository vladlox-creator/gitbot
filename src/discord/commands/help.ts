import { ApplicationCommandOptionType, EmbedBuilder, MessageFlags, SlashCommandBuilder, type ChatInputCommandInteraction } from 'discord.js';

export const data = new SlashCommandBuilder().setName('help').setDescription('List every bot command and its options');

/**
 * Built from the commands registered in this server, so it never goes out of date. Commands the member lacks the
 * permissions for (admin-only ones like /access) are left out, matching what Discord shows them.
 */
export async function execute(interaction: ChatInputCommandInteraction) {
  const registered = await interaction.guild!.commands.fetch();
  const lines = [...registered.values()]
    .filter((c) => !c.defaultMemberPermissions || interaction.memberPermissions?.has(c.defaultMemberPermissions))
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((command) => {
      const usage = command.options.map((o) => ('required' in o && o.required ? `<${o.name}>` : `[${o.name}]`)).join(' ');
      const options = command.options.map((o) => {
        const choices = o.type === ApplicationCommandOptionType.String && 'choices' in o && o.choices?.length
          ? `: ${o.choices.map((c) => c.value).join(', ')}`
          : '';
        return `  • \`${o.name}\`: ${o.description}${choices}`;
      });
      return [`**/${command.name}** ${usage}`.trim(), command.description, ...options].join('\n');
    });

  const embed = new EmbedBuilder()
    .setTitle('Bot commands')
    .setDescription(lines.join('\n\n').slice(0, 4000))
    .setFooter({ text: '<option> is required, [option] is optional. Time windows look like 24h, 7d or 2w.' });
  await interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
}

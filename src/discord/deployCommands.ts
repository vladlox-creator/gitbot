import { REST, Routes, type ChatInputCommandInteraction, type SlashCommandBuilder } from 'discord.js';
import type { EventRepository } from '../db/eventRepository.ts';
import * as access from './commands/access.ts';
import * as changes from './commands/changes.ts';
import * as commits from './commands/commits.ts';
import * as contributor from './commands/contributor.ts';
import * as digest from './commands/digest.ts';
import * as help from './commands/help.ts';
import * as history from './commands/history.ts';
import * as pr from './commands/pr.ts';
import * as project from './commands/project.ts';
import * as projects from './commands/projects.ts';
import * as prs from './commands/prs.ts';
import * as search from './commands/search.ts';
import * as stats from './commands/stats.ts';

export interface Command {
  data: Pick<SlashCommandBuilder, 'name' | 'toJSON'>;
  execute: (interaction: ChatInputCommandInteraction, repo: EventRepository) => Promise<unknown>;
}

export const commands = new Map<string, Command>([projects, project, history, changes, commits, search, prs, pr, contributor, stats, digest, help, access].map((c) => [c.data.name, c]));

/** Registers the slash commands in the one server. Guild commands update instantly, unlike global ones. */
export async function deployCommands(token: string, applicationId: string, guildId: string) {
  const body = [...commands.values()].map((c) => c.data.toJSON());
  await new REST().setToken(token).put(Routes.applicationGuildCommands(applicationId, guildId), { body });
}

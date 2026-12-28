import type { EmbedBuilder } from 'discord.js';
import type { EventRepository } from '../db/eventRepository.ts';
import { isoSince } from '../duration.ts';
import { statsEmbed } from '../discord/embeds.ts';

export type DigestPeriod = 'daily' | 'weekly';
const PERIOD_MS: Record<DigestPeriod, number> = { daily: 86_400_000, weekly: 604_800_000 };

/** The summary for the last day or week, or null when nothing changed (so nothing is posted). */
export function buildDigest(repo: EventRepository, period: DigestPeriod, now = Date.now()): EmbedBuilder | null {
  const stats = repo.stats(isoSince(PERIOD_MS[period], now));
  const { topContributors, projects, ...counts } = stats;
  if (Object.values(counts).every((n) => n === 0)) return null;
  return statsEmbed(period === 'daily' ? 'Daily digest: last 24 hours' : 'Weekly digest: last 7 days', stats);
}

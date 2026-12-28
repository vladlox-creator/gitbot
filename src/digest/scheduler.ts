import { Cron } from 'croner';
import type { EmbedBuilder } from 'discord.js';
import type { Config } from '../config.ts';
import type { EventRepository } from '../db/eventRepository.ts';
import type { Logger } from '../logger.ts';
import { buildDigest, type DigestPeriod } from './buildDigest.ts';

/** Cron patterns per period. With "both", the daily digest skips Monday, when the weekly one goes out. */
export function digestPatterns(schedule: Config['digestSchedule'], time: string): [DigestPeriod, string][] {
  const [hour, minute] = time.split(':').map(Number);
  const at = `${minute} ${hour} * *`;
  return [
    ...(schedule === 'daily' ? [['daily', `${at} *`] as const] : []),
    ...(schedule === 'both' ? [['daily', `${at} 0,2-6`] as const] : []),
    ...(schedule === 'weekly' || schedule === 'both' ? [['weekly', `${at} 1`] as const] : []),
  ].map(([period, pattern]) => [period, pattern]);
}

export function startDigest(config: Config, repo: EventRepository, post: (embed: EmbedBuilder) => Promise<void>, log: Logger): Cron[] {
  return digestPatterns(config.digestSchedule, config.digestTime).map(
    ([period, pattern]) =>
      new Cron(pattern, { timezone: config.timezone, protect: true }, async () => {
        const embed = buildDigest(repo, period);
        if (!embed) return log.info(`No changes, skipping the ${period} digest`);
        await post(embed).catch((err) => log.error(`Posting the ${period} digest failed`, err));
      }),
  );
}

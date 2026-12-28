import { EVENT_TYPES, type EventType } from './github/eventParser.ts';

export interface Config {
  discordToken: string;
  guildId: string;
  feedChannelId: string;
  digestChannelId: string;
  /** Where access requests are posted for admins to approve. */
  adminChannelId: string;
  /** Optional per-event channel, e.g. FEED_ROUTES=release:123,issues:456. */
  feedRoutes: Map<EventType, string>;
  feedEvents: EventType[];
  githubToken: string | undefined;
  githubRepo: string;
  webhookSecret: string;
  port: number;
  databasePath: string;
  digestSchedule: 'daily' | 'weekly' | 'both' | 'off';
  digestTime: string;
  timezone: string;
}

const REQUIRED = ['DISCORD_TOKEN', 'DISCORD_GUILD_ID', 'FEED_CHANNEL_ID', 'GITHUB_WEBHOOK_SECRET', 'GITHUB_REPO'] as const;

function eventType(value: string): EventType {
  if (!(EVENT_TYPES as readonly string[]).includes(value)) {
    throw new Error(`Unknown event "${value}". Use: ${EVENT_TYPES.join(', ')}`);
  }
  return value as EventType;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const missing = REQUIRED.filter((key) => !env[key]);
  if (missing.length) throw new Error(`Missing required settings: ${missing.join(', ')} (see .env.example)`);

  const digestSchedule = env.DIGEST_SCHEDULE || 'weekly';
  if (!['daily', 'weekly', 'both', 'off'].includes(digestSchedule)) {
    throw new Error('DIGEST_SCHEDULE must be daily, weekly, both or off');
  }

  const digestTime = env.DIGEST_TIME || '09:00';
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(digestTime)) throw new Error('DIGEST_TIME must look like 09:00');

  const timezone = env.TIMEZONE || 'Europe/London';
  try {
    new Intl.DateTimeFormat('en', { timeZone: timezone });
  } catch {
    throw new Error(`Unknown TIMEZONE "${timezone}"`);
  }

  const port = Number(env.PORT || 3000);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('PORT must be a number from 1 to 65535');

  const githubRepo = env.GITHUB_REPO!;
  if (!/^[\w.-]+\/[\w.-]+$/.test(githubRepo)) throw new Error('GITHUB_REPO must look like owner/name');

  const list = (value: string) => value.split(',').map((s) => s.trim()).filter(Boolean);
  const feedRoutes = new Map(
    list(env.FEED_ROUTES || '').map((route) => {
      const [type, channel] = route.split(':');
      if (!channel) throw new Error(`FEED_ROUTES entry "${route}" must look like release:123`);
      return [eventType(type), channel] as const;
    }),
  );

  return {
    discordToken: env.DISCORD_TOKEN!,
    guildId: env.DISCORD_GUILD_ID!,
    feedChannelId: env.FEED_CHANNEL_ID!,
    digestChannelId: env.DIGEST_CHANNEL_ID || env.FEED_CHANNEL_ID!,
    adminChannelId: env.ADMIN_CHANNEL_ID || env.FEED_CHANNEL_ID!,
    feedRoutes,
    feedEvents: list(env.FEED_EVENTS || EVENT_TYPES.join(',')).map(eventType),
    githubToken: env.GITHUB_TOKEN || undefined,
    githubRepo,
    webhookSecret: env.GITHUB_WEBHOOK_SECRET!,
    port,
    databasePath: env.DATABASE_PATH || 'data/history.db',
    digestSchedule: digestSchedule as Config['digestSchedule'],
    digestTime,
    timezone,
  };
}

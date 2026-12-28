const LEVELS = ['debug', 'info', 'warn', 'error'] as const;
type Level = (typeof LEVELS)[number];

const minLevel = Math.max(0, LEVELS.indexOf((process.env.LOG_LEVEL ?? 'info') as Level));

function make(level: Level) {
  const write = level === 'debug' ? console.log : console[level];
  return (message: string, ...extra: unknown[]) => {
    if (LEVELS.indexOf(level) >= minLevel) write(new Date().toISOString(), level.toUpperCase(), message, ...extra);
  };
}

export const log = { debug: make('debug'), info: make('info'), warn: make('warn'), error: make('error') };
export type Logger = typeof log;

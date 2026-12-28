const UNIT_MS = { h: 3_600_000, d: 86_400_000, w: 604_800_000 } as const;

/** Parses "24h", "7d" or "2w" into milliseconds. Returns null for anything else. */
export function parseDuration(text: string): number | null {
  const match = /^(\d{1,4})([hdw])$/.exec(text.trim().toLowerCase());
  return match ? Number(match[1]) * UNIT_MS[match[2] as keyof typeof UNIT_MS] : null;
}

export function isoSince(ms: number, now = Date.now()): string {
  return new Date(now - ms).toISOString();
}

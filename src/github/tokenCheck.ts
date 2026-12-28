const DAY_MS = 86_400_000;
/** Days before expiry on which the daily check reminds admins; after expiry it repeats weekly. */
const WARN_ON_DAYS_LEFT = [7, 3, 1];

/** The admin warning for a GitHub token that expires soon or already has; null on days with nothing to say. */
export function tokenWarning(expires: Date | null, now = Date.now()): string | null {
  if (!expires) return null;
  const daysLeft = Math.ceil((expires.getTime() - now) / DAY_MS);
  const remind = daysLeft > 0 ? WARN_ON_DAYS_LEFT.includes(daysLeft) : daysLeft % 7 === 0;
  if (!remind) return null;
  const when = `<t:${Math.floor(expires.getTime() / 1000)}:f>`;
  const fix = 'Create a new fine-grained token (read-only Contents and Pull requests), ' +
    'put it in `GITHUB_TOKEN` in the bot\'s `.env` and restart the bot.';
  return daysLeft <= 0
    ? `🔴 **gitbot's GitHub token expired** (${when}). History catch-up and PR project tags have stopped working. ${fix}`
    : `⚠️ **gitbot's GitHub token expires in ${daysLeft} day${daysLeft === 1 ? '' : 's'}** (${when}). ${fix}`;
}

-- Members (besides server admins) who may use the bot.
CREATE TABLE allowed_users (
  user_id     TEXT PRIMARY KEY,
  username    TEXT NOT NULL,
  approved_by TEXT NOT NULL,
  approved_at TEXT NOT NULL
);

-- Pending "Request access" clicks. A row is removed once an admin approves or denies it.
CREATE TABLE access_requests (
  user_id      TEXT PRIMARY KEY,
  username     TEXT NOT NULL,
  requested_at TEXT NOT NULL
);

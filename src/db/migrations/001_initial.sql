CREATE TABLE events (
  id         INTEGER PRIMARY KEY,
  key        TEXT NOT NULL UNIQUE,
  type       TEXT NOT NULL,
  action     TEXT,
  author     TEXT NOT NULL,
  branch     TEXT,
  title      TEXT NOT NULL,
  url        TEXT NOT NULL,
  number     INTEGER,
  created_at TEXT NOT NULL,
  raw        TEXT
);
CREATE INDEX events_created_at ON events (created_at);
CREATE INDEX events_type_created_at ON events (type, created_at);
CREATE INDEX events_number ON events (type, number);

CREATE TABLE commits (
  sha           TEXT PRIMARY KEY,
  message       TEXT NOT NULL,
  author        TEXT NOT NULL,
  branch        TEXT NOT NULL,
  url           TEXT NOT NULL,
  files_changed INTEGER,
  committed_at  TEXT NOT NULL
);
CREATE INDEX commits_committed_at ON commits (committed_at);

CREATE TABLE pull_requests (
  number        INTEGER PRIMARY KEY,
  title         TEXT NOT NULL,
  state         TEXT NOT NULL,
  author        TEXT NOT NULL,
  url           TEXT NOT NULL,
  created_at    TEXT NOT NULL,
  merged_at     TEXT,
  closed_at     TEXT,
  additions     INTEGER,
  deletions     INTEGER,
  changed_files INTEGER
);

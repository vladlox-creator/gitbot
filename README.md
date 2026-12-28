# Gitbot

[![Tests](https://github.com/vladlox-creator/gitbot/actions/workflows/tests.yml/badge.svg)](https://github.com/vladlox-creator/gitbot/actions/workflows/tests.yml)

A Discord bot that follows a GitHub repository. It posts every change to a channel, keeps a history you can search with slash commands, and sends a weekly summary.

Built by Vladislav with AI assistance. **Node.js, TypeScript, discord.js and SQLite.** My team uses a version of it every day; this is the general version, without our own settings.

## What it looks like

Every change is one line in Discord, with buttons to see more:

> 📦 Pushed by **alex** to `main`: Fix typo (+1 more commit) · 🗂️ Mobile app, Other files
>
> 🟣 PR merged by **alex**: #42 Garage site · `feature-garage` → `main` · 🗂️ Docs
>
> 🐛 Issue opened by **alex**: #7 Broken link
>
> 🚀 Release by **alex**: v1.0

## How it works

```
GitHub ──webhook──▶ check signature ──▶ SQLite history ──▶ Discord feed
                                              │
                       slash commands ◀───────┼───────▶ weekly digest
```

## What it does

- **Live feed:** pushes, PRs (opened / ready for review / merged / closed / reopened), reviews (approved / changes
  requested), failed checks from GitHub Actions, issues, releases, branch and tag create/delete.
  Each message names the **projects** that changed (Mobile app, Web app, …) and lists their files.
- **History:** every event is stored in `data/history.db`. On first run it imports the repo's past commits and PRs.
  Redelivered webhooks are stored only once.
- **Catch-up:** at every start it fetches commits and PR changes made while it was offline and posts a short
  "while gitbot was offline" summary.
- **Quiet webhook warning:** a webhook that stops working makes no noise. Once an hour the bot asks GitHub what changed.
  Anything the webhook never delivered is posted, and the admins are told where to look.
- **Slash commands:** 13 commands for projects, history, search, open PRs, stats and access. See [Commands](#commands).
- **Digest:** weekly on Monday at 09:00 Europe/London by default, including the most changed projects.
  If nothing changed, nothing is posted. `/digest` previews it any time.
- **Maintenance:** daily database backup to `data/backups/` at 03:00 (newest 7 kept), and a warning in the admin
  channel during the last week before the GitHub token expires.

## Run it

Needs **Node.js 22.18+**. Node runs the TypeScript directly, so there's no build step. SQLite is built into Node.

```bash
npm install
cp .env.example .env   # then fill it in, see below
npm start
```

Or with Docker: `docker compose up -d --build` (history is kept in `./data`).

## Setup

1. **Discord bot:** at <https://discord.com/developers/applications> create an app, go to **Bot**, copy the token into
   `DISCORD_TOKEN`. Keep the bot private: set **Installation → Install Link** to *None*, then turn off
   **Bot → Public Bot**. Leave all *Privileged Gateway Intents* off; the bot doesn't need them.
   Under **OAuth2 → URL Generator** tick only `bot` and `applications.commands`, give the bot
   *View Channels*, *Send Messages* and *Embed Links*, then open the URL to invite it to the server.
2. **IDs:** in Discord settings turn on *Developer Mode*. Right-click the server → *Copy Server ID* →
   `DISCORD_GUILD_ID`. Right-click the feed channel → *Copy Channel ID* → `FEED_CHANNEL_ID`.
3. **The repo and a GitHub token:** put `owner/name` in `GITHUB_REPO`. For a private repo, create a
   [fine-grained token](https://github.com/settings/personal-access-tokens/new) with
   **Only select repositories** → your repo, and read-only *Contents* and *Pull requests* → `GITHUB_TOKEN`.
   If an organisation owns the repo, one of its owners may need to approve the token.
4. **Webhook** (needs admin on the repo): put any random string in `GITHUB_WEBHOOK_SECRET`. In the repo, go to
   **Settings → Webhooks → Add webhook**:
   - Payload URL: `https://<your-host>/webhook`
   - Content type: `application/json`
   - Secret: the same string
   - Events: *Let me select* → Pushes, Pull requests, Pull request reviews, Workflow runs, Issues,
     Releases, Branch or tag creation, Branch or tag deletion

The server needs a public HTTPS address: a small VPS, Railway, Fly.io or Render. For local testing run
`cloudflared tunnel --url http://localhost:3000` (no account needed) and use the `trycloudflare.com` URL it prints.
That URL changes every time the tunnel restarts, so update the webhook when it does. `GET /health` returns `ok`
for uptime checks.

All settings are documented in [.env.example](.env.example).

## Commands

Type `/help` in Discord for this list. Only you see the reply.

| Command | Options | Example | Result |
|---|---|---|---|
| `/projects` | none | `/projects` | Every project: when it last changed, by whom, commits in the last 30 days and in total |
| `/project` | `name` (required, pick from the list), `limit` 1–200 (default 30) | `/project name:Mobile app` | Recent commits to one project |
| `/history` | `limit` 1–200 (default 20), `type` pushes, PRs, reviews, failed checks, issues, releases, branches created/deleted | `/history limit:20 type:Pull requests` | Most recent events, newest first |
| `/changes` | `since` like `24h`, `7d`, `2w` (default 7d) | `/changes since:24h` | Every event in that window |
| `/commits` | `author` GitHub username (any case), `branch`, `limit` 1–200 (default 50) | `/commits author:octocat branch:main` | Commits with links, files changed and projects |
| `/search` | `text` (required, 2+ letters) | `/search text:booking` | Commit messages and PR titles containing the text |
| `/prs` | none | `/prs` | Pull requests still open, newest first, with how long each has waited |
| `/pr` | `number` (required) | `/pr number:40` | State, author, +/- lines and the timeline: opened, reviewed, merged or closed |
| `/contributor` | `user` (required), `period` (default 30d) | `/contributor user:octocat period:7d` | One person's commits, PRs and the projects they worked on |
| `/stats` | `period` like `7d`, `30d`, `4w` (default 30d) | `/stats period:30d` | Commits, PRs, issues, releases, top 5 contributors and most changed projects |
| `/digest` | `period` weekly or daily (default weekly) | `/digest` | Preview the scheduled summary now, privately |
| `/help` | none | `/help` | This list |
| `/access` | `list`, `add user:`, `remove user:`, `deny user:` | `/access add user:@ana` | **Admins only.** Who besides admins may use the bot, and pending requests |

### Who can use the bot
Members with the *Administrator* permission always can. When anyone else first runs
a command or clicks a button, the bot sends an access request for them automatically and tells them privately.
The request is posted to `ADMIN_CHANNEL_ID` (default: the feed channel) with **Approve** / **Deny** buttons that only
admins can use. Each member can have only one request waiting; trying again just says it's still waiting.
- **Approve:** they're on the list and can use the bot freely.
- **Deny:** the request is removed, so their next command sends a new one. `/access deny user:` does the same without the
  button, e.g. if the request message was deleted. Requests nobody answers expire after 7 days.

The member gets a DM with the decision either way. Admins can also manage the list directly with `/access`.

All options are optional unless marked required. Lists longer than 10 lines get Previous/Next buttons, which work
for 5 minutes and only for the person who ran the command. Commands are registered for your server each time the
bot starts.

## Decisions worth explaining

- **Every webhook is checked:** a public address gets requests from anyone, so the bot verifies GitHub's signature first
- **Few moving parts:** SQLite is built into Node, and Node runs TypeScript directly. No database server, no build step
- **Least access:** the GitHub token is read-only, and the bot asks Discord for only what it needs
- **Built for downtime:** after a restart it fetches what it missed and posts one summary

## Development

```bash
npm test           # node:test, uses sample GitHub payloads and no network
npm run typecheck
```

```
src/
├── index.ts               entry point: wires everything together
├── config.ts              reads and checks .env
├── logger.ts, duration.ts
├── github/                webhookServer (signature check), eventParser, client (Octokit), backfill
├── db/                    database (SQLite + migrations/), eventRepository (save / search / count)
├── discord/               client, embeds, paginate, deployCommands, commands/*
└── digest/                scheduler (cron), buildDigest
```

Notes:
- **Projects** are worked out from file paths in [src/projects.ts](src/projects.ts): `apps/mobile/…` is *Mobile app*,
  `docs/…` is *Docs*, and so on. Anything not listed counts as *Other files*. Those are examples, so replace them with
  the folders in your own repo.
- Pushed commits store the number of files changed. Line counts (+/-) are stored for PRs only, because GitHub's push
  webhook doesn't include them.
- Schema changes go in a new numbered file in `src/db/migrations/`. It runs once, on the next start.

## Licence

[MIT](LICENSE)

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
- **Slash commands:** 13 commands for projects, history, search, open PRs, stats and access. See [all commands](docs/commands.md).
- **Digest:** weekly on Monday at 09:00 Europe/London by default, including the most changed projects.
  If nothing changed, nothing is posted. `/digest` previews it any time.
- **Maintenance:** daily database backup to `data/backups/` at 03:00 (newest 7 kept), and a warning in the admin
  channel during the last week before the GitHub token expires.

## Run it

Needs **Node.js 22.18+**. Node runs the TypeScript directly, so there's no build step. SQLite is built into Node.

```bash
git clone https://github.com/vladlox-creator/gitbot.git
cd gitbot
npm install
cp .env.example .env   # then fill it in
npm start
```

Or with Docker: `docker compose up -d --build` (history is kept in `./data`).

**[Setup guide](docs/setup.md):** how to create the Discord bot, the GitHub token and the webhook, step by step.

## Decisions worth explaining

- **Every webhook is checked:** a public address gets requests from anyone, so the bot verifies GitHub's signature first
- **Few moving parts:** SQLite is built into Node, and Node runs TypeScript directly. No database server, no build step
- **Least access:** the GitHub token is read-only, and the bot asks Discord for only what it needs
- **Built for downtime:** after a restart it fetches what it missed and posts one summary

## Working on the code

`npm test` and `npm run typecheck` need no network. [CONTRIBUTING.md](CONTRIBUTING.md) shows where things are and how to add a command.

## Licence

[MIT](LICENSE)

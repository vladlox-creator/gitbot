# Contributing

- `git pull`, then work on a `feature-name` branch. Never commit to `main` directly; merge through a pull request.
- Code and comments in English.
- Before opening a PR: `npm run typecheck && npm test`. CI runs the same checks.
- Node runs `.ts` files directly (type stripping), so:
  - import local files with the `.ts` extension;
  - no `enum`, `namespace` or constructor parameter properties (`tsc` flags them).
- A new GitHub event type means: a case in `src/github/eventParser.ts`, adding it to `EVENT_TYPES`, a colour in
  `src/discord/embeds.ts` and a test in `tests/eventParser.test.ts`.
- A new slash command means: a file in `src/discord/commands/` exporting `data` and `execute`, added to the list in
  `src/discord/deployCommands.ts`.
- Never commit `.env` or `data/`.

## Code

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

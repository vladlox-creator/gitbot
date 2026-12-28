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

# Commands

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

## Who can use the bot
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

# Setup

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

All settings are documented in [.env.example](../.env.example).

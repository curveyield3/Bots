# YABADABO: first connection to Telegram

This is a separate service-event observer based on Guard's authenticated webhook intake. It does not enable private-message reading, CAPTCHA prompts, moderation proposals, or enforcement. It does not touch the existing CurveYield bot. Cloudflare config defaults to off.

1. Use the intended Telegram bot, @YABADAOBOT. Verify its username and numeric bot ID with Telegram. Do not record the bot token in Git, chat, or shell logs.
2. Verify the exact DAO chat ID and the intended level of access. Keep Telegram privacy mode enabled and add it only as a regular member at first. The observer stores counters for join/leave service events and the configured bot's own membership status; it never stores messages or member IDs.
3. Configure the dedicated Worker with its own webhook secret and exact bot/group IDs. Register Telegram's webhook with only the required updates (`message` service events and `my_chat_member`). Check the new bot's webhook status and a matching group membership receipt before calling it connected.
4. Keep CAPTCHA and delete/mute/ban off until the separately reviewed pilot gates in [ACCEPTANCE.md](ACCEPTANCE.md) are met. These require more than this transport scaffold.

Run `node --test guard.test.mjs guard-moderation-actions.test.mjs yabadaba-shadow.test.mjs` for the offline verification.

## Live observer checkpoint

Telegram registered the webhook for @YABADABOBOT, and Telegram Web confirmed it joined CurveYield DAO Community as a regular member. The deployed Worker is `yabadabo-curveyield-bot`; its final deployed source is [yabadabo-live-worker.mjs](yabadabo-live-worker.mjs). The temporary token registration form was removed. An authenticated empty update returned HTTP 204 and an unauthenticated attempt was rejected. As of this checkpoint, a genuine DAO event was not yet recorded in the Worker counters.

The live route authenticates Telegram requests, restricts them to the named chat's configured ID and records scoped service counts. It also runs Guard's Marie-derived flood signal in non-enforcing mode on messages that Telegram delivers. The preview keeps fingerprints briefly and never runs the deletion, mute, ban, CAPTCHA prompt or admin-assisted fixtures. Telegram privacy mode remains on, so it will not see ordinary messages not delivered to it. Neither the new bot token nor any secret values are in this repository.

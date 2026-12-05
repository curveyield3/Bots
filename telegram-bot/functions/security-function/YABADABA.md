# YABADABO: first connection to Telegram

This is a separate service-event observer based on Guard's authenticated webhook intake. It does not enable private-message reading, CAPTCHA prompts, moderation proposals, or enforcement. It does not touch the existing CurveYield bot. Cloudflare config defaults to off.

1. Use the intended Telegram bot, @YABADAOBOT. Verify its username and numeric bot ID with Telegram. Do not record the bot token in Git, chat, or shell logs.
2. Verify the exact DAO chat ID and the intended level of access. Keep Telegram privacy mode enabled and add it only as a regular member at first. The observer stores counters for join/leave service events and the configured bot's own membership status; it never stores messages or member IDs.
3. Configure the dedicated Worker with its own webhook secret and exact bot/group IDs. Register Telegram's webhook with only the required updates (`message` service events and `my_chat_member`). Check the new bot's webhook status and a matching group membership receipt before calling it connected.
4. Keep CAPTCHA and delete/mute/ban off until the separately reviewed pilot gates in [ACCEPTANCE.md](ACCEPTANCE.md) are met. These require more than this transport scaffold.

Run `node --test guard.test.mjs guard-moderation-actions.test.mjs yabadaba-shadow.test.mjs` for the offline verification.

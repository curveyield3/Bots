# YABADABO rollout candidate

This candidate wires the existing Observer, Guard, and welcome queue together without changing the deployed Worker. The Cloudflare entry point, `yabadabo-rollout-worker.mjs`, is intentionally limited to observe and pilot modes. It cannot issue a disciplinary action, send a welcome, or consume a private CAPTCHA update. Neither the real image provider nor the production member-access adapter is connected here.

## Read-only pilot

1. Preserve the existing Worker, webhook, Secret bindings and Durable Object namespace. Do not configure or deploy a different Telegram bot.
2. Store YABADABO’s credential only as the dedicated Worker secret `YABADABO_BOT_TOKEN`. Do not paste it in a chat, command, issue, source file, or diagnostics.
3. The protected readiness route checks the exact bot identity, exact group administrator rights to delete and restrict members, and the expected webhook URL. It also distinguishes an ordinary authenticated DAO message receipt from a registered webhook. A Telegram-admin label alone does not establish the necessary rights or actual delivery.
4. Confirm the webhook update types include ordinary messages and edits. Confirm bot membership updates; before CAPTCHA enablement, separately confirm the event types needed by the selected production enrollment flow. Do not expand enrollment or test on unsuspecting group members.
5. Exercise approved private acceptance fixtures for prompt/cleanup, current member access, action rollback, open races, edited messages, and ambiguous sends. Run a real private integration pilot before enabling automatic sanctions. Keep the deployed observer as the rollback baseline.

The tested runtime binds a successful access receipt, persisted in the same transaction as welcome reservation, to the saved challenge. The scheduler wakes only for queued work and exact-message cleanup. Fixture transports in these tests are not Telegram's actual permission or compare-and-set model. A private test group and production CAPTCHA transport are still required; broad Chado-style engagement is separate from verified-member welcome conversations.

Offline suite: `node --test guard.test.mjs guard-moderation-actions.test.mjs guard-welcome.test.mjs yabadaba-shadow.test.mjs yabadabo-telegram-adapter.test.mjs yabadabo-rollout.test.mjs yabadabo-rollout-worker.test.mjs` (145 passing at this checkpoint).

## Public introduction

The owner chose the public CurveYield DAO for the first introduction. The separate `engage` mode can post one clearly attributed introduction and reply only after a real person responds. It is not general ambient participation and does not arm CAPTCHA or sanctions. The first reply must directly answer the introduction; later relevant, nearby messages can continue the exchange without a tag. At most three contextual replies are sent, with no repeat guidance, synthetic participants, or replay after an unconfirmed send.

Release steps: verify the dedicated bot token and DAO permissions, set the Worker to `engage` with an independent encrypted start key, confirm webhook status, then invoke the authenticated one-time start. Confirm the message ID and that Telegram received the post. Roll back by returning to observe mode. Remove the temporary start key after successful posting.

## Community FAQ release

The engagement Worker can also answer a narrow set of genuine DAO questions without an @mention: documentation, Omni Vaults, BoostHub, APR/APY, vault shares, and market creation. It stays silent in other chats, in quoted or forwarded content, around credential requests, and when a question is directed at someone else. It limits replies to one per 90 seconds across the chat, five per hour, one per member per ten minutes, and one per answer per 30 minutes. Telegram message IDs are reserved before sending, so ambiguous delivery does not create a duplicate. No raw message text is retained.

## CAPTCHA transport (not enabled)

The isolated Telegram access adapter validates the bot and user, only restricts a current ordinary member, and applies a short expiration. It requires independent confirmation of the exact resulting restriction before treating that action as owned by Guard. Restoration does not assume Telegram supports compare-and-set. If rights changed or the receipt is ambiguous, the adapter declines to release them and the finite restriction expires on its own. Do not turn it on until the live image flow, member-event subscription, cleanup and successful post-verification access are exercised end to end with a consenting test account.

Untagged FAQ questions now wait a randomly selected five to eight minutes after receipt. The delay survives Worker restarts. A substantive reply to the original question from a different human in the same topic cancels the bot's pending response. Direct @mentions and replies to the bot do not wait, but still respect the published cooldowns. The queue drops stale or already handled prompts rather than sending a late catch-up message.

## Documentation coverage

The public FAQ now includes 30 sourced answer entries from the public CurveYield docs index, alongside the six original FAQ patterns. Each entry links to its official page, and 600 alternate input phrasings are tested offline across these entries. This means 600 checked expressions of 30 subjects, not 600 distinct answers. The matcher abstains on ambiguous subjects and requests for current figures, unsupported predictions, or credentials. More detailed and evolving topics should be sourced from current reviewed public pages rather than older or hidden notes.

### Consent-only CAPTCHA candidate

An isolated candidate now exercises the sequence with simulated Telegram receipts: direct join, confirmed finite restriction, private photo, correlated answer, exact-message cleanup, confirmed access restoration, and welcome reservation. It has a JS-only PNG renderer and a deliberate canary allowlist (one to five consenting numeric Telegram user IDs). All non-allowlisted accounts remain untouched. The production Worker includes the route with no active test IDs, key, or mutation mode. Private readiness verified the webhook is not yet subscribed to chat_member. Before a live canary, obtain a non-admin test participant's consent and numeric ID, then subscribe the existing authenticated webhook to chat_member without dropping other updates, restrict the pilot to that account, and observe a complete real join and pass. For ambiguous or failed restrictions, do not kick or ban; finite access restrictions expire. Broader moderation remains a distinct release.

## Live DAO Guard

The production rollout mode enables image CAPTCHA for fresh human join events in the official CurveYield DAO only, and enables moderation when the existing rule engine has sufficient evidence. The bot does not infer private relationships, and uncertain signals remain review-only. Existing members and administrators are not enrolled. On a verified pass the bot restores only its own matching temporary restriction, then starts the existing welcome flow. On failure or expiry the existing flow cleans up its tracked prompts and lets the temporary restriction expire; it does not auto-ban CAPTCHA failures.

Telegram webhook subscriptions must include `message`, `edited_message`, `my_chat_member` and `chat_member`. The production Worker has no installation endpoint. The existing status endpoint remains authenticated. Switching CAPTCHA mode off prevents new enrollments; outstanding restrictions are finite. The regular engagement and FAQ paths remain enabled.

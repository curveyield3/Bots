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

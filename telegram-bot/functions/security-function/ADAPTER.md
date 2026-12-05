# Guard fixture: intake through CAPTCHA cleanup

This checkpoint is shadow-only. It does not connect to the public Telegram API or change live group permissions.

- Authenticated intake accepts normalized updates for one configured supergroup. Update receipts and outbox work commit together in a SQLite Durable Object.
- With an explicitly enabled fixture service, direct joins receive a group verification link. Only the intended member can open the private prompt. The server records which choice is correct and accepts answers only from that member and the exact private message it issued.
- The fixture records both message IDs. Passing, failing, expiry and leaving enqueue deletion independently. Cleanup respects retry timing, durable job leases and bounded retention. Restore/rejoin actions remain held; the fixture confirms the queued intent, not a real permission change.
- The arithmetic challenge tests the plumbing. It is not a production-strength anti-bot claim. The test service needs idempotent prompt receipts. Telegram's real send API cannot be assumed to offer exactly-once delivery; production needs an explicit ambiguity/reconciliation policy.
- The next implementation gate is execution of held intents against fixtures with fresh role checks and restriction ownership checks. Projection into a live group is separate.

Offline verification: `node --test guard.test.mjs guard-flow.test.mjs`. This runs the policy, ingress, cleanup and end-to-end fixture suite.

See [UPSTREAM.md](UPSTREAM.md) for Marie and JoinCaptchaBot attribution. API references: [Telegram](https://core.telegram.org/bots/api), [Cloudflare alarms](https://developers.cloudflare.com/durable-objects/api/alarms/).

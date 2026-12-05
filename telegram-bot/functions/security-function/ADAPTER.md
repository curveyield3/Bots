# Guard intake, outbox and cleanup alarm

This checkpoint is shadow-only; it is not a deployed bot.

- Telegram updates are authenticated and restricted to one configured supergroup. Normalized direct-join, departure and scoped private verification events enter a SQLite Durable Object outbox.
- Update receipts and jobs commit together. Challenge changes and cleanup actions also commit together.
- The alarm processes expiration and can drain exact-message deletions against an explicitly enabled **test service binding**. No production Telegram transport exists here. Separate restriction, admission and removal jobs remain held. If the worker restarts, deletion can be retried after a short lease; successfully deleted or already absent messages are terminal. Rate limits delay only the affected job. Delivery is retryable and idempotent by message target, not exactly-once remote delivery.
- Queue and receipt retention is bounded. Terminal jobs discard their payload. The per-group next due alarm also handles retention; no idle polling runs.

The next stage is a server-side challenge executor: group- and actor-bound enrollment, private prompt generation and answer checking, recorded Telegram message IDs, and fixture tests covering join through cleanup. Only after that should separate enforcement operation handlers be integrated, with rights and restriction ownership checks.

Offline verification: `node --test guard.test.mjs guard-cleanup.test.mjs` (includes the ingress/outbox tests). This uses Node SQLite and fixtures, no real Telegram requests.

API references: [Telegram webhook](https://core.telegram.org/bots/api#setwebhook), [Telegram deleteMessage](https://core.telegram.org/bots/api#deletemessage), [Durable Object alarms](https://developers.cloudflare.com/durable-objects/api/alarms/).

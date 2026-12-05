# Guard intake and outbox

This branch checkpoint adds shadow-only Telegram intake and a SQLite Durable Object outbox, not a deployed bot.

- Ingress authenticates Telegram's webhook secret, checks a single configured supergroup, and accepts recent direct-join, departure and scoped private verification events.
- The incoming update receipt and normalized event commit together. The CAPTCHA state transition and its resulting cleanup actions commit together. Replayed updates or accepted transitions do not create a second action.
- Private callbacks carry a selected choice, never a decision. The challenge executor must compute correctness from server-side state and bind it to the original member and prompt. The current Worker does not consume queued jobs, schedule alarms, call Telegram, enroll a member, or change permissions.
- Next: add an alarm-driven consumer, stored challenge generation, role and restriction ownership checks, and a mocked Telegram transport. Add bounded retention before enabling real shadow traffic. Test missing permissions, Telegram rate limits, timeout, and retries before considering deployment.

Offline verification: `node --test guard.test.mjs guard-adapter.test.mjs`. The adapter tests use Node SQLite and fixture webhooks, not real Telegram calls.

API references: [Telegram webhook](https://core.telegram.org/bots/api#setwebhook), [Durable Object SQLite storage](https://developers.cloudflare.com/durable-objects/api/sqlite-storage-api/).

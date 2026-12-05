# Guard fixture: intake through CAPTCHA cleanup

This checkpoint is shadow-only. It does not connect to the public Telegram API or change live group permissions.

- Authenticated intake accepts normalized updates for one configured supergroup. Update receipts and outbox work commit together in a SQLite Durable Object.
- With an explicitly enabled fixture service, direct joins receive a group verification link. Only the intended member can open the private prompt. The server records which choice is correct and accepts answers only from that member and the exact private message it issued.
- The fixture records both message IDs. Passing, failing, expiry and leaving enqueue deletion independently. Cleanup respects retry timing, durable job leases and bounded retention. Restore/rejoin actions are held unless the isolated member-action fixture is explicitly enabled.
- The arithmetic challenge tests the plumbing. It is not a production-strength anti-bot claim. The test service needs idempotent prompt receipts. Telegram's real send API cannot be assumed to offer exactly-once delivery; production needs an explicit ambiguity/reconciliation policy.
- The isolated member-action fixture tests restore and remove-with-rejoin. It requires the same member session, Guard-owned restriction and current role, then compares the observed revision again at the fixture mutation. The mutation is idempotent by job ID. These checks must not be represented as Telegram API guarantees: it has no equivalent atomic compare-and-set on these methods. Live permission changes remain disabled; require a separately reviewed production policy, with ambiguous ownership or concurrent administrator changes going to manual review.

Moderation intake is a separate opt-in fixture. It accepts only the configured supergroup and normalizes text, captions and edits into keyed fingerprints without retaining raw content or links. Verified synthetic evidence is bound to the exact message revision, group and actor. The reducer logs proposals for confirmed scams, support impersonation, DM solicitation, external promotion and flooding without issuing a moderation operation. A separate fixture verifies the 3-in-7-days and 5-in-30-days rules using applied mute receipts only. This checkpoint is **not** a production classifier or Telegram moderation transport.

Offline verification: `node --test guard.test.mjs guard-moderation.test.mjs`. This runs the policy, ingress, cleanup, end-to-end flow and member-action fixture suite.

See [UPSTREAM.md](UPSTREAM.md) for Marie and JoinCaptchaBot attribution. API references: [Telegram](https://core.telegram.org/bots/api), [Cloudflare alarms](https://developers.cloudflare.com/durable-objects/api/alarms/).

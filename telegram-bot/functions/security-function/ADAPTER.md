# Guard fixture: intake through CAPTCHA cleanup

This checkpoint is shadow-only. It does not connect to the public Telegram API or change live group permissions.

- Authenticated intake accepts normalized updates for one configured supergroup. Update receipts and outbox work commit together in a SQLite Durable Object.
- With an explicitly enabled fixture service, direct joins receive a group verification link. Only the intended member can open the private prompt. The server records which choice is correct and accepts answers only from that member and the exact private message it issued.
- The fixture records both message IDs. Passing, failing, expiry and leaving enqueue deletion independently. Cleanup respects retry timing, durable job leases and bounded retention. Restore/rejoin actions are held unless the isolated member-action fixture is explicitly enabled.
- The arithmetic challenge tests the plumbing. It is not a production-strength anti-bot claim. The test service needs idempotent prompt receipts. Telegram's real send API cannot be assumed to offer exactly-once delivery; production needs an explicit ambiguity/reconciliation policy.
- The isolated member-action fixture tests restore and remove-with-rejoin. It requires the same member session, Guard-owned restriction and current role, then compares the observed revision again at the fixture mutation. The mutation is idempotent by job ID. These checks must not be represented as Telegram API guarantees: it has no equivalent atomic compare-and-set on these methods. Live permission changes remain disabled; require a separately reviewed production policy, with ambiguous ownership or concurrent administrator changes going to manual review.

Moderation intake is a separate opt-in fixture. It accepts only the configured supergroup and normalizes text, captions and edits into keyed fingerprints without retaining raw content or links. Verified synthetic evidence is bound to the exact message revision, group and actor. The reducer logs proposals for confirmed scams, support impersonation, DM solicitation, external promotion and flooding without issuing a moderation operation. A separate fixture verifies the 3-in-7-days and 5-in-30-days rules using applied mute receipts only. This checkpoint is **not** a production classifier or Telegram moderation transport.

The offline evidence extractor and replay corpus model exact configured scam destinations, explicit identity or unauthorized support claims, targeted DM solicitation and external promotion. The fixtures supply role, policy and relationship attestations. Missing relationship evidence is not evidence of no relationship. Quotes, forwards and reports are not treated as the sender's own solicitation. Rules cover a narrow English-language sample and do not identify every scam or promotion. Message text and destinations stay in the test process; only scoped evidence and keyed fingerprints reach the policy reducer. This extractor is not imported by the Worker.

The end-to-end replay feeds synthetic text and evidence into the SQLite proposal ledger. A durable revision head ignores delayed older originals or edits for an already-observed message, even after reopening the store. Historical plans are not a moderation queue and are never executed. The test also verifies that an overturned mute doesn't contribute to the rolling ban threshold, and that stored moderation records contain no raw text or destination.

Offline verification: `node --test guard.test.mjs guard-replay.test.mjs`. This runs the policy, ingress, cleanup, end-to-end flow, member-action fixtures and synthetic moderation replays.

See [UPSTREAM.md](UPSTREAM.md) for Marie and JoinCaptchaBot attribution. API references: [Telegram](https://core.telegram.org/bots/api), [Cloudflare alarms](https://developers.cloudflare.com/durable-objects/api/alarms/).

## Isolated image candidate

The candidate reuses the existing challenge lifecycle with an in-memory PNG and keyed answer proof. The verifier binds the exact private reply, member, group and token, counts up to three distinct submissions, and clears the proof on every terminal path. The test uses a synthetic renderer response. The Python adapter is not joined to the Worker; no moderation or join permissions changed. Before any rollout, verify the pinned renderer in an isolated runtime, connect it without logging or retaining answers, make state changes atomic across concurrent replies, and supply an administrator-assisted route for members who cannot use the image. There is no measured resistance to automated solvers.

Offline suite including the image candidate: `node --test guard.test.mjs guard-image.test.mjs`.

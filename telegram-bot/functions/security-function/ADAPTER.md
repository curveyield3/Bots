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

The candidate reuses the existing challenge lifecycle with an in-memory PNG and keyed answer proof. The verifier binds the exact private reply, member, group and token, counts up to three distinct submissions, and clears the proof on every terminal path. The main suite uses a synthetic renderer response. The separate real-image smoke test generated 640 × 360 PNGs with the pinned renderer, then exercised exact-prompt verification and cleanup planning. All 20 runs passed on Python 3.12.16 and Node 24.22.3; the test did not save or print images or answers. The Python adapter is not joined to the Worker; no moderation or join permissions changed. Before any rollout, connect the renderer without logging or retaining answers, connect the administrator-assisted fixture to an authenticated operator workflow. There is no measured resistance to automated solvers.

Offline suite including the image candidate: `node --test guard.test.mjs guard-image.test.mjs`.

Run the real-image test separately from the dependency-free suite:

```sh
python3 -m venv /tmp/guard-renderer
/tmp/guard-renderer/bin/python -m pip install 'multicolorcaptcha==1.2.0' 'Pillow==13.0.0'
GUARD_FIXTURE_PYTHON=/tmp/guard-renderer/bin/python node --test guard-image-real.test.mjs
```

Run only the test, not the renderer CLI directly in a logged shell. The test reads renderer output in a bounded private pipe; its reported result never includes the answer or image.

## Administrator-assisted option (offline fixture)

Requesting help neither changes permissions nor extends the five-minute window. A fresh trusted administrator approval must match the group, applicant, challenge and latest member session. Approval uses the same SQLite transaction as an ordinary correct answer, so only one terminal result and one set of cleanup jobs commit. The operator identity is recorded, and the challenge proof is cleared. The fixture does not accept a role or decision from a Telegram message, send notifications, or verify live administrators. In production, bind the request to an authenticated member, resolve the administrator role at decision time, and enforce private, rate-limited notifications. A failed or expired CAPTCHA remains distinct from a disciplinary ban.

Offline suite including assistance: `node --test guard.test.mjs guard-admin-help.test.mjs`.

## Integrated offline verification

The image issue, reply and admin assistance paths now share a SQLite fixture. It reserves an exact synthetic private prompt ID without calling Telegram and compares the persisted challenge snapshot again after asynchronous image verification. A new member session, another answer, an administrator decision or expiration can invalidate the pending comparison. A stale result cannot write state or queue jobs. An image answer that conflicts with another pending change is not silently counted: a future delivery adapter must retry it only while the same session and prompt still apply. Neither generated PNG bytes nor the raw answer are written to SQLite. This does not test real prompt delivery, role resolution or Telegram permission changes.

Integrated suite: `node --test guard.test.mjs guard-image-fixture.test.mjs`.

## Moderation action simulator

The offline runner accepts only a stored proposal for the latest exact message revision and rechecks a fresh synthetic member role before each mock action. Deletion and moderation have separate receipts. An unconfirmed result is held rather than repeated, and only applied disciplinary mutes contribute to a possible escalation. The SQLite mock ledger holds pending or unconfirmed claims across restarts and stores verified receipts separately for each action. The runner tests mock escalation bans after three upheld mutes in seven days or five in thirty days, with another role, revision and rolling-count check before the mock ban. A mock flood action deletes each scoped, still-current burst message and mutes once. An edited peer is excluded even if the edit keeps the same text; every deletion checks the exact member, message and stored revision again. Pending and unconfirmed claims have no automatic delivery retry. The 31-day fixture retention is pruned explicitly; production still needs reconciliation, a retention schedule, and a separately reviewed policy for Telegram's non-atomic role and message changes.

Full offline suite: `node --test guard.test.mjs guard-moderation-actions.test.mjs`.

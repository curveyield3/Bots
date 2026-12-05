# Telegram Guard: offline acceptance and pilot gate

**Status: 97 offline tests passed. No Telegram rollout.** The fixture branch is `telegram-guard-security`. Its new action and image components are not wired into the live Telegram bot. [Upstream attribution](UPSTREAM.md) identifies what was adapted from Marie (Rose’s predecessor) and JoinCaptchaBot.

| Requirement | Verified offline | Not established |
| --- | --- | --- |
| New member verification | Real PNG generation (20 separate trials); exact private prompt, actor and session; three tries and five minutes; admin-assisted alternative | Actual Telegram photo delivery, administrator notification and identity attestation, user accessibility and resistance to automated solving |
| Automatic cleanup | Prompt IDs and cleanup jobs on pass, failure, expiry and leave; delayed and duplicate events; simulated idempotent delete and rate-limit retry | Real Telegram delete permissions, timeout reconciliation and delivery behavior |
| Admin impersonation, scam and unauthorized support | Scoped synthetic evidence, exact configured scam URL or explicit identity/support claim; definite cases simulate deletion and ban | Real admin roster and policy configuration, actual incidents and false-positive rate |
| Unsolicited DM requests | A specific target and verified absence of a relationship are required for a ban; missing evidence is review-only | A privacy-preserving trusted source of relationship evidence; no private messages are read |
| External promotion and repeat spam | Confirmed promotions generate delete and temporary mute. Burst replay deletes still-current scoped posts and mutes once | Comprehensive promotion detection or coverage beyond the tested language patterns |
| Repeat disciplinary mutes | Three upheld applied mutes in seven days or five in thirty. Duplicate, pending, unconfirmed, overturned, other-scope and CAPTCHA events do not count | Live sanction reconciliation and moderation appeals |
| Race and restart safety | Exact revision, recent role and scoped receipt rechecks; interrupted actions survive a simulated restart; no blind retries | Atomic compare-and-set on Telegram; live roles and messages can change between check and action |

Run `node --test guard.test.mjs guard-moderation-actions.test.mjs` for the offline suite. The real-renderer smoke test is separate; see [ADAPTER.md](ADAPTER.md).

## Before a pilot

1. Obtain explicit approval for a separate private Telegram test group and dedicated bot. Leave the public bot unchanged. Choose a named admin and approved moderation scope; configure test-only IDs and narrowly scoped credentials without committing them.
2. Wire and verify the authenticated photo, reply and admin-assistance adapters in the isolated group. Keep the moderation adapter shadow-only initially. No raw message text or challenge answers in durable state or logs.
3. Replay benign messages and agreed synthetic moderation cases with test accounts. Compare each proposed action to a manual decision. Verify late edits, a role change, expired joins, missing context, restarts and ambiguous Telegram delivery. Never retry an ambiguous sanction blindly.
4. Confirm the emergency off switch and grouped cleanup behavior. Review the false positives and permissions with the group owner. Only then request separate approval before enabling any real moderation, first in the pilot group.

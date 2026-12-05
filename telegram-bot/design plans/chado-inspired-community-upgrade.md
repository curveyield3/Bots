# Chado-inspired CurveYield Telegram upgrade

**Status:** Design only. No production changes or expanded Telegram access are authorized by this document.

## Product goal

Make the bot a community regular that members want to talk to. It should join organically, offer useful feedback rather than canned support, remember requested follow-ups, and know when to stay out of the way. Borrow the conversational behaviors, not Chado's identity, wording, or operational permissions.

### Reference behaviors

- [Threshold follow-up](https://t.me/yieldbasis_chat/60361): carry a prior request forward and report the actual state change.
- [Constructive pushback](https://t.me/yieldbasis_chat/60415): acknowledge the true part of a claim, then challenge the assumption that changes the conclusion.
- [Community Pulse](https://t.me/yieldbasis_chat/60350): start a useful conversation with a specific event, not a canned engagement prompt.
- [Practical Curve help](https://t.me/curvefi/759937): answer the question in context; keep the explanation short until someone wants more.

## 1. Participation policy

| Situation | Expected behavior |
| --- | --- |
| Unanswered, relevant question | Wait briefly for a human answer. If still useful, answer in-thread without a tag. |
| Interesting proposal or incorrect premise | Say what holds, what does not, and one concrete way to check the difference. |
| Asked to watch a condition | Confirm the condition, source and expiry. Return to the same thread once when a fresh reading crosses it. |
| A real milestone or playful opening | Add a relevant observation, a focused question, or one brief joke. Avoid generic cheerleading and forced banter. |
| Already answered, unrelated, private/sensitive, or low-confidence | Stay quiet unless a direct request warrants a bounded answer. Never repeat what a member already supplied. |

The voice is warm, succinct, and willing to disagree. For example: *The higher headline yield is real in that snapshot. I wouldn’t call it a hedge: you still have the ETH exposure. Compare the two exits in ETH first, then in dollars.* This is illustrative copy, not a live market claim.

## 2. Implementation

Build on the existing Telegram webhook, explicit mention/reply routing, and group throttles. Preserve public bot availability and private monitoring.

1. **Filter cheaply.** Prefer deterministic checks before any model call. Require an approved group, human sender, valid update, and a plausible reason to speak. Ignore unrelated material, bot-to-bot loops and duplicate updates.
2. **Make a thread-aware decision.** Use just enough group-local context to choose **ignore**, **wait**, **reply now**, or **follow up later**. Use a short proposed grace period of 60–120 seconds for unanswered questions. Recheck the thread before an unsolicited send and cancel if someone already added the answer. Don't delay explicit mentions and replies on account of the ambient policy.
3. **Generate from evidence.** For substantive claims use **answer → checkable evidence and freshness → caveat or next step**. Approved read-only data covers only facts with a known source. Never imply live verification from stale or missing data. If the check is slow and a status reply is useful, acknowledge it once, then return with the result or the explicit limitation.
4. **Persist only active follow-ups.** Save group/thread, condition, approved source, expiry, and delivery state for explicit watches. Acknowledge only after saving the watch. Use a fresh reading to confirm crossing, reserve the notification durably, and prevent duplicate sends on replay or restart. Do not silently treat a range of unobserved readings as a crossing. Expired watches stop without inventing a result. Moderator stop and per-group switches override future sends.
5. **Limit interruptions and separate context.** Start with the current ambient ceiling of two unsolicited replies per group per hour and a ten-minute cooldown; make changes only after pilot evidence. Keep thread context short-lived and group-local. Do not mix private DMs into group replies or persist unrelated chatter. Feature-off, policy errors, missing evidence, and exhausted ambient budget fail silent. A direct user request can still receive a short limitation message.

The bot remains read-only. No transaction signing, wallet custody, contract administration, or operator diagnostics is part of this plan. A useful conversational watch is not authority to take action on its result.

## 3. Rollout and acceptance

1. **Offline replay.** Create at least 50 scenarios from paraphrased reference behaviors and synthetic CurveYield threads. Include unanswered and already-answered questions, a useful correction, humor versus silence, expired watches, stale evidence, replay/restart, bot loops, duplicate prevention, per-group isolation, and DM-to-group privacy. Grade the speak/silence decision separately from phrasing and factual accuracy.
2. **Private shadow mode.** Use the existing private test group after its group-message visibility is approved. Compare proposed replies against actual thread outcomes without posting. Then enable limited private sends only. Do not relax privacy globally as a shortcut.
3. **One live group.** Once separately approved, use a per-group opt-in and a quick rollback switch. First-week targets: moderators mark at least 80% of sampled unsolicited contributions as worth posting; zero duplicate watch alerts, private-context disclosures, or unsupported live claims; no regression in explicit replies. Track whether members reply or follow up voluntarily, not how many lines the bot posts.
4. **Expand selectively.** Add occasional Pulse-style summaries only after the core behavior is useful. If the bot dominates a conversation, reduce unsolicited frequency before trying to improve it with more personality.

## First milestone

Prove two end-to-end flows: an untagged in-thread answer that adds something after the grace period, and a read-only watch that reports one verified change in the original thread. These test the two behaviors that make the bot feel like a community member rather than a command menu.

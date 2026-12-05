# Phase 5.1 monitoring heartbeat

Cloudflare rejected a new Cron Trigger because all five Workers Free slots are in use. No existing trigger was removed and the account was not upgraded. The bot instead uses one isolated alarm in its existing SQLite Durable Object namespace. The named object is not used for chat storage. It records a fixed UTC heartbeat every ten minutes and re-arms the next slot, without catching up missed slots, calling data providers, or sending Telegram messages.

Only the configured two-member private test group can arm or stop the heartbeat with addressed commands. Repeated starts do not move a pending alarm. Stop deletes both the alarm and its active marker. Existing conversation alarms are unchanged. The alarm functions and private object boundary passed local tests, and the real bot returned an armed acknowledgment. A Cloudflare runtime heartbeat log is the final acceptance proof; an armed acknowledgment by itself is not enough.

Cloudflare recorded the first real `curveyield_monitor_heartbeat` at 04:50:00 UTC on December 5, 2026. Stage 5.1 is verified.

## Stage 5.2 first check: public CurveYield homepage

The scheduled alarm checks `https://curveyield.com/` only. It requires HTTP 200 and the expected homepage title in the first 8 KiB, times out after four seconds, and does not follow redirects. Two consecutive checks are needed to establish or change health; retries in the same slot do not count twice. Logs contain the timestamp, coarse result, and transition only. No Telegram alerts are sent. The checker passed local tests and a real fetch inside Workerd; the scheduled production sample is the next verification.

Production acceptance: on December 5, 2026, the 05:00 UTC check passed and remained `unknown` after one sample. The 05:10 UTC check passed and recorded `state: healthy` and `transition: healthy` in the Worker logs. The probe remains log-only.

## Stage 5.3: Fraxtal Markets configuration

The existing ten-minute alarm samples only the registered Fraxtal Markets core and its current Adaptive Curve IRM. It checks the core owner, the IRM backlink to that core, and whether the core enables that IRM. The primary RPC must pass chain and checkpoint checks. Reads are pinned to the same recent finalized block; reread its canonical hash before accepting the sample. Two distinct advancing finalized blocks must agree to confirm a baseline or a change. Repeated heights do not count; invalid, stale, or inconsistent readings never become configuration changes. Results go only to Worker logs. No administrative calls, APR assumptions, new Cron slot, or Telegram delivery.

Live primary RPC preflight: finalized block 44818120 (0x2abdec8), owner nonzero, IRM backlink matches the core, IRM enabled. The deploy acceptance check is two actual scheduled production observations with different finalized heights; do not call the scheduled monitor verified based on the preflight.

## Stage 5.4: BoostHub market observations

One bounded GET reads the official APR API. Only the four pinned chain-and-contract pairs are inspected. Staking APR and vault APY are separate metrics with independent source gates, and sdYB's vault number comes from the documented Curve pool calculation, not daily compounding. Unknown, historical, oversize, future, or older-than-30-minute readings do not set a baseline or imply zero. Repeated block heights do not corroborate changes.

The default local operational threshold is both 2 percentage points and 30% away from a smoothed baseline, across two distinct advancing blocks in the same direction, to avoid rewarding ordinary noise or fluctuations in tiny rates. Two confirming readings inside half the trigger band establish recovery. These are log-only observations, not investment advice or public notifications.

## Stage 5.5–5.6: incident ledger and private digest

The existing Durable Object alarm stores confirmed opens and recoveries as one incident with an auditable stable identity. Repeated unhealthy samples update the same record; missing, stale, or unverified readings cannot close it. The ledger retains recent resolved incidents with a strict cap and never stores personal data, raw chat text, or upstream request content. A deliberately conservative alert policy makes the status digest available only on explicit request in the existing paired test group, with no proactive or public push. Public replies and chain operations are unchanged.

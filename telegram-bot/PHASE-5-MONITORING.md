# Phase 5.1 monitoring heartbeat

Cloudflare rejected a new Cron Trigger because all five Workers Free slots are in use. No existing trigger was removed and the account was not upgraded. The bot instead uses one isolated alarm in its existing SQLite Durable Object namespace. The named object is not used for chat storage. It records a fixed UTC heartbeat every ten minutes and re-arms the next slot, without catching up missed slots, calling data providers, or sending Telegram messages.

Only the configured two-member private test group can arm or stop the heartbeat with addressed commands. Repeated starts do not move a pending alarm. Stop deletes both the alarm and its active marker. Existing conversation alarms are unchanged. The alarm functions and private object boundary passed local tests, and the real bot returned an armed acknowledgment. A Cloudflare runtime heartbeat log is the final acceptance proof; an armed acknowledgment by itself is not enough.

Cloudflare recorded the first real `curveyield_monitor_heartbeat` at 04:50:00 UTC on December 5, 2026. Stage 5.1 is verified.

## Stage 5.2 first check: public CurveYield homepage

The scheduled alarm checks `https://curveyield.com/` only. It requires HTTP 200 and the expected homepage title in the first 8 KiB, times out after four seconds, and does not follow redirects. Two consecutive checks are needed to establish or change health; retries in the same slot do not count twice. Logs contain the timestamp, coarse result, and transition only. No Telegram alerts are sent. The checker passed local tests and a real fetch inside Workerd; the scheduled production sample is the next verification.

Production acceptance: on December 5, 2026, the 05:00 UTC check passed and remained `unknown` after one sample. The 05:10 UTC check passed and recorded `state: healthy` and `transition: healthy` in the Worker logs. The probe remains log-only.

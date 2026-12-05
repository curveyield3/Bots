# Phase 5.1 monitoring heartbeat

Cloudflare rejected a new Cron Trigger because all five Workers Free slots are in use. No existing trigger was removed and the account was not upgraded. The bot instead uses one isolated alarm in its existing SQLite Durable Object namespace. The named object is not used for chat storage. It records a fixed UTC heartbeat every ten minutes and re-arms the next slot, without catching up missed slots, calling data providers, or sending Telegram messages.

Only the configured two-member private test group can arm or stop the heartbeat with addressed commands. Repeated starts do not move a pending alarm. Stop deletes both the alarm and its active marker. Existing conversation alarms are unchanged. The alarm functions and private object boundary passed local tests, and the real bot returned an armed acknowledgment. A Cloudflare runtime heartbeat log is the final acceptance proof; an armed acknowledgment by itself is not enough.

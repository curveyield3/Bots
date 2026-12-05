# Upstream provenance and development status

Rose's [official FAQ](https://missrose.org/FAQ/) says that the current MissRose service is closed source and names Marie as its predecessor. Do not treat repositories simply named Rose as the official service's source.

- **Marie (PaulSonOfLars/tgbot)** — [pinned anti-flood implementation](https://github.com/PaulSonOfLars/tgbot/blob/19f837db527ed5acd061213b7858c4fadacd7e14/tg_bot/modules/sql/antiflood_sql.py), GPL-3.0. Guard ports the threshold counting/reset logic into an event-based reducer, adding a rolling window, per-member and per-fingerprint isolation, and duplicate checks. The deprecated bot, old database, and global banning system are not imported.
- **JoinCaptchaBot (J-Rios)** — [pinned CAPTCHA implementation](https://github.com/J-Rios/TLG_JoinCaptchaBot/blob/262a99785b16ae4033d967d60b646937423d38ba/src/join_captcha_bot.py), GPL-3.0. Guard adapts the send/remember-message/schedule-deletion pattern into a state machine that emits keyed cleanup jobs, including for success, failure, timeout and leaving. The upstream standalone bot is not installed.
- This subfolder's adapted modules are distributed under GPL-3.0; see [LICENSE](LICENSE). Upstream authors retain copyright in their respective work. Adaptations and new policy code are CurveYield Guard modifications (2026-12-05). No source from the closed-source MissRose service was used.

## Current boundary

The tested core evaluates normalized facts, counts upheld mutes, tracks flood bursts, and models a bounded CAPTCHA lifecycle. It does not yet issue Telegram operations. The adapter must authenticate the webhook, use deduplicated update receipts and verified roles, resolve candidate evidence, generate and verify a real challenge, commit state and action jobs together, check restriction ownership before restoring permissions, honor rate limits, and run first in an isolated group. Do not feed a model's report or raw callback data into trusted fields. Rolling counts are checked after a disciplinary mute actually succeeds; the CAPTCHA lifecycle never records a mute. No production credentials or deployment configuration belong here.

Run locally: `node --test guard.test.mjs`.

The isolated [image renderer](guard-image-renderer.py) adapts JoinCaptchaBot's `create_image_captcha` generation pattern (same pinned source above) and uses the same `multicolorcaptcha==1.2.0` renderer, with PNG in memory instead of a file. Its answer output is for the local fixture verifier only and must never be logged or sent to Telegram.

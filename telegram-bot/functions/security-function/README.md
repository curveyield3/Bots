# CurveYield Guard: Telegram security function

Design for a separate moderation bot. The community bot retains its conversational role and does not receive moderation permissions. This document does not enable or deploy anything.

## Owner's enforcement rules

| Event | Action |
| --- | --- |
| Confirmed admin impersonation | Delete the offending content and ban immediately. A similar name alone is not enough. |
| Unauthorized offer of support | Delete and ban immediately. Distinguish an offer to act as support from ordinary public discussion or directing people to the official support channel. |
| Asking a member to move to DMs without an established meaningful relationship | Delete and ban immediately when the request and lack of established context are verified. Substantive prior two-way interaction or an explicit admin-approved relationship can establish context. A greeting, reaction, or one reply does not. Telegram private chats aren't visible; send uncertain cases to moderators rather than assuming facts. |
| Promotion of any outside protocol or investment | Prohibited. Delete promotional posts, referrals, and solicitation. Neutral comparisons and warnings aren't promotion. If an honest mistake is plausible, apply the ordinary mute policy; independently confirmed scams retain the immediate-ban rule. |
| Other clear spam or flooding that could be an honest mistake | Delete the offending messages as appropriate and apply a temporary mute for repeat or clear flooding. Initial duration: 30 minutes, configurable. |
| Third upheld disciplinary mute in a rolling seven days, or fifth in a rolling 30 days | Ban. Count actual, distinct incidents per group and Telegram user ID, including the new incident. Exclude CAPTCHA restrictions, retries, and overturned mutes. |

Check messages, edited messages and captions. Verify administrator identity by Telegram user ID and current group role, not display name. AI scores and unauthenticated reports may prioritize review; neither can trigger a ban. Log cases privately with a reason and a review or reversal path. Bans in supergroups may remove earlier messages as well.

## New-member verification

1. Restrict posting on a direct join and send one group Verify button linking to the private challenge. Use the Telegram user ID, group ID and a short-lived single-use token. Only the intended user can answer.
2. Give the newcomer five minutes and three tries. Offer an admin-assisted path. During a raid, support approved invite links that require verification before admission.
3. On success, restore only Guard's temporary restriction; do not undo a later moderator restriction. On failure or expiry, remove the newcomer with rejoin allowed. Failed CAPTCHA is not a disciplinary mute or permanent ban.
4. Delete Guard's group prompt and private CAPTCHA messages on success, failure, expiry, or departure. Retry cleanup independently without repeating enforcement, and alert admins when cleanup cannot complete. If permissions are missing, stop enforcement and alert rather than processing partial punishment.

## Design boundaries and rollout

- Keep state and scheduled cleanup in a per-group Durable Object. Deduplicate inbound updates and persist each action separately, so retries or restarts do not duplicate mutes or bans.
- Restrict Guard to configured groups and capabilities. Use per-action feature switches and least-privilege Telegram admin permissions. Keep Telegram IDs and minimal moderation records out of public logs; do not store private-chat content.
- Build and verify the policy engine and rolling counters first, then implement challenge state and cleanup, then wire Telegram on a test group. Use log-only mode before enabling production enforcement. Verify duplicate/stale updates, promotion vs. neutral discussion, counterfeit identity, established relationships, appeal reversals, expiry cleanup, and concurrent admin actions.
- The official MissRose service is closed source. Guard will adapt the anti-flood code from Marie, Rose's open-source predecessor, and the CAPTCHA cleanup pattern from JoinCaptchaBot. Source pins and license attribution are on the [development branch](https://github.com/curveyield3/Bots/blob/telegram-guard-security/telegram-bot/functions/security-function/UPSTREAM.md).

References: [MissRose FAQ](https://missrose.org/FAQ/), [MissRose CAPTCHA](https://missrose.org/docs/anti-spam/captchas/), [JoinCaptchaBot](https://github.com/J-Rios/TLG_JoinCaptchaBot), [Telegram Bot API](https://core.telegram.org/bots/api), [Durable Object alarms](https://developers.cloudflare.com/durable-objects/api/alarms/).

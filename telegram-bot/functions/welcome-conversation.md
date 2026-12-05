# YABADABO: Welcome conversations

YABADABO helps a newly verified member start a conversation in the CurveYield DAO. It asks a real question, listens for an answer, and contributes something relevant without turning the introduction into an interview.

## When it posts

- Welcome only the member who passed the current CAPTCHA and whose group access was confirmed. Never welcome members who are pending, failed, expired, or left. A replay or restart must not send a second welcome.
- Draw a question at random from **36 distinct prompts**, each with six spintax renderings, for **216 unique exact questions**. Every opener should be easy to answer on a member’s first day. Ask what brought them here, what they’re curious about, how they like to learn, or what would help them feel at home. Skip questions that presume any knowledge of yields, vaults, lending, or other technical topics. A member can introduce a technical topic later if they want to.
- Never select an exact question used in the **previous 100 welcome attempts**, even when the message was later deleted. Keep that history across restarts. Reserve the question before sending so an ambiguous send also counts. Space out underlying question topics across the previous eight welcomes.

## What counts as an answer

- The welcomed member can use Telegram’s Reply feature, mention the bot, or post a normal message in the same topic. A mention is not required. A normal message must read like an answer: “I’m new to DeFi” counts, but an unrelated “gm,” another person’s message, a forwarded post, or a reply directed at another member does not.
- After a qualifying response, keep the original welcome and reply to what the member said. A new DeFi user might get a choice between learning about vault shares and where yield comes from. Someone talking about a vault exit should get a distinction between TVL and withdrawal availability, not another generic greeting.
- Continue only while the conversation is active and the bot has something new to add. Later turns should favor useful observations over more questions. Stop when the member is done, switches conversations, repeats the same point, or goes quiet. The first implementation caps automatic onboarding replies at three after the welcome, with at most 30 minutes for the session and five minutes between conversational turns. Do not invent live rates or recommend investments.

## Cleanup and privacy

- If the member does not respond in the first **10 minutes after Telegram confirms the welcome**, delete only YABADABO’s recorded welcome message. Never delete a member’s message for not responding. Deleting the welcome does not remove its question from the no-repeat history.
- Keep only the identifiers, timing, question history, and delivery state needed to run the feature. No raw member messages or private chat history are retained for this function. Use the DAO chat and the current topic only; ignore bot-to-bot messages.
- If Telegram does not confirm the welcome, do not send a duplicate or guess which message to delete. Keep the welcome engine separate from community-wide participation and disciplinary moderation.

## Acceptance

Verify pass and access, fail and expiry, duplicate and restart, unanswered cleanup at 10 minutes, wrong member or topic, a direct reply, a normal answer without a tag, a short back-and-forth, a stop on acknowledgement, and at least 1,000 question draws without repeats inside the previous 100. Confirm real Telegram delivery and permissions before declaring the feature live.

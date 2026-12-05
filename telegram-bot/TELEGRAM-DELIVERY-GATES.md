# Telegram bot delivery gates

The delivery target is Phase 7, not the current phase. Status is evidence-based. A draft, local pass, or single live observation does not close a phase. Do not jump past any preceding phase gate.

| Gate | Required acceptance | Current evidence |
| --- | --- | --- |
| 5.1 Scheduled execution | Real repeatable alarms, no new paid schedule | Live markers verified |
| 5.2 Infrastructure | Fresh RPC and expected homepage, verified across independent slots | Live two-sample transitions verified |
| 5.3 Protocol | Verify configuration from fresh, advancing finalized blocks | Deployed; two production observations pending |
| 5.4 Market | Distinct APR/APY, current pinned data, threshold and recovery validation | Sourced and tested in draft; rollout pending |
| 5.5 Incident store | Single durable incident through onset, persistence, and recovery | Pending |
| 5.6 Alert policy | Authorized private canary, precise source evidence, no duplicate public notifications | Pending |
| 6 Controlled operational agent | Deny-by-default permission classes, scoped identity, explicit approvals, replay resistance, safe audit trail, no chat-controlled blockchain authority | Pending |
| 7.1–7.5 Reasoning | Routing, minimal context, logical roles, auditable evidence, and controlled provider failover | Pending |
| 7.6–7.8 Operations | Enforced cost ceilings and telemetry-backed self-monitoring and authenticated dashboard | Pending |
| 7.9 Community validation | Representative live private/authorized canary scenarios and full regression; preserve public read-only behavior and privacy | Pending |

## Verification bar

Independent verification is required for every delegated workstream. Keep live, offline, and proposed evidence separate. Exercise normal and adverse states without real transfer, signing, exposure of private chat data, unsolicited group alerts, or a live load test. Re-run affected baseline regressions at each phase boundary, including health, DM, explicit group reply/mention, ignoring unrelated group messages, correct sourcing, duplicate suppression, rate limits, secret handling, and provider outage recovery. Document exceptions or explicit constraints; don't manufacture evidence to make the table green.


# Private memory rollout

Phase 3.1 adds the database schema and a production-only binding. It does not enable durable conversation writes or widen Telegram access. The existing active chat window remains a separate SQLite Durable Object and still expires after 30 minutes.

- Production schema: `BOT_MEMORY_DB`, `0001_private_memory.sql`. Verify `SELECT version FROM memory_schema` returns 1 before enabling any application code.
- Cloudflare Dashboard applied the initial schema directly. The app-owned schema version is authoritative for this release; do not replay migration 0001 with Wrangler against that production database. Fresh environments can use the Wrangler migration normally.
- Long-lived storage accepts opaque, versioned keys derived from authenticated Telegram updates. Private DMs and the specific private test group have separate key domains. The migration also blocks DM memories in group rows, including updates.
- No raw messages or Telegram identifiers are columns in this database. Deleting a scope cascades to its records. Summaries and curated group entries have a seven-day maximum; explicitly saved DM preferences have a 30-day maximum. The bounds are enforced by the database; automatic purge and the user deletion command are later gates, not yet live.
- The production binding is not reused for preview. No public group access or live APY integration was enabled.
- Verify locally with `node test-memory-scope.mjs`, `node test-memory-schema.mjs`, and the full `npm test` suite.

Stage 3.2 prototype: tested bounded topic-only summaries in a local Workers runtime using real D1 and a SQLite Durable Object. A synthetic acceptance command is restricted to the explicitly configured two-member private test group, and its isolated database row is deleted after the test. It never writes users' chat text. Regular messages are not persisted in D1.

Stage 3.3 opt-in DM commands are disabled unless an explicit private preview owner and a dedicated, non-rotating memory seed are configured. The internal synthetic canary uses unrelated identities and cleans up afterward. Migration 0002 adds a content-free expiring command watermark to prevent stale or duplicate Telegram updates from restoring deleted material. It was applied through the production dashboard and verified before deploying code. Do not replay that migration in production. Before enabling real opt-in writes, configure bounded automatic expiry cleanup and verify with the explicitly opted-in tester. Normal bot behavior and public access stay unchanged.

Stage 3.4 adds an exact, curated group-note registry and a private group retrieval command. The approved documentation-preview announcement can be retrieved only from that two-member test group. Arbitrary chat messages, DM memory, and non-allowlisted notes are not stored or shown.

Stage 3.5 preflight adds silent-by-default relevance classification, a group-specific off switch, and atomic per-group unsolicited response cooldown and cap. The active test group setting is still unset, and Telegram Group Privacy remains on. No ordinary group messages are newly read or retained.

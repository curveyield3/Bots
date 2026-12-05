-- Stage 3.1: schema only. No raw Telegram messages or raw Telegram identifiers.
CREATE TABLE memory_schema (
  version INTEGER PRIMARY KEY CHECK (version = 1),
  applied_at_ms INTEGER NOT NULL
) STRICT;

CREATE TABLE chat_scopes (
  scope_key TEXT PRIMARY KEY CHECK (length(scope_key) = 64 AND scope_key NOT GLOB '*[^0-9a-f]*'),
  scope_kind TEXT NOT NULL CHECK (scope_kind IN ('private_dm', 'private_test_group')),
  created_at_ms INTEGER NOT NULL
) STRICT;

CREATE TABLE chat_summaries (
  scope_key TEXT PRIMARY KEY REFERENCES chat_scopes(scope_key) ON DELETE CASCADE,
  started_at_ms INTEGER NOT NULL,
  ended_at_ms INTEGER NOT NULL CHECK (ended_at_ms >= started_at_ms),
  topics_json TEXT NOT NULL CHECK (length(topics_json) <= 1024 AND json_valid(topics_json) AND json_type(topics_json) = 'array'),
  summary TEXT NOT NULL CHECK (length(summary) BETWEEN 1 AND 1600),
  expires_at_ms INTEGER NOT NULL CHECK (expires_at_ms > ended_at_ms AND expires_at_ms <= ended_at_ms + 604800000)
) STRICT;

CREATE TABLE user_memory (
  scope_key TEXT NOT NULL REFERENCES chat_scopes(scope_key) ON DELETE CASCADE,
  memory_key TEXT NOT NULL CHECK (memory_key IN ('preferred_name', 'communication_preference', 'technical_interest', 'support_topic')),
  value TEXT NOT NULL CHECK (length(value) BETWEEN 1 AND 512),
  consent_at_ms INTEGER NOT NULL,
  expires_at_ms INTEGER NOT NULL CHECK (expires_at_ms > consent_at_ms AND expires_at_ms <= consent_at_ms + 2592000000),
  PRIMARY KEY (scope_key, memory_key)
) STRICT;

CREATE TABLE group_events (
  scope_key TEXT NOT NULL REFERENCES chat_scopes(scope_key) ON DELETE CASCADE,
  event_key TEXT NOT NULL CHECK (length(event_key) = 64 AND event_key NOT GLOB '*[^0-9a-f]*'),
  event_kind TEXT NOT NULL CHECK (event_kind IN ('protocol_update', 'curated_support_note')),
  body TEXT NOT NULL CHECK (length(body) BETWEEN 1 AND 1200),
  recorded_at_ms INTEGER NOT NULL,
  expires_at_ms INTEGER NOT NULL CHECK (expires_at_ms > recorded_at_ms AND expires_at_ms <= recorded_at_ms + 604800000),
  PRIMARY KEY (scope_key, event_key)
) STRICT;

CREATE TRIGGER user_memory_private_dm_only
BEFORE INSERT ON user_memory
WHEN NOT EXISTS (SELECT 1 FROM chat_scopes WHERE scope_key = NEW.scope_key AND scope_kind = 'private_dm')
BEGIN SELECT RAISE(ABORT, 'private_dm_required'); END;

CREATE TRIGGER user_memory_private_dm_only_update
BEFORE UPDATE OF scope_key ON user_memory
WHEN NOT EXISTS (SELECT 1 FROM chat_scopes WHERE scope_key = NEW.scope_key AND scope_kind = 'private_dm')
BEGIN SELECT RAISE(ABORT, 'private_dm_required'); END;

CREATE TRIGGER group_events_private_group_only
BEFORE INSERT ON group_events
WHEN NOT EXISTS (SELECT 1 FROM chat_scopes WHERE scope_key = NEW.scope_key AND scope_kind = 'private_test_group')
BEGIN SELECT RAISE(ABORT, 'private_test_group_required'); END;

CREATE TRIGGER group_events_private_group_only_update
BEFORE UPDATE OF scope_key ON group_events
WHEN NOT EXISTS (SELECT 1 FROM chat_scopes WHERE scope_key = NEW.scope_key AND scope_kind = 'private_test_group')
BEGIN SELECT RAISE(ABORT, 'private_test_group_required'); END;

CREATE TRIGGER chat_scope_identity_immutable
BEFORE UPDATE OF scope_key, scope_kind ON chat_scopes
BEGIN SELECT RAISE(ABORT, 'scope_identity_immutable'); END;

CREATE INDEX chat_summary_expiration ON chat_summaries(expires_at_ms);
CREATE INDEX user_memory_expiration ON user_memory(expires_at_ms);
CREATE INDEX group_event_expiration ON group_events(expires_at_ms);
INSERT INTO memory_schema(version, applied_at_ms) VALUES (1, unixepoch() * 1000);

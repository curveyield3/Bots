CREATE TABLE memory_mutation_watermarks (
  scope_key TEXT PRIMARY KEY CHECK (length(scope_key) = 64 AND scope_key NOT GLOB '*[^0-9a-f]*'),
  event_order INTEGER NOT NULL CHECK (event_order >= 0),
  receipt TEXT NOT NULL CHECK (length(receipt) = 36),
  expires_at_ms INTEGER NOT NULL
) STRICT;
CREATE INDEX memory_mutation_cleanup ON memory_mutation_watermarks(expires_at_ms);

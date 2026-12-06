CREATE TABLE channel_connections (
  partner TEXT PRIMARY KEY,
  property_id TEXT NOT NULL,
  mappings TEXT NOT NULL CHECK(json_valid(mappings)),
  accepting INTEGER NOT NULL DEFAULT 0 CHECK(accepting IN (0,1)),
  secret_hash TEXT,
  updated_at TEXT NOT NULL
);

CREATE TABLE channel_events (
  id TEXT PRIMARY KEY,
  partner TEXT NOT NULL,
  property_id TEXT NOT NULL,
  delivery_id TEXT NOT NULL,
  reservation_id TEXT NOT NULL,
  revision TEXT NOT NULL,
  action TEXT NOT NULL CHECK(action IN ('upsert','cancel')),
  payload TEXT NOT NULL CHECK(json_valid(payload)),
  payload_hash TEXT NOT NULL,
  origin TEXT NOT NULL CHECK(origin IN ('Admin','Adapter')),
  state TEXT NOT NULL CHECK(state IN ('Pending','Imported','Needs review','Ignored')),
  message TEXT NOT NULL DEFAULT '',
  booking_id TEXT,
  received_at TEXT NOT NULL,
  processed_at TEXT,
  UNIQUE(partner,property_id,delivery_id)
);
CREATE INDEX channel_events_received_idx ON channel_events(received_at DESC,id DESC);

CREATE TABLE channel_reservations (
  partner TEXT NOT NULL,
  property_id TEXT NOT NULL,
  reservation_id TEXT NOT NULL,
  booking_id TEXT NOT NULL,
  revision TEXT NOT NULL,
  payload_hash TEXT NOT NULL,
  PRIMARY KEY(partner,property_id,reservation_id)
);

CREATE TRIGGER channel_revision_guard BEFORE UPDATE ON channel_reservations
BEGIN
  SELECT CASE WHEN NEW.revision < OLD.revision THEN RAISE(ABORT,'channel_stale_revision') END;
  SELECT CASE WHEN NEW.revision = OLD.revision AND NEW.payload_hash = OLD.payload_hash THEN RAISE(ABORT,'channel_duplicate_revision') END;
  SELECT CASE WHEN NEW.revision = OLD.revision AND NEW.payload_hash != OLD.payload_hash THEN RAISE(ABORT,'channel_conflicting_revision') END;
END;

CREATE TABLE channel_sync_queue (
  partner TEXT PRIMARY KEY,
  revision INTEGER NOT NULL DEFAULT 1,
  acknowledged_revision INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL,
  acknowledged_at TEXT
);

CREATE TABLE guest_documents (
  id TEXT PRIMARY KEY,
  guest_name TEXT NOT NULL,
  guest_key TEXT NOT NULL,
  phone TEXT NOT NULL DEFAULT '',
  booking_id TEXT REFERENCES bookings(id),
  title TEXT NOT NULL,
  kind TEXT NOT NULL,
  filename TEXT NOT NULL,
  mime TEXT NOT NULL,
  byte_size INTEGER NOT NULL,
  content_hash TEXT NOT NULL,
  storage_key TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL
);

CREATE INDEX guest_documents_guest_idx ON guest_documents(guest_key);

CREATE INDEX guest_documents_date_idx ON guest_documents(created_at DESC, id DESC);

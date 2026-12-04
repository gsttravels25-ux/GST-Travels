CREATE TABLE bookings (
  id TEXT PRIMARY KEY,
  data TEXT NOT NULL CHECK(json_valid(data)),
  updated TEXT NOT NULL
);
CREATE TABLE occupied (
  room TEXT NOT NULL,
  date TEXT NOT NULL,
  booking TEXT NOT NULL REFERENCES bookings(id),
  PRIMARY KEY(room,date)
);
CREATE INDEX occupied_booking_idx ON occupied(booking);
CREATE TABLE preferences (
  id TEXT PRIMARY KEY,
  data TEXT NOT NULL CHECK(json_valid(data))
);
CREATE TABLE login_limits (
  key TEXT PRIMARY KEY,
  attempts INTEGER NOT NULL,
  expires INTEGER NOT NULL
);
CREATE INDEX login_limits_expiry_idx ON login_limits(expires);
CREATE TABLE sessions (
  id TEXT PRIMARY KEY,
  expires INTEGER NOT NULL
);
CREATE INDEX sessions_expiry_idx ON sessions(expires);

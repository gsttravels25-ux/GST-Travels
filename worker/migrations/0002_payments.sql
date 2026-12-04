CREATE TABLE payments (
  id TEXT PRIMARY KEY,
  booking TEXT NOT NULL REFERENCES bookings(id),
  amount_cents INTEGER NOT NULL CHECK(typeof(amount_cents) = 'integer' AND amount_cents != 0),
  kind TEXT NOT NULL CHECK(kind IN ('Payment', 'Refund', 'Opening balance')),
  method TEXT NOT NULL,
  paid_on TEXT,
  reference TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  guest TEXT NOT NULL,
  room TEXT NOT NULL,
  created_at TEXT NOT NULL,
  CHECK((kind = 'Refund' AND amount_cents < 0) OR (kind != 'Refund' AND amount_cents > 0))
);

CREATE INDEX payments_booking_idx ON payments(booking);

CREATE INDEX payments_date_idx ON payments(paid_on, created_at);

INSERT INTO payments(id, booking, amount_cents, kind, method, paid_on, notes, guest, room, created_at)
SELECT 'opening-' || id, id, CAST(ROUND(json_extract(data, '$.paid') * 100) AS INTEGER),
  'Opening balance', 'Unspecified', NULL,
  'Amount paid before payment history was introduced. Original payment date and method are unknown.',
  json_extract(data, '$.guest'), json_extract(data, '$.room'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
FROM bookings WHERE ROUND(json_extract(data, '$.paid') * 100) > 0;

CREATE TRIGGER payments_balance_guard BEFORE INSERT ON payments
BEGIN
  SELECT CASE WHEN
    COALESCE((SELECT SUM(amount_cents) FROM payments WHERE booking = NEW.booking), 0) + NEW.amount_cents < 0
    OR COALESCE((SELECT SUM(amount_cents) FROM payments WHERE booking = NEW.booking), 0) + NEW.amount_cents >
      (SELECT CAST(ROUND(json_extract(data, '$.total') * 100) AS INTEGER) FROM bookings WHERE id = NEW.booking)
    THEN RAISE(ABORT, 'payment_balance_limit') END;
  SELECT CASE WHEN NEW.amount_cents > 0 AND
    (SELECT json_extract(data, '$.status') FROM bookings WHERE id = NEW.booking) = 'Cancelled'
    THEN RAISE(ABORT, 'payment_cancelled') END;
END;

CREATE TRIGGER bookings_payment_guard BEFORE UPDATE OF data ON bookings
BEGIN
  SELECT CASE WHEN CAST(ROUND(json_extract(NEW.data, '$.total') * 100) AS INTEGER) <
    COALESCE((SELECT SUM(amount_cents) FROM payments WHERE booking = NEW.id), 0)
    THEN RAISE(ABORT, 'booking_below_paid') END;
END;

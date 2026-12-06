# Hotel Surya channel manager

Channels now contains a shared booking receiver, partner room mappings, base rates, availability snapshots and a booking activity log. Accepted reservations use the same database records as Guest stays, the calendar, documents and Payments. The visible app refreshes hotel records every 30 seconds; an administrator import refreshes them immediately.

This is the manager and adapter gateway. Native MakeMyTrip, Goibibo, Booking.com, Agoda, Expedia, Airbnb, Cleartrip, Yatra, Trip.com, Traveloka and Tiket.com adapters are not implemented or connected. Each adapter still needs the provider's approved API access, credentials, required certification and implementation against that provider's reservation and inventory APIs. Creating a property or an integration key does not activate a provider connection. Saved partner-page links are bookmarks only.

## Install and configure

1. Apply pending migrations with `npm run db:local`. For production, back up D1, apply `npm run db:remote`, deploy the updated Worker, and deploy the frontend and Netlify functions together. Migration `0004_channel_manager.sql` is required for booking and room-setting writes as well as Channels.
2. Open **Channels**, then choose a partner.
3. Under **Connection**, enter the property ID provided by that partner. Add the partner's room type IDs and names, select the physical Hotel Surya rooms that fulfil each type, and enter the base nightly INR rate. A physical room can appear once within a partner; different partners can sell the same pool.
4. Save the connection. For administrator imports, use **Booking inbox**. For a trusted adapter, generate and copy its integration key, configure that key in the adapter's server-side secret storage, and enable the adapter receiver.
5. Check **Inventory** and **Activity**. Review entries needing attention, resolve the mapping or room conflict, then choose **Retry update**.

Changing a property's ID revokes its key and pauses its receiver. Removing all mappings also pauses its receiver. Replacing a key immediately revokes the old key. Pausing stops adapter inventory requests and reservation deliveries; administrator imports still work. Old events and linked stays remain in history.

## Adapter authentication and routes

The endpoint shown under Connection is on the Cloudflare Worker origin, for example:

```text
https://YOUR-WORKER.workers.dev/channel-gateway/traveloka
```

Use the exact endpoint shown in the app. Each partner has a separate random 256-bit bearer key. Requests require `Authorization: Bearer <integration-key>`. POST requests also require `Content-Type: application/json`. Keys are returned once when generated and only their SHA-256 hashes are saved in D1. Never embed a key in client JavaScript, URLs, saved page links or logs. The hotel-wide Worker secret is not an adapter credential.

The adapter contract is `hotel-surya-adapter-v1`. It is Hotel Surya's format, not a native OTA format. The adapter must translate the provider's messages, authenticate provider webhooks, retrieve modifications and cancellations, retry failed deliveries, and reconcile reservations against the provider periodically. This repository does not run that adapter or a scheduled provider poller.

### Receive reservations

POST a normalized single-room reservation:

```json
{
  "action": "upsert",
  "propertyId": "partner-property-id",
  "deliveryId": "unique-delivery-id",
  "reservationId": "partner-reservation-id",
  "updatedAt": "2026-12-06T14:00:00Z",
  "guest": "Guest name",
  "phone": "",
  "roomTypeId": "partner-room-type-id",
  "roomCount": 1,
  "checkIn": "2027-01-10",
  "checkOut": "2027-01-12",
  "guests": 2,
  "total": 2400,
  "currency": "INR",
  "notes": ""
}
```

Cancellation uses only these required fields:

```json
{
  "action": "cancel",
  "propertyId": "partner-property-id",
  "deliveryId": "different-unique-delivery-id",
  "reservationId": "partner-reservation-id",
  "updatedAt": "2026-12-06T15:00:00Z"
}
```

`updatedAt` must be the provider's reservation modification timestamp, including its timezone. Keep it unchanged when retrying. Use the same `reservationId` for all versions of that reservation and a stable `deliveryId` for retries of one delivery. Do not substitute the time the adapter received the event: it would make old source data appear newer. If the provider cannot supply reliably ordered versions, the adapter needs an ordering/reconciliation strategy before live use.

Responses contain `{ "ok": true, "event": { ... } }`. Check `event.state`:

- `Imported`: the stay and inventory were updated atomically.
- `Ignored`: the same or an older version was already applied, or a cancellation was recorded before its reservation arrived.
- `Needs review`: the event was durably stored, but no stay changes were applied. The message explains the conflict. It remains in Activity for an administrator to resolve and retry.
- `Pending`: stored and awaiting processing. Redelivering the same event resumes processing.

A repeated delivery ID with changed content returns HTTP 409. Invalid fields return 400 before event creation. Wrong keys return 401; a paused receiver returns 503. Requests are limited to 64 KB. Adapter code must distinguish transport/validation failures from durable review events, and must not report a review event as an applied booking.

Reservation versions are keyed by partner, property ID and reservation ID. Older versions are skipped. Different content with the same modification timestamp needs review. A database revision guard and atomic booking transaction prevent concurrent deliveries from duplicating or rolling back a newer reservation. Unknown cancellations record a version tombstone so that an older reservation cannot appear afterward.

### Read and deliver inventory

GET the same endpoint with `?start=2027-01-01&days=31`. `days` is 1–31, default 7; dates are hotel calendar dates in India. The response includes partner, property ID, currency, global inventory revision and daily inventory:

```json
{
  "contract": "hotel-surya-adapter-v1",
  "partner": "Traveloka",
  "propertyId": "partner-property-id",
  "currency": "INR",
  "revision": 4,
  "inventory": [
    { "date": "2027-01-01", "roomTypeId": "double", "name": "Double rooms", "rate": 1200, "total": 4, "available": 3 }
  ]
}
```

Confirmed and checked-in stays consume physical room nights. Checked-out and cancelled stays release them. Rooms marked Cleaning or Maintenance are excluded from channel availability on every date until marked Ready. Housekeeping flags do not create dated closures in the manual hotel calendar. A zero-value maintenance stay can block specific dates.

Every booking or room-setting save marks all configured partners' inventory as changed. Mapping/rate edits mark that partner's inventory as changed. The inventory revision is global per partner, not per requested date window. An adapter must define its provider-supported booking horizon, retrieve and successfully deliver all windows in that horizon, and verify a consistent revision across them before acknowledging that revision. If it changes during delivery, fetch and deliver the latest inventory again. Acknowledging a seven-day view alone does not mean later dates have been synchronized.

After the provider successfully accepts all inventory for that revision, POST:

```json
{ "action": "ack", "propertyId": "partner-property-id", "revision": 4 }
```

The acknowledgement records the adapter's report; this manager does not independently verify the provider's inventory. An old acknowledgement cannot clear a newer revision; a future revision is rejected. Outbound delivery, scheduling, retries, rate-plan mapping, provider-specific restrictions, taxes, meal plans, allotment rules, and stop-sell messages belong in the adapter and are not implemented here. Base rates are static per mapped room type and are not a dated revenue-management system.

## Operational limits

- Only INR and stays of up to 365 nights are accepted. Double rooms hold up to two guests; Triple rooms up to three. Capacity or availability conflicts go to review.
- Multi-room reservations are saved to the review inbox without allocating rooms. Automated splitting and linked group cancellations are not implemented. Resolve these with the provider and record individual stays with unique references; do not retry an unsplit multi-room event expecting automatic allocation.
- New imports are Confirmed and unpaid. OTA collection and commission information do not create ledger payments. Record actual settlements through Payments.
- Updates retain existing payments, attached documents, notes and the hotel's check-in/check-out status. A total below payments cannot be saved. Guest identity changes that invalidate attached documents need review.
- A guest already checked in or out cannot be automatically cancelled or moved to another room. A reservation cancelled in Guest stays cannot be automatically reinstated.
- Imported records use a deterministic booking ID per source reservation. Existing manually entered records with a matching reference are not automatically merged. Reconcile pre-existing manual OTA bookings before enabling a live adapter to avoid duplicates.
- Activity has 10/20-item pages. Payloads contain private guest details and require an administrator session. Events are retained; scheduled retention and external alerting are not implemented.
- There is no provider-side inventory lock. Provider delivery delays can still cause overbooking across channels. A conflict is retained for review; the manager never silently overwrites another stay.

## Administrative API

The browser uses `/api/channel-manager`, protected by the existing signed administrator session and same-origin POST policy. Netlify proxies to the Worker's authenticated `/channel-manager` endpoint. GET accepts `partner`, `limit` (10 or 20), `offset` and `start`. POST actions are `save-connection`, `rotate-key`, `toggle-receiver`, `import-event` and `retry-event`. Partner secrets are never included in normal configuration responses.

## Verification

Run `npm test` and `npm run build`. The isolated D1/Worker tests cover scoped keys, administrator access, revisions and concurrent deliveries, cancellation tombstones, conflict rollback/retry, payment and document preservation, shared availability, acknowledgements and pagination. They do not prove compatibility with a native OTA API. Provider sandbox and end-to-end certification checks are required for each future adapter.

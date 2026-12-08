# Verification report

PDF and Excel export update validated on 8 December 2026:

- `npm run build`: passed. Export libraries are loaded when an export is requested.
- `npm test`: 112 passed, 0 failed. Export coverage includes all filtered check-outs across pagination, exact paise balances, signed refunds, unknown opening dates, real XLSX packages, literal spreadsheet text, typed dates and amounts, and a 2,500-record workbook.
- Generated guest and payment PDFs were rendered with Poppler and visually reviewed for Hotel Surya branding, website colors, Latin/Hindi text, wrapped cells, repeating headers, footers and page numbers. Independent PDF extraction confirmed every record in a 35-row register and every phrase of a payment note continued across four pages.
- The bundled PDF fonts cover Latin and Devanagari text. Unsupported characters produce an actionable error directing the user to Excel, which preserves the original text.
- `npm audit --omit=dev`: no known production dependency vulnerabilities.
- Browser interaction checks remain unverified: the browser access host and native computer-use connection were unavailable. Real browser downloads, responsive export controls, and the large-export blob worker should receive a browser smoke test before deployment.
- No production deployment or database migration was performed.

Payment and customer document updates validated on 4 December 2026 in an isolated development environment.

- `npm run build`: passed (TypeScript + Vite production bundle).
- `npm run worker:check`: passed (Cloudflare Wrangler dry-run bundle).
- All three database migrations, including opening-balance backfill, balance triggers and document metadata: passed against an isolated D1 emulator. Local app activation is separate from these tests; production databases were not changed.
- `npm test`: 71 passed, 0 failed using the actual Worker code and Cloudflare's local D1/R2 emulators plus a local scanner bridge with simulated hardware responses.

Tests cover: the exact 18-room floor plan; valid and invalid calendar dates; unauthorized Worker access; booking persistence; overlap rejection; checkout-day boundaries; cancellation and rebooking; competing simultaneous reservations; rollback after a conflicting edit; checkout inventory release; long stays; monetary and capacity validation; room-setting persistence; unauthenticated Netlify API rejection; login/session/logout; invalid passwords and cross-site requests; login throttling; tampered or expired sessions; fail-closed missing configuration.

Payment coverage includes preserved opening balances with unknown dates, initial payments, partial and final payments, refunds with paise precision, invalid input rejection, overpayment and excessive-refund rejection, idempotent and concurrent retries, competing payments, stale reservation edits, concurrent stay-total reductions, cancellation/refund history, rollback of initial payments after a booking conflict, and authenticated payment writes with origin protection. Payment CSV checks preserve negative refund amounts and escape untrusted spreadsheet formulas. Existing loopback-origin tests also pass.

Document coverage includes private R2 file round-trips, normalized and literal customer-name search, same-name guest metadata, upload validation, the 3 MB boundary through the authenticated proxy, repeated/concurrent uploads, pagination, missing storage/migration messages, and download authentication. Scanner bridge checks cover exact app origins, pairing codes, CORS, host validation, input validation, opaque device IDs, competing requests and recovery after hardware errors.

PDF merge checks cover mixed JPEG/PNG and multi-page PDFs, file order, page sizes and rotations, image page orientation, preservation of a single original PDF including form values, unreadable/encrypted/interactive files, empty PDFs, input/page/output limits and filenames. A combined PDF is uploaded and retried through the authenticated API, found as one customer record and downloaded with its complete page sequence intact. Merging uses a lazy-loaded browser library; no new database migration is needed for this update.

Upload-response checks cover empty/truncated/HTML responses, HTTP error statuses, preservation of server error messages and positive save confirmations. HTTP transport tests accept the maximum PDF payload, reject oversized normal/chunked requests with JSON errors, and recover from handler/stream failures. A maximum-size document also saves and downloads through the complete local HTTP, authenticated API and private Worker path. Local API code now reloads automatically under `npm run dev`.

Check-in attachment checks require a document before saving Checked in entries, retrieve saved attachments by entry, preserve selections through older clients and checkout, reuse files for returning guests, reject invalid/missing/different-customer selections, and roll back attachment changes after a room conflict. Attachment filters remain authenticated. Assignments use existing booking JSON; this change adds no migration. The shared upload dialog is rendered outside the reservation form and stops submit propagation so saving an attachment does not submit the stay.

Local activation was completed after approval: `0003_guest_documents.sql` applied successfully, and the verified hotel development process was restarted. Live local checks returned HTTP 200 for the app and document metadata, with authenticated document routes correctly rejecting unsigned requests. Requests above the obsolete 64 KB limit now reach the updated API instead of being rejected by the old server. The R2 binding is present. No real guest document was uploaded during these checks; saved uploads are covered by isolated integration tests.

Windows WIA discovery was run on this PC and returned zero scanners. Physical scanning could not be verified without a connected WIA scanner. Device transfers are tested with simulated responses, not a physical scan.

Visual and interactive browser QA could not run because both the browser access host and native computer-use connection were unavailable in this session. Desktop/mobile layout, focus behavior, multiple-file selection, reordering/removal, browser image preparation, entry selection, the upload dialog within check-in, scanner browser permissions, filters and downloads should receive a browser smoke test before production rollout.

No production resources were created in the customer's Netlify or Cloudflare accounts. Real-account deployments, custom domains, billing limits and live OTA integrations were not tested or activated. The Netlify handler was tested directly against the Worker emulator; Netlify's live infrastructure and browser flows should be verified with the smoke-test instructions after deployment.

Test data is not included in the ZIP. Existing ChatGPT-hosted hotel records are not included or migrated. The dependency lockfile is included for reproducible installation.

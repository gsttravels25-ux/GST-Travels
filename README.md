# Hotel Surya — Netlify + Cloudflare D1

This is the portable source-code version of Hotel Surya's reservation application.

**Netlify hosts the React website and login/API functions. Cloudflare hosts a private Worker API, the D1 database and private R2 document files.** You do not need ChatGPT sign-in. This package does not change the existing ChatGPT-hosted application.

Open `DEPLOYMENT-GUIDE.html` in your browser for a readable version of these instructions. Run commands from the extracted `hotel-surya-netlify` directory unless a step says otherwise.

## What works

- All 18 rooms: Ground 4 Double; Floor 1 3 Double + 1 Triple; Floor 2 2 Double + 2 Triple; Floor 3 4 Double; Floor 4 2 Double.
- Room calendar, floor dashboard, reservation search and PDF, Excel (.xlsx) and CSV exports.
- Create, edit and cancel bookings; record check-in / check-out.
- Payments page with room balances, partial or full payments, refunds, and searchable payment history with PDF, Excel and CSV exports. These are records, not payment processing.
- Private customer document uploads, Windows scanner detection and single-page scanning, and old-document lookup while entering a guest name.
- Server-side room/night conflict protection using a database unique key and transaction.
- Rename room labels, set default nightly rates and housekeeping flags.
- Admin login, HttpOnly session cookies, logout revocation and durable login-attempt limits.
- Saved server data usable across devices.
- Channels manager with separate partner pages, room mappings and base rates, a secure adapter gateway, shared inventory, a paginated reservation inbox, and conflict review/retry.

**Native OTA adapters are not connected.** The Channels manager accepts normalized reservation updates from a trusted adapter or administrator and updates Guest stays and room inventory together. A partner's approved API access and a provider-specific adapter are still needed to receive actual OTA messages and publish inventory. Adding a property ID, link or key alone does not connect a platform. See [channel manager setup and adapter contract](docs/channel-manager.md).

This version has one administrator account, not separate staff roles. Housekeeping flags exclude rooms from channel inventory until Ready, but do not block manual calendar reservations. It has no payment gateway, automated invoices, restaurant POS, native provider adapters or automated backups. Room numbers are provisional. Capacity is assumed to be 2 guests for Double and 3 for Triple. Rates are unset initially.

## 1. Install the tools

Use a supported Node.js **22 LTS** release (22.13 or newer; install the newest 22.x patch) from https://nodejs.org/en/download. Install Git from https://git-scm.com/downloads if you will use terminal Git commands. You also need your own Cloudflare, Netlify and GitHub accounts.

On Windows, extract the ZIP to a simple path, for example:

```text
E:\hotel-surya-netlify
```

Open Command Prompt in that folder:

```bat
cd /d E:\hotel-surya-netlify
node -v
npm -v
npm ci
npm run setup
```

If using PowerShell and scripts are blocked, use `npm.cmd` and `npx.cmd` instead of `npm` and `npx`. You do not need to change your execution policy. Reopen the terminal after installing Node if `npm` is not recognized.

The setup script asks you to choose an admin username and password. Use a strong, unique password of at least 14 characters. **Input is visible in your local terminal.** The script writes:

- `.env`: local development settings, password hash, session secret, Worker API secret.
- `worker/.dev.vars`: the same Worker API secret for local Cloudflare development.

The password itself is not saved. The files are excluded by `.gitignore`. Never upload them to GitHub, paste them into this chat, or share screenshots of them. Keep a secure copy of the values in your password manager.

To inspect your generated values locally on Windows:

```bat
notepad .env
```

The default username is `admin` only if you accepted that prompt. **There is no default password.**

## 2. Test locally (recommended before deploying)

```bat
npm run db:local
npm run dev
```

After all services are ready, open **http://localhost:5173** and sign in with your chosen username/password. The command starts the Vite frontend, a local Netlify-compatible API and a local Cloudflare Worker.

Use `localhost`, not `127.0.0.1`, for the browser URL unless you also change `APP_ORIGIN`. Press Ctrl+C to stop. Initial Worker startup can take a few seconds; refresh the page if you opened it too early.

Local data is under `.wrangler` / `worker/.wrangler` and is separate from the live Cloudflare database. Test reservations are never automatically copied to production.

Check the application:

```bat
npm test
npm run build
npm run worker:check
```

The automated tests use an isolated local D1 emulator. They do not need your Cloudflare credentials or touch a live database. `worker:check` bundles the Worker without publishing it. A successful frontend build alone does not prove the live database is connected.

## 3. Create the Cloudflare D1 database

From the project root:

```bat
npx wrangler login
npx wrangler d1 create hotel-surya-db
```

Complete Cloudflare sign-in in your own browser. Copy the returned **database_id**.

Open `worker/wrangler.toml`. Replace only the placeholder ID:

```toml
[[d1_databases]]
binding = "DB"
database_name = "hotel-surya-db"
database_id = "PASTE-YOUR-ACTUAL-DATABASE-ID-HERE"
migrations_dir = "migrations"
```

Keep `binding = "DB"`. It must match the Worker code. The database ID identifies your database; it is not your API secret. If this database name already exists, use `npx wrangler d1 list` and select the intended database rather than creating a duplicate.

Apply the SQL migration to the **remote** database:

```bat
npm run db:remote
```

Review Wrangler's target database and confirm the migrations when prompted. They create `bookings`, `occupied`, `preferences`, `login_limits`, `sessions`, `payments` and `guest_documents`. They contain no sample guests or passwords. Use the migration command rather than creating these tables by hand. To view tables, open the Cloudflare dashboard and go to **Storage & databases → D1 → hotel-surya-db** (dashboard labels may vary).

Before deploying the Worker, create its private document bucket once:

```bat
npx wrangler r2 bucket create hotel-surya-documents --config worker/wrangler.toml
```

If the bucket already exists in your account, reuse it. Keep public access disabled. `worker/wrangler.toml` binds this bucket as `DOCUMENTS`; the `DB` binding remains unchanged. Local development uses a local R2 emulator and does not require creating a remote bucket. See [Cloudflare's bucket setup](https://developers.cloudflare.com/r2/buckets/create-buckets/).

## 4. Deploy the Cloudflare Worker and set its secret

```bat
npm run worker:deploy
```

Wrangler returns a URL similar to:

```text
https://hotel-surya-api.YOUR-SUBDOMAIN.workers.dev
```

Copy the **actual URL**. Do not copy the example literally. On first use, Cloudflare may ask you to configure a `workers.dev` subdomain.

Then set the secret:

```bat
npx wrangler secret put WORKER_API_SECRET --config worker/wrangler.toml
```

When asked for the value, paste **only the value** after `WORKER_API_SECRET=` from your local `.env`. Do not paste the variable name or add quotation marks. The same value will go into Netlify later.

The first deployment returns setup errors until this secret is installed; it does not expose hotel records. `wrangler secret put` applies the secret to the Worker deployment. If you changed code or bindings afterward, run `npm run worker:deploy` again.

Opening the Worker URL in a browser will show `Unauthorized` once configured. **That is expected.** Browsers must access the Netlify app; they must not connect to D1 or hold the Worker secret directly.

## 5. Put the source in a private GitHub repository

Create an empty **private** GitHub repository named `hotel-surya-manager`. Do not add a README on GitHub if you are following these commands.

```bat
git init
git add .
git status
```

Before committing, verify that `.env`, `worker/.dev.vars`, `node_modules`, `.wrangler` and `.worker-build` are not staged. This package includes a `.gitignore` for them.

```bat
git commit -m "Hotel Surya Netlify and Cloudflare application"
git branch -M main
git remote add origin https://github.com/YOUR-USERNAME/hotel-surya-manager.git
git push -u origin main
```

Replace `YOUR-USERNAME` with your real GitHub username. Complete GitHub authentication using Git or GitHub Desktop; do not put a personal access token in the source code or remote URL.

Alternatively, use GitHub Desktop to add this local folder, review excluded files, commit and publish it as a private repository.

## 6. Create the Netlify project

In Netlify:

1. Choose **Add new project / Import an existing project**.
2. Connect GitHub and select your private `hotel-surya-manager` repository.
3. Use branch `main`.
4. Leave the base directory empty when `package.json` and `netlify.toml` are at the repository root.
5. Set build command to `npm run build`.
6. Set publish directory to `dist`.
7. The functions directory is `netlify/functions`; `netlify.toml` already configures it.
8. Deploy the project and copy its actual HTTPS address, for example `https://YOUR-SITE.netlify.app`.

The first deployment may show a configuration message. That is expected until the next step. You can rename the Netlify project now; use its final URL for `APP_ORIGIN`.

**Do not drag-and-drop only the `dist` folder into Netlify.** That uploads the frontend without the required serverless functions. Use the full repository build, or the optional full CLI deployment described below.

## 7. Add these six environment variables in Netlify

Open your Netlify project → **Project configuration → Environment variables**. Add the following for the **Production** context, with the **Functions/runtime** scope if scope selection is offered. If your plan shows only all scopes, that is acceptable. Do not put secrets in `netlify.toml` or use a `VITE_` prefix.

| Variable | Production value |
| --- | --- |
| `APP_ORIGIN` | Your exact Netlify HTTPS origin, e.g. `https://YOUR-SITE.netlify.app`; no trailing slash or path |
| `WORKER_API_URL` | The actual Worker HTTPS origin returned by Wrangler; no trailing slash or `/hotel` path |
| `WORKER_API_SECRET` | Same generated value used for Cloudflare's `WORKER_API_SECRET` secret |
| `SESSION_SECRET` | Generated `SESSION_SECRET` value from your local `.env` |
| `ADMIN_USERNAME` | Username chosen during setup |
| `ADMIN_PASSWORD_HASH` | Entire generated hash beginning `scrypt:` from your local `.env` |

For each row, paste the value without the `KEY=` prefix and without quotation marks. Mark secret values as sensitive where Netlify offers that option.

If the login page reports **Server setup is incomplete**, one or more of these six variables is missing or empty in the deployed Function. The updated warning lists their names without showing any values. The local `.env` file is not automatically uploaded to Netlify. Add the values in the project's environment settings, check that they apply to the deployment context and include **Functions** (or all scopes), then create a new deploy. Setting values only for Builds is insufficient. Use the generated hash for `ADMIN_PASSWORD_HASH`, not your plain password.

`APP_ORIGIN` and `WORKER_API_URL` in your local `.env` can remain the localhost values for development. **The production values are set separately in Netlify.**

After saving, go to **Deploys → Trigger deploy → Deploy project**. Environment changes need a new deployment to apply to deployed functions. Use the production URL for login; deploy-preview URLs are not authorized by a production `APP_ORIGIN`.

## 8. Verify the live deployment

From your computer:

```bat
npm run check:deploy -- https://YOUR-SITE.netlify.app
```

Replace the URL. This checks that the frontend loads and that unauthenticated API requests are blocked. It does not log in or create data.

Then use your browser:

1. Open the Netlify URL. Sign in with the username and the original password you chose, **not the password hash**.
2. Check the floor layout and rename rooms under **Rooms & floors → Manage room**.
3. Add a clearly labelled test booking with a test amount.
4. Refresh the page and verify the reservation persists.
5. Try another booking for the same room and overlapping dates. It should be rejected.
6. Edit the original reservation to `Cancelled`. Verify availability returns.
7. Test sign-out. A logged-out visitor must not be able to read `/api/hotel`.
8. Open the app on another device, sign in, and verify the same saved records appear.

Cancelled test reservations remain in the register for history; there is no permanent-delete button. You may filter them out. The package contains no actual Hotel Surya guest data.

## Room payments and payment history

Open **Payments** in the sidebar to review outstanding, unpaid, paid or cancelled reservations. Record a payment against a stay with its amount, method, date, optional receipt/reference and notes. Cash, UPI, Card, Bank transfer, OTA and Other are supported. Partial payments reduce the balance immediately. Use **History** on a room balance, or **Payments & history** inside a reservation, to see that stay's transactions.

The **Payment history** tab supports guest/room/reference search, room and transaction-type filters, payment date ranges, and export of the filtered history. Payments and refunds remain in the ledger. Correct a payment by recording a refund; cancelling a booking preserves its history and permits refunds only. Refunds record money you have already returned to the guest.

Use **Export PDF**, **Export Excel**, or **CSV** in Guest stays, Payments (both Room balances and Payment history), or Settings. Guest stay exports include every result in the current category and search, including all check-out pages. Payment exports follow the current search, room, status/type, date and reservation filters. Settings exports the complete guest stay register. PDF reports include Hotel Surya's name, sun mark, green/cream/gold website colors, totals, generation time in India, repeating table headings and page numbers. Excel downloads are real `.xlsx` workbooks with numeric amounts, date cells and phone numbers preserved as text. Reports are generated in the browser; exporting does not modify saved records or include customer document files.

The new `0002_payments.sql` migration preserves existing paid amounts as **Opening balance** entries. Their original dates and methods are unknown, and date filters exclude those entries. An initial amount paid when creating a reservation is recorded with today's India date and an unspecified method. Use Payments for later transactions with a specific method. Existing reservations' paid totals are calculated from the ledger and cannot be overwritten in the reservation form.

**For an existing installation, apply the new migration before using the updated app:** run `npm run db:local` for local development. For production, back up D1, run `npm run db:remote`, deploy the updated Worker with `npm run worker:deploy`, then deploy the updated frontend. This feature does not connect a payment gateway or charge guests.

## Customer documents and Windows scanning

Open **Documents** to select one or more JPEG, PNG or PDF files. You can mix images and PDFs, add more files with the picker, and add scanned pages to the same selection. Review the image thumbnails and filenames, use **Up** / **Down** to arrange files, and remove any unwanted files. Enter the customer name, optional phone number, title and type, then choose **Save as one PDF**. Every page from each PDF is included in file order; each image becomes a complete PDF page.

Select up to **20 files**, at most **10 MB each** and **30 MB in total**, with no more than **100 output pages**. The final saved PDF must be **3 MB or less**. If it is larger, remove files or use smaller source PDFs/images. Images are oriented using their metadata and fitted to portrait or landscape A4 pages without cropping. Large images are resized and saved as JPEG pages to keep the PDF manageable. Existing PDF pages keep their page sizes and rotations. A single PDF is saved unchanged; encrypted PDFs must be unlocked, and PDFs with interactive form fields need a standard PDF copy before combining with other files.

Use the customer-name search to find and download older documents. In a reservation form, entering at least two letters of the guest name automatically searches previous documents directly beneath the name and phone fields. Check the phone number when two guests share a name; documents are not automatically assigned to another person or stay.

Documents are stored in the private `DOCUMENTS` R2 bucket, with searchable metadata in D1. File downloads require the same administrator session as bookings. Files are combined in the browser, and only the final PDF is uploaded. Previously saved images and PDFs remain downloadable. No external merge, OCR or document-analysis service receives the files.

### Assign documents to a check-in entry

In **New reservation** or **Manage reservation**, enter the guest name and phone number. The **Entry documents** section supports:

- **Upload & attach:** choose PDFs/images, combine them in the chosen order, then choose **Save and attach PDF**. The guest details are filled from the entry form.
- **Scan & attach:** capture one or more scanner pages and save the combined PDF for the entry.
- **Previous documents:** select **Use for entry** on a saved document after checking its guest name and phone. A returning guest can explicitly reuse the same file for another stay.

Click **Save reservation** to save the guest/stay data and selected document IDs together. A **Checked in** entry requires at least one valid document; a **Confirmed** reservation may be saved before documents are collected. Existing entries show their selected attachments when reopened, with private download controls, and the reservation register shows the attachment count. Checkout and ordinary edits preserve the document selection.

The document and guest names must match, and phone numbers must match when both are supplied. Case, extra spaces and common country-code formatting are handled. A failed reservation save leaves the selected files available for retry; uploaded documents also remain in the customer library. Assignments are stored in the existing booking record, so this update needs no new database migration. Deploy the updated Worker and frontend together for production.

### Activate on an existing installation

- **Local:** run `npm.cmd run db:local`, then restart `npm.cmd run dev`. This applies pending migrations, including `0003_guest_documents.sql`, and starts local D1/R2 storage.
- **Production:** back up D1, create or reuse the private `hotel-surya-documents` R2 bucket, run `npm.cmd run db:remote`, deploy the updated Worker, and redeploy the Netlify frontend/functions. No new Netlify secrets are needed. Keep the updated `netlify.toml` because it allows the app to contact the scanner helper on loopback.

### Scan from a scanner connected to the Windows PC

1. Connect the scanner, turn it on, and install the manufacturer's **WIA** scanner driver. The scanner must be visible to Windows Image Acquisition. Devices that expose only TWAIN require scanning in their own software and uploading the resulting file. Discovery uses [Windows WIA DeviceInfos](https://learn.microsoft.com/en-us/previous-versions/windows/desktop/wiaaut/-wiaaut-idevicemanager-deviceinfos).
2. Keep the app running. Open a second terminal in this project folder on the Windows PC and run:

   ```bat
   npm.cmd run scanner
   ```

   This allows `http://localhost:5173`. If your browser uses `http://127.0.0.1:5173`, run `npm.cmd run scanner -- --origin http://127.0.0.1:5173` instead. For the live site, use its exact HTTPS origin:

   ```bat
   npm.cmd run scanner -- --origin https://YOUR-SITE.netlify.app
   ```

3. Keep the helper terminal open and copy its **pairing code**. In **Documents → Scan document**, paste that code and choose **Detect scanners**. Allow local/loopback network access in the browser if asked. Use a current Windows Edge or Chrome; browser permission requirements are described in [Chrome's local network access guide](https://developer.chrome.com/docs/modern-web-guidance/guides/security/local-network-access).
4. Select a detected scanner and Color or Grayscale. Place one page in the scanner's default input source and choose **Scan one page**. The helper requests 200 DPI; a driver may use its own defaults. The scan is returned as JPEG through [WIA transfer](https://learn.microsoft.com/en-us/previous-versions/windows/desktop/wiaaut/-wiaaut-iitem-transfer).
5. Review the image in the file list. Choose **Scan another page** to append more pages, or switch to **Upload file** to add existing PDFs/images. Arrange the files, enter the customer details and choose **Save as one PDF** to save the complete selection as one customer document.

The helper listens only on `127.0.0.1:17891`, accepts only the configured website origin, and requires a fresh pairing code each time it starts. Codes remain in app memory, not browser storage. Device identifiers are sent to the bundled PowerShell scanner code as JSON data. No scanned files are left in temporary folders. Stop the helper with Ctrl+C when finished; it is not installed as a Windows service.

If no device is found, check the USB/network connection, WIA driver and Windows Image Acquisition service. If a scan is over 3 MB, try Grayscale or create a smaller scan in the scanner software. The helper captures one page per request and does not perform OCR.

## 9. Optional: deploy Netlify from the CLI instead of GitHub

A Git-connected deployment is easier to maintain. If you prefer CLI deployment, run:

```bat
npx netlify-cli login
npx netlify-cli init
```

Create or link the correct project. Set the six environment variables in that project's Netlify dashboard as described above. Then run:

```bat
npm run build
npx netlify-cli deploy --prod --dir=dist --functions=netlify/functions
```

Run from the full source directory containing `netlify.toml`, `server` and `shared`, not inside `dist`. The CLI must bundle the functions and their imports. Use the final production URL as `APP_ORIGIN`, then redeploy if you changed it. You can also use `npx netlify-cli dev` for Netlify's own local emulator; run the local Worker separately and set `APP_ORIGIN` to the URL it reports.

## 10. Updating the app

For frontend or Netlify function changes:

```bat
npm test
npm run build
git add .
git commit -m "Update Hotel Surya"
git push
```

A Git-connected Netlify project rebuilds on push. Cloudflare does **not** automatically redeploy from that Netlify build.

For Worker changes:

```bat
npm test
npm run worker:check
npm run worker:deploy
```

For a database schema change, create a **new numbered SQL migration**, test it on a separate local/staging database, back up production and run `npm run db:remote`. Do not rewrite an already-applied migration. Never rerun a destructive schema reset against live bookings.

## 11. Password reset and secret rotation

Forgot the admin password? Run locally:

```bat
node scripts/password-hash.mjs
```

Choose a new strong password. Copy the resulting `ADMIN_PASSWORD_HASH` value into Netlify, replace the old value and redeploy. Also update your local `.env` if you want the local app to use the same password. Existing login tokens become invalid because they are tied to the configured password hash.

To invalidate all sessions without changing the password, generate a new session secret locally:

```bat
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

Put the result in Netlify's `SESSION_SECRET` and redeploy. Keep it private. Sign out also revokes that individual session in D1; sessions expire after 12 hours.

To rotate the Worker secret, update Cloudflare's secret and Netlify's `WORKER_API_SECRET` to the same new value, then redeploy Netlify. The app may be temporarily unavailable between the two changes.

## 12. Backups and existing data

The new database starts empty. This ZIP contains source code, not a copy of the ChatGPT-hosted database. Existing bookings are **not automatically migrated**. If you have started using the earlier app, export its reservations first and re-enter/check them in the new app before switching operations. There is no CSV import feature in this version.

You can export guest stays as PDF, Excel or CSV. These reports are **not a full database backup**. For a full D1 SQL export, run:

```bat
mkdir backups
npx wrangler d1 export hotel-surya-db --remote --config worker/wrangler.toml --output=backups/hotel-surya-backup.sql
```

Use a different dated filename for each backup. The export contains guest records and session data: store it securely, never commit it to GitHub, and rotate `SESSION_SECRET` after restoring a backup. Test restores into a separate empty D1 database before relying on them. Cloudflare also offers D1 Time Travel; retention and limits depend on your plan. Backups are not scheduled automatically by this app.

The D1 SQL export includes document metadata, but **not the original files in R2**. Back up the private R2 bucket separately and preserve its object keys alongside the D1 backup. Reservation CSV and payment CSV exports also do not contain scanned files.

## 13. Using your own domain

Add your domain through Netlify's domain settings and follow its DNS instructions. After HTTPS is working, change Netlify's `APP_ORIGIN` to the exact canonical domain, e.g. `https://manager.example.com`, and redeploy. Set the canonical/primary domain and redirect other names to it; do not expect login POSTs from multiple origins to work without changing the server's origin policy. The Worker can remain on its `workers.dev` URL.

## Troubleshooting

| Problem | Check |
| --- | --- |
| `npm` not recognized | Install Node 22 and reopen the terminal. |
| `npm.ps1` / `npx.ps1` blocked | Use Command Prompt or `npm.cmd` / `npx.cmd` in PowerShell. |
| `Server setup is incomplete` | Set all six Netlify variables, enable Functions/runtime scope, and redeploy. |
| `Server security configuration is invalid` | Secrets must be at least 32 characters. Use the generated hash. Use HTTPS origins in production. |
| `Request origin does not match APP_ORIGIN` | Match the browser's exact scheme and domain; no trailing slash. Check custom domains and preview URLs. |
| Login succeeds but the dashboard says `Please sign in` inside Netlify's preview | Open the live app in its own browser tab and sign in there. The app uses a Strict session cookie, which cross-site embedded previews can block. The updated frontend confirms the saved session before opening the dashboard. |
| `Worker secret does not match Netlify` | Set the exact same Worker API secret on both services. |
| `Cannot reach the Cloudflare Worker` | Check Worker URL, deployment, account restrictions and Worker logs. |
| `Database operation failed` | Check D1 binding `DB`, real database ID and successful remote migrations. |
| `Unexpected token <` / HTML instead of JSON | Functions were not deployed, or API routing was overwritten. Deploy the full project, not just `dist`. |
| Empty/invalid JSON response while saving documents locally | Stop the old `npm run dev` process with Ctrl+C, apply pending migrations with `npm.cmd run db:local`, then restart `npm.cmd run dev`. The old API may still have the 64 KB request limit and no document routes. Updated development runs reload the API automatically after source edits. |
| `Too many login attempts` | Wait 15 minutes. The limit applies to the client IP, including successful login attempts. |
| Local tests succeed but live data is absent | Local D1 and remote D1 are separate. Run remote migrations; local records do not transfer. |
| Room shows cleaning but can still be reserved | Cleaning flags are reminders. For a dated closure, add a zero-value maintenance reservation; this is a workaround, not a separate room-block module. |
| Online platforms do not update | Native OTA adapters and provider-approved credentials are still required. Configuring a Channels property/key only prepares the adapter gateway. |
| Channel manager asks for migration 0004, or booking saves fail after update | Apply pending D1 migrations, then deploy the updated Worker and frontend together. |

## File map

| Path | Purpose |
| --- | --- |
| `src/App.tsx` | Dashboard, calendar, reservations, rooms and settings |
| `src/Payments.tsx` | Room balances, payment/refund forms and payment history |
| `src/Documents.tsx` | Document uploads, customer lookup and scanner controls |
| `src/Channels.tsx` / `src/ChannelManager.tsx` | Partner pages, connections, mappings, inventory and booking activity |
| `src/main.tsx` | Login screen and app entry |
| `src/styles.css` | Responsive styling |
| `shared/hotel.js` | Exact room inventory, sources and date helpers |
| `netlify/functions/api.mjs` | Netlify function entry and `/api` routes |
| `server/handler.mjs` | Login, session validation and secure Worker proxy |
| `server/security.mjs` | Password hashing and signed cookies |
| `worker/index.js` | Cloudflare Worker API and transactional booking writes |
| `worker/validation.js` | Server-side input validation |
| `worker/migrations/0001_initial.sql` | Database schema |
| `worker/migrations/0002_payments.sql` | Payment ledger, balance guards and opening-balance migration |
| `worker/migrations/0003_guest_documents.sql` | Customer document metadata |
| `worker/migrations/0004_channel_manager.sql` | Partner connections, reservation revisions, delivery log and inventory queue |
| `worker/channel-manager.js` / `worker/bookings.js` | Secure adapter gateway and shared transactional booking engine |
| `docs/channel-manager.md` | Setup, adapter contract and operational limits |
| `worker/documents.js` | Private document upload, search and download API |
| `scripts/scanner-service.mjs` | Paired local scanner helper for Windows |
| `scripts/windows-scan.ps1` | Windows WIA discovery and single-page JPEG acquisition |
| `worker/wrangler.toml` | Worker name and D1 binding |
| `tests/integration.test.mjs` | D1 and authentication tests |
| `netlify.toml` | Netlify build, routing and response headers |

## Costs and integration limits

You are deploying to your own accounts. Hosting, Functions, Workers and D1 are subject to each provider's current usage limits and billing settings; this package does not promise unlimited free hosting. The included channel manager has no additional software subscription, but provider API access may have its own eligibility, certification and commercial terms. Native provider adapters, outbound scheduling and provider reconciliation still need to be implemented and tested. Simply pasting an API key will not activate synchronization.

The public website shell contains no guest records; data endpoints require login. This is an administrator-only first release, not a multi-tenant SaaS or a separately audited production hotel system. Review your guest-data practices and keep backups before relying on it for day-to-day operations.

## Official references checked for this package

- Netlify Vite deployment: https://docs.netlify.com/build/frameworks/framework-setup-guides/vite/
- Netlify Functions API: https://docs.netlify.com/build/functions/api/
- Netlify function environment variables: https://docs.netlify.com/build/functions/environment-variables/
- Cloudflare D1 setup: https://developers.cloudflare.com/d1/get-started/
- D1 migrations: https://developers.cloudflare.com/d1/reference/migrations/
- D1 transactions / batch: https://developers.cloudflare.com/d1/worker-api/d1-database/
- Worker secrets: https://developers.cloudflare.com/workers/configuration/secrets/
- Wrangler D1 commands and exports: https://developers.cloudflare.com/workers/wrangler/commands/d1/

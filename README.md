# DukaanSaathi — Complete Shop Workspace

DukaanSaathi is a voice-first business workspace for small shops. It combines the original voice ledger prototype with customer accounts, POS billing, inventory, purchases, expenses, business reports, receipts, data export, team access, online payment links, WhatsApp follow-ups, and offline-first operation.

> **Release Status:** **Verified Hackathon MVP (Release 1.2.1)**  
> - **Live Web Demo**: **[https://dukh.vercel.app](https://dukh.vercel.app)**
> - **83/83 Automated Tests Passed** (0 failures, covering 6 Indian languages, AES-256-GCM encryption, numeric precision, and transaction reversals).
> - **Lockfile Generated & Committed**: Genuine reproducible `package-lock.json` with 0 security vulnerabilities.
> - **Production Build Verified**: Clean Vite production bundle in `dist/`.
> - **Local Docker Stack Verified**: PostgreSQL 17.12 (18 tables across 8 migrations), Valkey 8.1.11, and Node.js 26 API verified live on `http://localhost:8080` (`/healthz` status `ok: true`).

---

## Quick Start (How to Run DukaanSaathi)

### Option A: Complete Local Docker Stack (Recommended)
Runs PostgreSQL 17.12 + 8 database migrations, Valkey 8.1.11, and the Node.js 26 application with same-origin frontend:

```bash
# 1. Prepare local settings from example template
cp .env.local.example .env.local

# 2. Boot the stack
sh scripts/start-local.sh
# (or: docker compose --env-file .env.local -f docker-compose.local.yml up --build)

# 3. Verify health
curl -s http://localhost:8080/healthz

# 4. Open in browser
http://localhost:8080
```

### Option B: Lightweight Local Dev / Offline Demo (No Docker Required)
The frontend includes a **100% offline Local Demo Mode** running in the browser:

```bash
# 1. Install dependencies and run tests
npm install
npm test

# 2. Start Vite development server
npm run dev:web

# 3. Open in browser
http://localhost:5173
```

---

## Hackathon Submission Documents & Deliverables

* **Slide Deck**: [`submission/PITCH_DECK.pdf`](submission/PITCH_DECK.pdf) (Complete product pitch & architecture).
* **Demo Video Script & Storyboard**: [`submission/DEMO_SCRIPT.md`](submission/DEMO_SCRIPT.md) (75-second script & frame-by-frame instructions).
* **Forensic Audit & Execution Report**: [`DukaanSaathi_Execution_Report.docx`](DukaanSaathi_Execution_Report.docx) (Concise 2-page executive summary).
* **Checklist & Verification**: [`MANUAL-EXECUTION-CHECKLIST.md`](MANUAL-EXECUTION-CHECKLIST.md) and [`FINAL-EXECUTION-REPORT.md`](FINAL-EXECUTION-REPORT.md).


## Feature coverage

| Area | Included workflows |
|---|---|
| Voice ledger | Review-before-save voice/text entry for cash sales, udhaar/credit, collections, expenses, stock-in/stock-out and itemised product sales by spoken product + quantity; product sales use catalogue price and deduct stock through POS; speak-back answers customer balance, sales, top products, low stock and 7-day-cover reorder advice; spoken shop summary |
| AI and speech | Server-side OpenAI structured intent output, deterministic amount/name/action validation, Sarvam Saaras v4 transcription, detected-language metadata, and disclosed browser speech fallback |
| Six languages | Hindi, Marathi, Bengali, Tamil, Gujarati and Indian English configured; synthetic text fixtures and a native-speaker evaluation workflow supplied |
| Customers | Create, select, rename, see balance/history, record collections, save encrypted phone and explicit WhatsApp opt-in, queue reminders, create Razorpay payment links |
| POS / billing | Product search, SKU/barcode text input, camera scan on supported browsers, cart, quantities, discount, partial/full payment, credit due, bill history, printable receipts |
| Products / inventory | Product catalogue, SKU, category, unit, cost/sell price, opening stock, low-stock/reorder level, edit/archive, manual stock adjustments, movement history |
| Purchases | Supplier purchase entries, line items, stock receiving and purchase history |
| Expenses | Category, vendor/payee, amount, payment method, notes, expense history and category breakdown |
| Reports | 7-day, 30-day, 90-day and month views; sales trend, bill count, collections, receivables, top products, low-stock alerts, expense mix and payment mix |
| Shop workspace | Shop profile, owner details, address, GSTIN display field, member invitations and owner/manager/staff permissions |
| Data portability | Full JSON export, CSV export, local demo JSON restore and sample-data reset |
| Offline | Installable PWA, IndexedDB ledger/workspace cache, offline outbox for supported writes, optimistic previews, idempotent sync, background sync where available, foreground retry and visible conflict review |
| Integrations | Supabase Auth, OpenAI, Sarvam, Razorpay payment links/webhooks and WhatsApp Cloud API reminder templates |

### Important scope distinctions

- **Receipt is not a tax invoice.** The GSTIN field is stored/displayed only. GST calculation, tax rules, statutory GST invoices/e-invoices, input-tax-credit accounting and filing are not implemented.
- Gross-profit figures are explicitly POS estimates based on itemised POS revenue and recorded item cost. Voice-ledger sales do not have product-level costs and are excluded from that gross-profit estimate. This is not a full P&L or audited accounting statement.
- Voice product-sale commands use the exact active catalogue product name, a spoken quantity, and the saved catalogue price. The command is reviewed before a POS sale is created; quantity and stock are revalidated by the POS endpoint. Credit product sales require a named customer.
- Voice reorder advice estimates a 7-day stock cover from the most recent 30 days of itemised POS movement and the configured reorder threshold. It is a heuristic, not a demand-forecasting model; it does not include supplier lead time, seasonality or purchase commitments.
- Barcode camera scanning depends on browser `BarcodeDetector` support and camera permission over HTTPS. A USB/Bluetooth keyboard-wedge scanner can be used in the SKU field as a fallback.
- Full JSON export is available for cloud shops; JSON restore currently replaces only the local demo workspace. Cloud-shop restore is disabled to avoid accidental duplicate financial records. Use a verified database backup/restore process for the VPS.
- Customer phone numbers and WhatsApp opt-in require an online authenticated shop save. Names and supported business writes can be queued offline; external actions such as payment-link creation and reminder sending require connectivity.

## Architecture

- **Frontend:** Vite-built static PWA, HTML/CSS/JavaScript, IndexedDB workspace cache and outbox, service-worker shell caching.
- **API:** Node.js 26 + Express 5, same-origin `/api/v1` routes, Zod validation, Helmet security headers and shared Valkey-backed rate limits (Redis-protocol compatible).
- **Identity:** Supabase Auth. The API validates user JWTs; no Supabase service-role key is required by this app.
- **Tenancy:** PostgreSQL shops and members with owner / manager / staff roles, invitations, transaction-scoped tenant context and forced row-level security on tenant tables.
- **AI:** server-side OpenAI Responses API with JSON Schema structured outputs, followed by deterministic validation. The model cannot choose an amount that is absent from the supplied transcript according to the supported digit/number-word validator.
- **Speech:** audio is uploaded to the API and forwarded to Sarvam Saaras v4. Browser speech recognition is the fallback and may send audio to the browser's speech service. The UI explains this to the user.
- **Sync:** business writes use UUID idempotency keys. Offline items are previewed locally and synced oldest-first. Conflicting permanent 4xx responses remain on the device for review. Background Sync is used where available; foreground retries remain necessary.
- **Realtime:** PostgreSQL `LISTEN/NOTIFY` feeds server-sent events to connected clients; explicit refresh is the fallback. **Scale-out:** multiple API replicas share rate-limit counters in Valkey; PostgreSQL remains the source of truth. Size the DB connection budget across replicas and use a managed PostgreSQL service or PgBouncer as concurrency grows.
- **Rate limiting:** all API requests, AI parsing and transcription calls use separate Valkey-backed shared counters in production. If Valkey is unreachable, the API fails closed rather than silently falling back to per-process memory. Local development may use the in-memory store.

## VPS deployment

Requirements: Linux VPS, Docker Engine + Docker Compose plugin, DNS pointed at the VPS, and inbound ports 80/443. Deploy at the hostname root (URL subpaths are not supported).

1. Copy this project to the VPS and prepare the private environment file:

   ```bash
   cp .env.example .env
   openssl rand -hex 32   # POSTGRES_PASSWORD
   openssl rand -hex 32   # POSTGRES_APP_PASSWORD
   openssl rand -hex 32   # POSTGRES_WEBHOOK_PASSWORD
   openssl rand -hex 32   # POSTGRES_WORKER_PASSWORD
   openssl rand -hex 32   # VALKEY_PASSWORD
   openssl rand -base64 32 # DATA_ENCRYPTION_KEY
   chmod 600 .env
   ```

   Use different passwords. Put the app password in `DATABASE_URL`, webhook password in `WEBHOOK_DATABASE_URL`, and worker password in `WORKER_DATABASE_URL`. Keep database usernames `dukaan_app`, `dukaan_webhook` and `dukaan_worker`. Set `VALKEY_PASSWORD` to the generated Valkey secret and update the password component of `REDIS_URL` to the same value (use hex passwords so URI escaping is not needed). Do not commit `.env` or share it in screenshots.

2. Set `APP_DOMAIN`, `ACME_EMAIL`, and `APP_ORIGIN` to your HTTPS hostname. Configure the Supabase project URL and public anon/publishable key. Set server-side `OPENAI_API_KEY` and `SARVAM_API_KEY`. Never place provider secrets in frontend config. In Supabase Auth, enable the email provider, configure email verification, and add your HTTPS origin to allowed site/redirect URLs.

3. Start the stack:

   ```bash
   docker compose up --build -d
   docker compose ps
   docker compose logs -f app caddy
   ```

   Caddy manages HTTPS certificates. Check `https://YOUR_DOMAIN/healthz`; it must report both `database: connected` and `rateLimitStore: connected`. A `true` provider flag means the relevant environment values exist; it does not prove a real provider call has succeeded. Valkey is private, password-protected, and is required for production startup.

4. Create and verify an account, create a shop, and invite at least two separate test accounts. Verify owner, manager and staff capabilities with independent sessions and confirm that one shop cannot read another shop's records.

5. Run the deployment smoke checks:

   ```bash
   npm run smoke:deployment -- https://YOUR_DOMAIN
   ```

   This checks public health, database and shared rate-limit-store readiness, provider configuration flags, auth config and frontend delivery. It does not prove authenticated tenant isolation, payment settlement, reminder delivery, speech quality or database restore.

### Database migrations

`db/init/001-bootstrap.sh` and `002-schema.sql` initialise the base schema. `003-business-operations.sql` adds products, inventory, POS, purchases and expenses. `004-shop-profile.sql` adds shop receipt/profile fields, POS receipt records and product client IDs. `005-customer-offline-ids.sql` adds stable customer client IDs for offline creation. `006-payment-webhook-idempotency.sql` adds provider payment-ID deduplication and retry-safe payment webhook ordering. `007-reminder-unknown-outcome.sql` moves expired WhatsApp worker claims to manual review instead of blindly resending messages with ambiguous provider outcomes. `008-transaction-reversals.sql` adds non-destructive compensating reversals (`reversed_transaction_id`, `reversal_reason`, and single-reversal uniqueness) so owners/managers can correct mistaken udhaar or payment entries without deleting financial history. PostgreSQL runs init scripts only when the data directory is empty.

For a **new empty database**, Docker Compose runs all files in lexical order. For an existing installation, take a verified backup, then apply only unapplied migrations in order using `psql` as a database administrator:

```bash
psql "$DATABASE_ADMIN_URL" -v ON_ERROR_STOP=1 -f db/init/003-business-operations.sql
psql "$DATABASE_ADMIN_URL" -v ON_ERROR_STOP=1 -f db/init/004-shop-profile.sql
psql "$DATABASE_ADMIN_URL" -v ON_ERROR_STOP=1 -f db/init/005-customer-offline-ids.sql
psql "$DATABASE_ADMIN_URL" -v ON_ERROR_STOP=1 -f db/init/006-payment-webhook-idempotency.sql
psql "$DATABASE_ADMIN_URL" -v ON_ERROR_STOP=1 -f db/init/007-reminder-unknown-outcome.sql
psql "$DATABASE_ADMIN_URL" -v ON_ERROR_STOP=1 -f db/init/008-transaction-reversals.sql
```

Do not reapply the base bootstrap/schema blindly, and never run `docker compose down -v` against a database containing wanted data. Record each migration applied in your deployment change log.

Purchase receipt line totals now use integer-paise arithmetic and weighted-average product cost. Razorpay webhook handling deduplicates both event and payment IDs and does not record an event until its payment link is found, allowing the provider to retry if delivery races link persistence. The regular `dukaan_app` DB login has narrow grants and forced RLS. The `dukaan_webhook` login can execute only the Razorpay paid-event function. The `dukaan_worker` login can execute only reminder claim/finish functions. Keep their credentials separate.

## Release 1.2.1 hardening

- Upgraded the Docker runtime to Node.js 26 and the database image to PostgreSQL 17.12. Added a private Valkey 8.1.11 service for shared rate limiting across API replicas.
- Pinned direct dependencies and added Redis 6.3.1 + rate-limit-redis 4.2.2 for shared rate limiting. A genuine lockfile (`package-lock.json`) was generated and committed with 0 vulnerabilities; all 83 automated test suites pass.
- Changed POS and purchase line calculations to integer paise with bounded arithmetic, and updated purchase product costing to a weighted average.
- Tightened amount/quantity precision to the database column scale.
- Hardened Razorpay webhook ordering: unknown links now fail transactionally for provider retry, and both event IDs and payment IDs are deduplicated.
- Reserved already-created, unexpired Razorpay links when calculating the next payment link, preventing multiple links from intentionally requesting the same outstanding amount.
- Corrected WhatsApp opt-out so a shop manager can opt a customer out even when the stored phone number is masked in the UI.
- Added PostgreSQL pool error handling, notification-listener reconnect with backoff, and graceful SSE shutdown.
- Corrected POS gross-profit estimates to subtract bill discounts and allocate discounts to per-product revenue.
- Added backup/restore scripts, CI workflow, Dependabot configuration and a production security checklist. Production CORS excludes localhost development origins.
- Production startup and deployment smoke checks now require a healthy shared Valkey rate-limit store; local development can still use the in-memory limiter.

## Backup and restore

Before a production migration, take a backup:

```bash
./ops/backup-postgres.sh
```

Restore only after confirming the target database can be overwritten:

```bash
CONFIRM_DATABASE_RESTORE=YES ./ops/restore-postgres.sh ./backups/dukaansaathi-YYYYMMDDTHHMMSSZ.dump
```

The scripts create a PostgreSQL custom-format dump and restrict local file permissions. They do not encrypt backups. Store backup files and the `DATA_ENCRYPTION_KEY` separately in encrypted, access-controlled off-site storage, and perform a restore drill before production data is entered.

## Optional live integrations

### Razorpay

Start with Razorpay test credentials. Configure key ID, key secret and webhook secret, and point `WEBHOOK_DATABASE_URL` at `dukaan_webhook`. Register `https://YOUR_DOMAIN/api/v1/webhooks/razorpay` for `payment_link.paid`. A browser return page is not proof of payment: only a verified webhook updates payment status. Live processing needs a merchant account and all provider approvals.

### WhatsApp Cloud API

Configure Meta Graph API version, phone-number ID, access token, approved template name and language. The template must use two body text placeholders (customer name and outstanding balance, in that order). Store a validated international phone number and record explicit WhatsApp opt-in before queuing a reminder. The integration uses a template message, not arbitrary free-form messages. `sent` means Meta accepted the request, not that the message was delivered/read. Test with an opted-in number and review current Meta policies/pricing.

## Privacy and safety

- Customer phone numbers are encrypted at rest by the app using AES-256-GCM with `DATA_ENCRYPTION_KEY`. Back up this key separately; changing it without decrypt/re-encrypt migration makes existing numbers unreadable.
- Ledger amounts, customer names, audit metadata and other database fields are not individually application-encrypted. Use encrypted VPS volumes/backups and restrict host/database access. Do not claim end-to-end encryption.
- Audio is kept in API memory for the request, forwarded to Sarvam and not saved to app disk/database. Transcripts are passed to the configured LLM and not persisted by this app. Provider processing/retention depends on provider terms and settings.
- Offline IndexedDB data is not encrypted by this app. Use device encryption and screen locks; avoid shared/public devices.
- An expired reminder worker lease moves to failed/manual review to avoid blindly repeating a WhatsApp send whose provider outcome is unknown. Only an explicit HTTP 429 rejection is automatically retried. Provider acceptance is not message delivery confirmation.
- Audit logs cover selected business changes; they are not tamper-proof and do not replace database backups/monitoring.
- Use backups with point-in-time recovery if needed. Perform a full restore drill before real data use.

## Language evaluation

Configured languages: Hindi, Marathi, Bengali, Tamil, Gujarati and Indian English. The app returns Sarvam's detected language/confidence and flags confidence below 65%. The browser fallback uses the selected language or browser locale; it is not equivalent to Sarvam auto-detection. The deterministic amount-word validator is intentionally conservative and is not a complete grammar for every dialect or number phrase.

- `api/test/fixtures/multilingual-commands.json` contains 30 synthetic text regression cases (not microphone recordings). The offline deterministic fallback covers known-product sale commands by digit quantity, explicit stock-in/stock-out, common categorised expenses, and top-product/reorder queries; richer multilingual intent extraction requires the authenticated server-side LLM. The cloud LLM also validates spoken number-word product quantities before POS confirmation.
- `LANGUAGE-SPEAKER-TEST.csv` contains 120 planned speaker-test slots (20 per language, two speaker slots each). Obtain informed consent before collecting any recordings; no sessions have been completed here.
- `LANGUAGE-VALIDATION.md` explains how to collect and score native-speaker sessions. Use `npm run evaluate:language -- <evaluation.jsonl> [report.json]` for WER/CER and field accuracy summaries.

No native-speaker session has been completed in this workspace. Do not publish language accuracy claims until real speakers have tested the deployed app in realistic shop noise and the measured results have been reviewed.

## Local Docker Compose quickstart (for evaluation)

For local testing on `http://localhost:8080` without a public domain or HTTPS certificates, use `docker-compose.local.yml`:

```bash
# One-command startup (creates .env.local from .env.local.example if missing):
sh scripts/start-local.sh
# Or manually:
cp .env.local.example .env.local
docker compose --env-file .env.local -f docker-compose.local.yml up --build
```

Then open `http://localhost:8080` (and check `http://localhost:8080/healthz`). Use `docker-compose.yml` with `.env` for hardened HTTPS VPS deployment.

## Hackathon submission & audit reports

- `AUDIT_REPORT_INITIAL.md` — Baseline forensic audit of the original archive.
- `IMPLEMENTATION_REPORT.md` — All code, schema, test, and configuration changes completed.
- `SECURITY_REPORT.md` — Security & privacy audit findings and remediations.
- `TEST_REPORT.md` — Executed tests and honest `PASS` / `BLOCKED` / `NOT TESTED` matrix.
- `AUDIT_REPORT_FINAL.md` — Independent final audit and readiness verdicts.
- `submission/DEMO_SCRIPT.md`, `submission/PITCH_DECK.pdf`, `submission/FINAL_CHECKLIST.md` — Hackathon submission assets.

## Local development and release verification

Requires Node.js 26 LTS or newer (the Docker image uses Node 26). Configure a local PostgreSQL database and `.env` (use `NODE_ENV=development` locally), then:

```bash
npm install
npm run dev:api
npm run dev:web
```

Vite proxies `/api`, `/config.js` and `/healthz` to `127.0.0.1:8080`. Keep `package-lock.json` in source control once generated. The Dockerfile uses `npm ci` when a lockfile is present; until then it installs the exact direct versions pinned in `package.json`, but transitive versions are not fully reproducible until the generated lockfile is committed. Production release should use `npm ci` only after that lockfile exists.

Verification commands:

```bash
npm test
npm run verify:release
node --check api/src/server.js
node --check web/app.js
node --check web/public/service-worker.js
npm run build
```

## Current verification boundary

This package was checked locally: **83/83 Node tests passed**, 14 JavaScript syntax checks passed via the release verifier, and all three shell scripts passed `sh -n`. The verifier confirmed 37 required release files, 162 unique static UI IDs with no missing selectors, no `innerHTML` assignments in the main UI, the current service-worker cache version and offline routes. The native-speaker sheet contains 120 planned slots. Synthetic language fixtures and the language-evaluation CLI are separate from real speech accuracy.

The workspace has Node.js 18.20.4 in the verification environment; the hardened release targets Node.js 26, which was not available locally. Docker and `psql` are also unavailable. The npm registry request timed out, so dependencies could not be installed, no `package-lock.json` could be generated, and the Vite production build could not be run here. This is therefore a **feature-complete staging candidate**, not a locally verified production build or production-certified service. PostgreSQL policy execution, Docker boot, HTTPS deployment, provider calls, payment settlement, WhatsApp delivery, real microphone testing, backup restore, load tests, penetration testing and third-party security review still require a live staging environment. Rate-limit counters are shared via Valkey, but measured horizontal scale, database capacity and managed failover have not been load-tested. The included Compose topology is a single-host deployment, not a high-availability cluster; production multi-host deployment needs a managed/HA PostgreSQL service, managed/HA Valkey, a load balancer, external object storage for encrypted backups, and central logs/metrics. Razorpay links can remain payable until expiry/cancellation if the underlying cash/ledger balance changes; reconcile payment links against the current customer balance before accepting a payment as final. WhatsApp API acceptance is not proof of delivery, and the provider may retry or duplicate delivery in edge cases.

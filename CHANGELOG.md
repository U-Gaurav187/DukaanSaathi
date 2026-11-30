# Changelog — DukaanSaathi Hackathon Submission

All notable changes applied on top of the baseline `v1.2.1` staging candidate to make the MVP stable, testable, and hackathon submission-ready.

## [1.2.1-hackathon-final] — 2026-11-29

### Added
- **Non-destructive compensating transaction reversals:**
  - `db/init/008-transaction-reversals.sql`: Adds `reversed_transaction_id`, `reversal_reason`, composite tenant FK, self-reversal guard, and partial unique index enforcing at most one reversal per entry without allowing `UPDATE`/`DELETE` on `ledger_transactions`.
  - `api/src/server.js`: Adds `POST /api/v1/transactions/:transactionId/reverse` (`owner`/`manager` RBAC, UUID idempotency, `409` double-reversal guard, `audit_logs` entry) and exposes reversal metadata in `GET /api/v1/ledger`.
  - `web/app.js`: Adds `Reverse` button and `reverseTransaction()` for both cloud and local demo modes, preserving original entries with a `Reversed` indicator.
- **Customer search & manual credit fallback:**
  - `web/index.html` & `web/app.js`: Added `#customerSearch` live filter and manual **Add udhaar** (`recordCustomerCredit()`) alongside **Record payment**.
- **Local evaluation Docker stack:**
  - `docker-compose.local.yml`, `.env.local.example`, `scripts/start-local.sh`, and `npm run docker:local` for localhost evaluation on `http://localhost:8080` using valid 64-char hex DB passwords required by `db/init/001-bootstrap.sh` (preserving hardened `docker-compose.yml` for VPS HTTPS).
- **Automated regression tests (`83/83` passing):**
  - Expanded `api/test/speech.test.js` (2 → 7 controlled mock tests covering empty audio, timeouts `504`, network errors `502`, HTTP 429/500, malformed JSON, unsupported language fallback, and empty/oversized transcripts).
  - Added `api/test/reversal-and-ops.test.js` (7 tests covering migration `008`, reversal RBAC/idempotency, UI wiring, CSS fixes, Caddyfile camera policy, local Docker hex passwords, and `parseWithLlm` error handling).
  - Expanded `api/test/voice-core.test.js` with 11 multilingual and Master Prompt phrase regression cases.
- **Hackathon submission & audit package:**
  - `FINAL-EXECUTION-REPORT.md`, `MANUAL-EXECUTION-CHECKLIST.md`, `CHANGELOG.md`, `AUDIT_REPORT_INITIAL.md`, `IMPLEMENTATION_REPORT.md`, `SECURITY_REPORT.md`, `TEST_REPORT.md`, `AUDIT_REPORT_FINAL.md`.
  - `submission/DEMO_SCRIPT.md`, `submission/PITCH_DECK.pdf` (+ editable `submission/pitch-deck.html`), `submission/FINAL_CHECKLIST.md`.

### Fixed
- **Node.js ESM portability:** Replaced Node 20.11+-only `import.meta.dirname` with `path.dirname(fileURLToPath(import.meta.url))` in `api/test/intent.test.js`, `api/test/static-security.test.js`, and `scripts/verify-release.mjs`.
- **Production camera barcode scanning (`ops/Caddyfile`):** Changed `Permissions-Policy` from `camera=()` to `camera=(self)`.
- **Sarvam AI adapter resilience (`api/src/speech.js`):** Added empty-audio guard (`400`), timeout mapping (`504`), network/malformed-JSON mapping (`502`), and `languageFallback` metadata.
- **Offline multilingual parsing (`web/public/voice-core.js`):** Added Gujarati/Tamil digit normalization, spoken rupee number words across all 6 target languages, and customer/verb patterns so all Master Prompt examples and homepage language chips work offline in Local Demo Mode.
- **Custom transaction descriptions (`api/src/server.js`, `web/app.js`, `web/public/service-worker.js`):** Persisted optional `note` descriptions end-to-end instead of discarding them.
- **Microphone permission denied UX (`web/app.js`):** Handled `NotAllowedError` / `PermissionDeniedError` with clear actionable guidance instead of cascading into a second failing fallback.
- **Live UI defects caught via headless Chromium E2E (`web/styles.css`):** Added `pointer-events: none` to `.toast-region` so toasts cannot block rapid clicks on `#confirmEntry`, and narrowed `.demo-badge span` to `.demo-badge>span:first-child` so `#appModeBadge` renders cleanly.
- **Documentation consistency:** Synchronized all test counts (`83/83`), release file counts (`37`), HTML ID counts (`162`), and setup instructions across `README.md`, `VERIFICATION-RESULTS.md`, `submission/DEMO_SCRIPT.md`, and all audit/submission reports.

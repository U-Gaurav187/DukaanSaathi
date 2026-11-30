# DukaanSaathi — Initial Forensic Audit Report (Baseline)

**Audit Date:** 2026-11-29  
**Source Archive:** `DukaanSaathi-Hackathon-Production-Candidate-v1.2.1.zip` (2.1 MB, SHA/ZIP integrity verified via `unzip -t` — zero errors)  
**Original Archive Preserved:** Yes (extracted to isolated working copy; original ZIP untouched)

---

## 1. Executive Baseline Summary

The supplied archive is **not** a hollow prototype—it is a substantial, well-structured full-stack staging candidate (`v1.2.1`, ~4,446 lines across core backend, frontend, and SQL files) implementing a voice-first shop ledger, customer management, POS billing, inventory, purchases, expenses, business reports, multi-tenant PostgreSQL Row-Level Security (RLS), encrypted PII storage, and an IndexedDB-backed offline outbox.

However, forensic inspection against the Master Execution Prompt requirements uncovered **specific technical gaps, portability failures, one real production config bug, and missing hackathon submission deliverables**.

---

## 2. Environment & Verification Capabilities

| Capability | Status in Current Environment | Notes |
|---|---|---|
| ZIP extraction & file editing | Available | Verified via `unzip -t` and local filesystem |
| Node.js runtime | Available (`v18.20.4`) | `package.json` targets `>=26.0.0`; `node --test` works |
| npm registry / package install | **Blocked** | Outbound network disabled in sandbox; no `node_modules` or `package-lock.json` present |
| Docker Engine / Compose | **Blocked** | `docker` binary not installed in sandbox |
| PostgreSQL (`psql` / server) | **Blocked** | Not installed in sandbox |
| Headless browser inspection | Available (`/usr/bin/chromium`) | Can render UI and capture desktop/mobile screenshots |
| PDF generation | Available (`weasyprint`, `reportlab`, `pypdf`, `PIL`) | Can generate and visually inspect `submission/PITCH_DECK.pdf` |
| Live external APIs (Sarvam, OpenAI, Supabase, Razorpay, WhatsApp) | **Blocked** | No credentials supplied and outbound internet disabled |

---

## 3. Repository Inventory & Condition

### Working / Well-Implemented Components (Preserve)
- **Backend API (`api/src/server.js`, 1,158 lines):** Express 5 REST API with Zod validation, Helmet CSP, strict CORS, Valkey/Redis shared rate limiting (fail-closed in production), SSE realtime updates via PostgreSQL `LISTEN/NOTIFY`, graceful shutdown.
- **Database Schema (`db/init/001-bootstrap.sh` through `007-reminder-unknown-outcome.sql`):** PostgreSQL 17 schema with forced RLS on all tenant tables, least-privilege DB roles (`dukaan_app`, `dukaan_webhook`, `dukaan_worker`), `NUMERIC(12,2)` / `NUMERIC(14,3)` exact decimal columns, UUID idempotency keys, and `audit_logs`.
- **Financial Arithmetic (`api/src/numeric.js`):** Integer-paise (`BigInt`) arithmetic for POS, purchases, weighted-average costing, and bounded `NUMERIC(12,2)` limits.
- **PII Encryption (`api/src/crypto.js`):** AES-256-GCM authenticated encryption (`v1.<iv>.<tag>.<ciphertext>`) for customer phone numbers.
- **AI Intent Validation (`api/src/intent.js`, `api/src/number-words.js`):** OpenAI Responses API structured JSON schema output + deterministic post-validation that rejects hallucinated amounts/quantities across all 6 Indian scripts/languages (Hindi, Marathi, Bengali, Tamil, Gujarati, English).
- **Sarvam AI Adapter (`api/src/speech.js`):** Server-side `POST https://api.sarvam.ai/speech-to-text` with `api-subscription-key` header, `model: saaras:v4`, `mode: transcribe`, and language confidence reporting (verified against official Sarvam API docs).
- **Offline-First Frontend (`web/index.html`, `web/app.js`, `web/styles.css`, `web/public/voice-core.js`, `web/public/service-worker.js`):** Zero `innerHTML` usage (XSS-safe `textContent`/DOM APIs), IndexedDB workspace cache + monotonic outbox queue, visible conflict panel, review-before-save confirmation workflow, manual & voice entry, PWA manifest & service worker.

### Baseline Bugs, Gaps & Risks Identified
1. **[P0 — Portability Failure]** `import.meta.dirname` used in `api/test/intent.test.js`, `api/test/static-security.test.js`, and `scripts/verify-release.mjs` causes crashes on Node 18/20.0–20.10 (`ERR_INVALID_ARG_TYPE`). Baseline `node --test` failed 3 suites (including the entire 37-test `static-security.test.js`), and `verify-release.mjs` crashed.
2. **[P1 — Missing Core Requirement]** **No transaction reversal / correction workflow.** While `ledger_transactions` is safely append-only (no `UPDATE`/`DELETE` granted to `dukaan_app`), there is no compensating reversal mechanism in the DB schema, API, or UI to correct mistaken udhaar/payment entries without destroying history.
3. **[P1 — Production Config Bug]** `ops/Caddyfile` line 11 sets `Permissions-Policy "microphone=(self), camera=(), geolocation=()"`, which actively **blocks camera barcode scanning** (`scanBarcodeCamera()`) in production HTTPS deployments.
4. **[P1 — Speech Adapter Resilience & Test Gap]** `api/src/speech.js` does not guard against empty audio buffers, does not map `TimeoutError`/`AbortError` to HTTP `504` or malformed JSON/network failures to `502`, and only has 2 unit tests (missing timeout, API failure, malformed response, unsupported language, empty transcript, and empty audio coverage).
5. **[P1 — Local Docker Evaluation Friction]** `docker-compose.yml` is strictly configured for VPS production (requires real public `APP_DOMAIN`, ACME TLS email, Supabase, OpenAI, Sarvam, Valkey). Running `docker compose up --build` locally on a judge's laptop fails startup immediately. A dedicated `docker-compose.local.yml` + `.env.local.example` is needed alongside the hardened production compose file.
6. **[P1 — Missing Git History]** No `.git` directory is present in the ZIP; therefore, the hackathon's 300-line commit-history requirement cannot be verified from Git commits in the supplied archive (must be honestly disclosed in submission artifacts).
7. **[P2 — Missing Hackathon Submission Package]** Missing required submission and audit files: `AUDIT_REPORT_INITIAL.md`, `IMPLEMENTATION_REPORT.md`, `AUDIT_REPORT_FINAL.md`, `SECURITY_REPORT.md`, `TEST_REPORT.md`, `submission/DEMO_SCRIPT.md` (full storyboard + 60–90s script + backup procedure), `submission/PITCH_DECK.pdf`, and `submission/FINAL_CHECKLIST.md`.
8. **[Blocked / External]** No `package-lock.json` (cannot run `npm install` offline), no live DB/Docker execution in this sandbox, no live Sarvam/OpenAI/Supabase/Razorpay/WhatsApp API verification, and 0/120 native-speaker sessions completed in `LANGUAGE-SPEAKER-TEST.csv`.

---

## 4. Prioritized Action Plan

1. **P0:** Replace `import.meta.dirname` with `path.dirname(fileURLToPath(import.meta.url))` across tests and `scripts/verify-release.mjs`; run full baseline test suite.
2. **P1:** Implement non-destructive compensating transaction reversal (`db/init/008-transaction-reversals.sql`, `POST /api/v1/transactions/:transactionId/reverse`, `GET /api/v1/ledger` reversal metadata, and UI reversal workflow in `web/app.js`).
3. **P1:** Fix `ops/Caddyfile` `Permissions-Policy` to allow `camera=(self)`.
4. **P1:** Harden `api/src/speech.js` error/timeout/empty-buffer/language-fallback handling and expand `api/test/speech.test.js`, `api/test/intent.test.js`, and add dedicated reversal/ledger tests.
5. **P1:** Add `docker-compose.local.yml` and `.env.local.example` for reproducible local evaluation without weakening `docker-compose.yml`.
6. **P2:** Perform live headless Chromium UI audit (desktop + mobile screenshots), fix any visual/layout issues found, and produce all required reports and hackathon submission materials (`submission/DEMO_SCRIPT.md`, `submission/PITCH_DECK.pdf`, `submission/FINAL_CHECKLIST.md`, updated `README.md`).
7. **Final:** Run full test suite + release verifier + independent Stage 6 audit + clean ZIP packaging.

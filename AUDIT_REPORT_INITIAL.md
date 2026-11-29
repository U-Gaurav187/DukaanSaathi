# Initial Forensic Audit Report — DukaanSaathi (v1.2.1)

## 1. Executive Summary
Contrary to the assumption that the archive contains "very raw code", forensic inspection of the provided DukaanSaathi v1.2.1 package reveals a comprehensive, well-structured full-stack application ("DukaanSaathi — Complete Shop Workspace"). It already implements a voice-first ledger, customer management, POS billing, inventory tracking, purchases, expenses, business reports, offline IndexedDB queuing, role-based PostgreSQL schema with Row-Level Security (RLS), and server-side adapters for Sarvam AI, OpenAI, Supabase Auth, Razorpay, and WhatsApp Cloud API.

However, the audit identified critical reproducibility blockers in `package.json` and `Dockerfile`, along with environment and provider verification gaps that must be transparently documented.

## 2. Architecture & Entry Points Discovered
- **Frontend (`web/`):**
  - `web/index.html`: Single-page application shell with 7 views (`voice`, `activity`, `customers`, `pos`, `inventory`, `reports`, `settings`), accessible navigation, review-before-save confirmation panel (`#reviewPanel`), offline sync conflict panel (`#syncConflictPanel`), and explicit privacy disclosures.
  - `web/styles.css`: Complete responsive stylesheet with custom CSS variables, Indian small-business visual identity (`#10261f` dark forest green, `#176746` action green, warm paper background), desktop sidebar, and mobile drawer breakpoints (`1050px`, `800px`, `560px`).
  - `web/app.js` & `web/public/voice-core.js`: Client-side application logic, IndexedDB workspace cache and offline outbox, deterministic local fallback parser, and voice input orchestration.
  - `web/public/manifest.webmanifest` & `web/public/service-worker.js`: Installable PWA support and application-shell caching.
- **Backend (`api/`):**
  - `api/src/server.js`: Node.js + Express API serving `/api/v1` endpoints, `/config.js`, `/healthz`, Server-Sent Events (SSE) via PostgreSQL `LISTEN/NOTIFY`, Zod input validation, Helmet headers, and Valkey/Redis-backed rate limiting.
  - `api/test/*.test.js` & `api/test/fixtures/multilingual-commands.json`: 70 automated Node tests and 30 multilingual regression fixtures across Hindi (`hi-IN`), Marathi (`mr-IN`), Bengali (`bn-IN`), Tamil (`ta-IN`), Gujarati (`gu-IN`), and Indian English (`en-IN`).
- **Database (`db/init/`):**
  - `001-bootstrap.sh` & `002-schema.sql` through `007-reminder-unknown-outcome.sql`: PostgreSQL schema with separate least-privilege roles (`dukaan_app`, `dukaan_webhook`, `dukaan_worker`), forced RLS, integer-paise monetary arithmetic, and idempotency keys.
- **Deployment & Ops (`Dockerfile`, `docker-compose.yml`, `ops/`):**
  - Multi-stage Docker build + Docker Compose topology with `db` (PostgreSQL 17.12), `valkey` (Valkey 8.1.11), `app` (Node API + static frontend), and `caddy` (Caddy 2 HTTPS reverse proxy).

## 3. Component Status Classification

### A. Existing Working Components
- Complete responsive UI for Voice Ledger, Activity Log, Customers, Billing/POS, Product Inventory, Business Reports, and Shop Settings (`web/index.html`, `web/styles.css`).
- Mandatory confirmation step before financial writes (`#reviewPanel` with "Nothing has been added to the ledger yet" and explicit `Confirm & save` button).
- Multilingual command fixtures (30 synthetic fixtures in `api/test/fixtures/multilingual-commands.json`) and 120-slot native speaker evaluation protocol (`LANGUAGE-SPEAKER-TEST.csv`, `LANGUAGE-VALIDATION.md`).
- Docker Compose service isolation (`private` internal network for PostgreSQL and Valkey; no host ports exposed for DB or Valkey).
- Role-separated database security model and AES-256-GCM encryption design for customer phone numbers.

### B. Partially Implemented / Unverified Components
- **Frontend Production Bundle (`dist/`):** `VERIFICATION-RESULTS.md` notes that `vite build` was not executed because `npm install` timed out in the previous workspace.
- **Live Provider Integrations (Sarvam AI, OpenAI, Supabase, Razorpay, WhatsApp):** Server adapters and local fallback logic exist, but live API calls have not been executed due to missing production API keys.
- **Native Speaker Audio Benchmarks:** `LANGUAGE-SPEAKER-TEST.csv` contains 120 prepared test rows, all currently marked `NOT TESTED`.

### C. Broken / Blocking Configurations Found
1. **Unpublished npm Package Versions in `package.json`:** `package.json` pins non-existent versions (`express@5.3.0`, `zod@4.6.7`, `vite@8.3.8`, `@supabase/supabase-js@2.119.0`, `pg@8.23.1`, `multer@2.5.0`). Running `npm install` on any internet-connected machine will fail with `ETARGET`.
2. **Node.js 26 Requirement in `Dockerfile` and `package.json`:** Targets `node:26-bookworm-slim` and `"node": ">=26.0.0"`, whereas Node 22 is the current LTS runtime used in the verification environment (`v22.16.0`).
3. **Sarvam Model Identifier Verification:** `README.md` references "Sarvam Saaras v4", whereas Sarvam AI's documented Speech-to-Text endpoints (`https://api.sarvam.ai/speech-to-text` and `speech-to-text-translate`) use `saaras:v1`, `saaras:v2`, `saaras:v2.5`, `saaras:v3`, or `saarika:v2.5`. Model identifier should be configurable via `SARVAM_STT_MODEL` environment variable (defaulting to `saaras:v3` or `saarika:v2.5`).

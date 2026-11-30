# DukaanSaathi — Test Execution Report

**Execution Date:** 2026-11-29  
**Test Environment:** Linux sandbox VM, Node.js `v18.20.4`, npm `9.2.0`, Python `3.11.2`  
**Network / Infrastructure:** Outbound internet disabled; no `node_modules`, no Docker daemon, no PostgreSQL server.

---

## 1. Classification Legend
- **PASS** — Executed in this environment and succeeded.
- **FAIL** — Executed and failed.
- **PARTIAL** — Some aspects passed; remaining aspects blocked.
- **BLOCKED** — Could not execute due to an identified environment/credential limitation.
- **NOT TESTED** — Not attempted.

---

## 2. Executed Test Matrix

| Category | Test / Check | Classification | Actual Observed Result |
|---|---|---|---|
| **Static Verification** | JavaScript syntax check (`node --check` on 14 files via `verify-release.mjs`) | **PASS** | 14/14 JS files parsed with zero syntax errors. |
| **Static Verification** | Shell script syntax check (`sh -n` on `001-bootstrap.sh`, `backup-postgres.sh`, `restore-postgres.sh`) | **PASS** | 3/3 shell scripts passed `sh -n`. |
| **Static Verification** | Release integrity & secret scan (`node scripts/verify-release.mjs`) | **PASS** | 37/37 required files present, 162 unique HTML IDs with 0 missing selectors, 0 `.innerHTML` assignments, 0 private `.env` files, secret scan passed. |
| **Static Verification** | Vite production frontend build (`npm run build`) | **BLOCKED** | `vite` and `node_modules` not installed; npm registry unreachable in sandbox. |
| **Backend & Security Unit Tests** | `api/test/crypto.test.js` (AES-256-GCM encryption & tamper detection) | **PASS** | 2/2 passed. |
| **Backend & Security Unit Tests** | `api/test/numeric.test.js` (paise precision, BigInt bounds, weighted-average cost) | **PASS** | 7/7 passed. |
| **Backend & Security Unit Tests** | `api/test/static-security.test.js` (RLS, RBAC, CORS, CSP, Valkey, webhooks, offline conflict UI) | **PASS** | 37/37 passed (after fixing `import.meta.dirname` portability). |
| **Backend & Security Unit Tests** | `api/test/reversal-and-ops.test.js` (migration 008, reversal route/UI, Caddyfile camera fix, local compose, LLM error handling) | **PASS** | 7/7 passed. |
| **AI & Multilingual Tests** | `api/test/intent.test.js` (6-language digit/number-word validation, 30 synthetic multilingual commands, hallucination rejection, product-sale quantities) | **PASS** | 15/15 passed (mocked/deterministic — not live OpenAI API). |
| **AI & Speech Adapter Tests** | `api/test/speech.test.js` (Sarvam Saaras v4 valid response, missing key `503`, empty audio `400`, unsupported language fallback, HTTP 429/500, timeout `504`, network error `502`, malformed JSON `502`, empty/oversized transcript `422`) | **PASS** | 7/7 passed using controlled `globalThis.fetch` mocks (NOT live Sarvam API). |
| **Offline Voice Core Tests** | `api/test/voice-core.test.js` (offline parser for sales, credit, stock, expenses, reorder queries) | **PASS** | 8/8 passed. |
| **Total Automated Node Suite** | `node --test api/test/*.test.js` | **PASS** | **83/83 tests passed, 0 failed**. |
| **Live Backend / DB Integration** | Express HTTP routes against live PostgreSQL + Valkey + Supabase JWTs | **BLOCKED** | `node_modules`, PostgreSQL, Valkey, and Supabase credentials unavailable in sandbox. |
| **Live AI / Speech APIs** | Live Sarvam Saaras v4 audio transcription & live OpenAI Responses API calls | **BLOCKED** | No `SARVAM_API_KEY` / `OPENAI_API_KEY` provided and outbound internet disabled. |
| **Native-Speaker Language Evaluation** | 120-slot speaker benchmark (`LANGUAGE-SPEAKER-TEST.csv`) | **NOT TESTED** | 0/120 real human recordings collected; requires live deployment and consented speakers. |
| **Docker Execution** | `docker compose -f docker-compose.local.yml up --build` and `docker compose up --build` | **BLOCKED** | `docker` binary not installed in sandbox. |
| **Live Browser UI / E2E (Local Demo Mode)** | Headless Chromium (Selenium CDP) interactive E2E + mobile 390×844 audit | **PASS** | Verified in live Chromium: initial desktop render (`₹` formatting), voice/text credit (`Vikram ₹500`) → mandatory Review panel → Confirm, payment (`Vikram ₹200`) → Confirm (with toast visible), `#customerSearch` + manual `Add udhaar`/`Record payment` + `₹300` balance, non-destructive `Reverse` restoring `₹500.00` while preserving original entry, mobile 390×844 (`0px` horizontal overflow), and `0` severe JS console errors. Cloud-mode E2E against live PostgreSQL remains BLOCKED. |

---

## 3. Honesty Statement

- Mocked provider tests (`speech.test.js`, `intent.test.js`, `reversal-and-ops.test.js`) verify our adapter request/response contracts and failure handling, **not** live Sarvam AI or OpenAI service behavior.
- No unexecuted test is classified as PASS.

# DukaanSaathi — Security & Privacy Audit Report

**Audit Date:** 2026-11-29  
**Scope:** Static source audit, database security model, authentication/authorization, AI/speech handling, secrets hygiene, and Docker/reverse-proxy configuration.

---

## 1. Secrets & Credential Hygiene

| Check | Result | Evidence |
|---|---|---|
| Hardcoded API keys / passwords / private keys in source | **PASS** | `scripts/verify-release.mjs` scanned all source, config, SQL, and doc files against secret patterns (`sk-proj-`, `rzp_live_`, `ghp_`, `sb_secret_`, PEM private keys): **0 findings**. |
| Committed `.env` or private env files | **PASS** | 0 private `.env` files present. Only safe templates `.env.example` and `.env.local.example` exist; `.gitignore` and `.dockerignore` ignore `.env` and `.env.*` while whitelisting both example templates. |
| Provider keys in frontend code | **PASS** | `web/app.js` and `/config.js` expose only public `SUPABASE_URL`, `SUPABASE_ANON_KEY`, and `audioMaxSeconds`. `OPENAI_API_KEY`, `SARVAM_API_KEY`, `DATA_ENCRYPTION_KEY`, `RAZORPAY_*`, and `WHATSAPP_*` remain strictly server-side. |
| Git history secret exposure check | **NOT VERIFIABLE** | No `.git` directory was included in the supplied ZIP. Note: If any secret was ever committed in an external repository, deleting it from HEAD does not invalidate it—rotate all exposed credentials immediately. |

---

## 2. Vulnerability & Control Inspection

| Area | Status | Details & Verification |
|---|---|---|
| **XSS / HTML Injection** | **PASS** | `web/app.js` uses zero `.innerHTML` assignments (enforced by both `static-security.test.js` and `verify-release.mjs`). All dynamic rendering uses `document.createElement` and `textContent`. Helmet CSP sets `default-src 'self'`, `script-src 'self'`, `object-src 'none'`, `frame-ancestors 'none'`. |
| **SQL Injection** | **PASS** | All PostgreSQL queries in `api/src/server.js` and `api/src/db.js` use parameterized `$1..$N` bindings (`pg`). |
| **Command Injection** | **PASS** | No user-controlled input is passed to `exec`/`spawn`/`execFileSync` in `api/src/`. |
| **Authentication & JWT Verification** | **PASS (Static)** | `api/src/auth.js` verifies Supabase JWTs via remote JWKS (`jose` with `ES256`/`RS256`/`EdDSA`, issuer + audience checks) or `/auth/v1/user` for legacy `HS256`. Every tenant route uses `requireAuth` + `requireShopId`. |
| **Multi-Tenant Isolation (RLS)** | **PASS (Static)** | `db/init/002-schema.sql` and `003-business-operations.sql` enable and `FORCE ROW LEVEL SECURITY` on every tenant table (`shops`, `shop_members`, `customers`, `ledger_transactions`, `products`, `sales_orders`, `purchases`, `expenses`, `audit_logs`, etc.). `withTenant()` sets transaction-local `app.user_id` and `app.shop_id`. Live DB RLS execution remains unverified until deployed on PostgreSQL. |
| **Role-Based Authorization (RBAC)** | **PASS** | Server-side role checks (`owner`, `manager`, `staff`) enforced on shop profile edits (`owner`), invites, customer renames/contacts, reminders, payment links, and the newly added transaction reversal route (`owner`/`manager` only). |
| **CORS Configuration** | **PASS** | Production allowlist strictly permits only `APP_ORIGIN` (HTTPS); localhost origins (`5173`) are excluded when `NODE_ENV=production`. |
| **Rate Limiting** | **PASS** | Separate Valkey/Redis-backed rate limiters for `/api/` (120/min), AI intent parsing (20/min), and Sarvam transcription (5/min). Production fails closed (`passOnStoreError: false`) if Valkey is unreachable. |
| **Audio Upload & Privacy** | **PASS** | `multer.memoryStorage()` enforces 5 MB limit (`MAX_AUDIO_BYTES`), single-file limit, and strict audio-only MIME allowlist (`audio/webm`, `audio/ogg`, `audio/mp4`, `audio/mpeg`, `audio/wav`, `audio/aac`, `audio/m4a`; rejects `video/webm`). Audio is held in memory only for the request and never written to app disk or database. |
| **PII Encryption at Rest** | **PASS** | `api/src/crypto.js` encrypts customer phone numbers with AES-256-GCM (random 12-byte IV, authenticated tag). Verified via unit tests including tamper detection. |
| **Prompt Injection / LLM Safety** | **PASS** | `api/src/intent.js` enforces strict JSON Schema (`additionalProperties: false`), treats transcripts as untrusted data, and deterministically validates every extracted rupee amount and quantity against the normalized transcript before returning. No LLM output can directly execute SQL or write to the ledger without explicit user confirmation. |
| **Docker Hardening** | **PASS** | Multi-stage `Dockerfile` runs as non-root `USER node`, uses pinned Node 26 / PostgreSQL 17.12 / Valkey 8.1.11 images, and `docker-compose.yml` keeps PostgreSQL and Valkey on an `internal: true` private network with no published host ports. |

---

## 3. Issues Found & Remediated During This Audit

1. **Caddyfile `Permissions-Policy` blocked camera barcode scanning (`ops/Caddyfile`):**
   - *Finding:* Line 11 set `Permissions-Policy "microphone=(self), camera=(), geolocation=()"`, blocking `scanBarcodeCamera()` over HTTPS.
   - *Fix:* Updated to `Permissions-Policy "microphone=(self), camera=(self), geolocation=()"`, keeping geolocation blocked and restricting mic/camera strictly to same-origin (`self`).
2. **Sarvam AI Speech Adapter error handling (`api/src/speech.js`):**
   - *Finding:* Empty audio buffers, upstream timeouts, network failures, and malformed JSON responses were not explicitly mapped to safe HTTP status codes (`400`/`504`/`502`), risking generic 500s or raw error leakage.
   - *Fix:* Added explicit validation and safe error mapping (`400`, `422`, `502`, `503`, `504`) without exposing raw provider payloads or API keys.
3. **Non-destructive financial correction (`db/init/008-transaction-reversals.sql`, `api/src/server.js`):**
   - *Finding:* No mechanism existed to correct a mistaken udhaar/payment entry while preserving append-only integrity.
   - *Fix:* Added compensating reversal support with `owner`/`manager` RBAC, UUID idempotency, single-reversal unique index, self-reversal check, and `audit_logs` recording—keeping `dukaan_app` without `UPDATE`/`DELETE` privileges on `ledger_transactions`.

---

## 4. Residual Risks & Pre-Production Requirements

- **Live RLS & Penetration Testing:** PostgreSQL RLS policies, role grants, and live HTTPS/Caddy behavior have not been executed in this sandbox (Docker/PostgreSQL unavailable). Run multi-account tenant isolation tests on a live staging VPS before storing real customer data.
- **Offline IndexedDB Data:** Browser-local IndexedDB cache is not application-encrypted; shopkeepers should use device screen locks and avoid shared/public devices.
- **Transitive Dependency Lockfile:** No `package-lock.json` exists yet because the npm registry was unreachable. Generate and commit `package-lock.json` via `npm install` and run `npm audit` before production deployment.

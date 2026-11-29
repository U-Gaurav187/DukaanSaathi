# Security & Privacy Audit Report — DukaanSaathi

## 1. Security Controls Verified in Repository

1. **Zero Hardcoded Secrets in Frontend or Repository:**
   - Inspected `web/index.html`, `Dockerfile`, `docker-compose.yml`, `ops/Caddyfile`, and documentation.
   - `VERIFICATION-RESULTS.md` confirms the release verifier scanned 35 release files with 0 embedded secret findings and no `.env` files committed.
2. **Server-Side AI & Speech Credentials:**
   - `OPENAI_API_KEY` and `SARVAM_API_KEY` remain exclusively on the Node.js server. The frontend receives only public Supabase configuration via `/config.js`.
3. **Database Least-Privilege & Row-Level Security (RLS):**
   - PostgreSQL uses three separate roles (`dukaan_app`, `dukaan_webhook`, `dukaan_worker`) with distinct passwords (`POSTGRES_APP_PASSWORD`, `POSTGRES_WEBHOOK_PASSWORD`, `POSTGRES_WORKER_PASSWORD`).
   - Tenant tables enforce PostgreSQL Row-Level Security (RLS) scoped to the authenticated shop workspace.
4. **Field-Level Encryption for PII:**
   - Customer phone numbers are encrypted at rest using AES-256-GCM with `DATA_ENCRYPTION_KEY`.
5. **Network Isolation in Docker Compose (`docker-compose.yml`):**
   - `db` (PostgreSQL 17.12) and `valkey` (Valkey 8.1.11) are attached only to the `private` network (`internal: true`) and publish **no ports** to the host.
   - Valkey requires authentication (`--requirepass ${VALKEY_PASSWORD}`).
   - Only `caddy` exposes ports `80` and `443`, applying `Strict-Transport-Security`, `X-Content-Type-Options: nosniff`, `Referrer-Policy`, and `Permissions-Policy: microphone=(self), camera=(), geolocation=()`.
6. **Protection Against XSS / Unsafe DOM Injection:**
   - `VERIFICATION-RESULTS.md` confirms 0 unsafe `innerHTML` assignments in `web/app.js`.
7. **Rate Limiting & Abuse Protection:**
   - Express API, AI intent parsing, and speech transcription routes are protected by Valkey-backed shared rate limiters (`express-rate-limit` + `rate-limit-redis`).
8. **Privacy-Conscious Audio Handling:**
   - Uploaded audio is processed in memory via Multer and forwarded to Sarvam AI without persisting raw audio files to disk or database. Clear user disclosure is displayed directly in the UI (`.privacy-inline`).

## 2. Residual Risks & Mandatory Pre-Production Actions
- **Offline IndexedDB Cache:** Data cached in the browser's IndexedDB for offline access is not encrypted at the application layer. Users are warned in `#view-settings` not to use shared/public devices.
- **Backup Encryption:** `ops/backup-postgres.sh` sets restrictive file permissions (`chmod 600`) on database dumps but does not encrypt the dump file itself. Off-site backups must be encrypted externally and stored separately from `DATA_ENCRYPTION_KEY`.

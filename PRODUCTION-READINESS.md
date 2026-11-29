# DukaanSaathi 1.2.1 — Production Readiness Report

**Release classification: feature-complete staging candidate. Not yet production-certified.**

This report separates work completed and verified in the local workspace from actions that require a running VPS, real provider accounts, test users, recordings, or independent reviewers. No external deployment or live provider action is claimed as complete.

## What is included in this release

- Voice-first shop workflow for customer credit, repayment, balance queries, sales, expenses, stock movements, itemised product sales, top-product and reorder queries, and shop summaries.
- Customer ledger, POS checkout, products, inventory, stock movements, purchases, expenses, receipts, exports, team roles/invitations, reports and shop profile.
- Hindi, Marathi, Bengali, Tamil, Gujarati and Indian English configuration, Sarvam transcription adapter, browser speech fallback, structured LLM intent extraction and deterministic validation.
- Offline PWA shell, IndexedDB workspace, queued operations, optimistic local previews, retry/reconciliation and visible conflict review.
- Supabase Auth integration, PostgreSQL schema/migrations, shop-scoped roles and forced RLS, application/webhook/worker database-role separation, encrypted customer phone numbers and selected audit events.
- Razorpay payment-link and signed-webhook integration; WhatsApp Cloud API template reminder integration with opt-in checks.
- Node.js 26 / Express API, PostgreSQL 17.12, private password-protected Valkey 8.1.11 for shared production rate limits, Docker Compose, Caddy HTTPS configuration, CI, Dependabot, backup/restore scripts and security documentation.

## Local work completed

- Reproduced the complete automated Node test suite.
- Added regression coverage for integer-paise arithmetic, fractional quantities, weighted-average stock costing, POS discount allocation, payment webhook retry/order/idempotency, ambiguous WhatsApp delivery handling, offline operation-key reuse, customer WhatsApp opt-out, database reconnect/shutdown, shared Valkey rate limiting, deployment smoke checks and example-domain rejection.
- Added a common shared rate-limit store for the API, AI parsing and transcription routes. Production startup fails closed if Valkey is absent/unavailable; local development may use the in-memory limiter.
- Moved the general API limiter before the Razorpay webhook route so webhooks are rate-limited too.
- Hardened production origin and certificate-contact checks to reject example placeholders. Production CORS no longer permits localhost development origins.
- Added common secret/private-env checks to the release verifier.
- Corrected POS report gross-profit calculations to use bill totals after discounts; product revenue is proportionally discount-allocated.
- Added backup/restore scripts that require explicit restore confirmation, plus CI, dependency-update automation, security guidance and this readiness report. CI prefers `npm ci` when a lockfile is present.
- Changed ambiguous WhatsApp timeouts/worker crashes to manual review instead of blind resend; only explicit HTTP 429 responses are retried. Added migration 007 for existing databases.

## Verification performed in this workspace

The current verification snapshot is recorded in `VERIFICATION-RESULTS.md` and verified immediately before packaging. It includes:

- Automated Node tests (`npm test`).
- Release structure, UI selector, unsafe `innerHTML` and embedded-secret checks (`node scripts/verify-release.mjs`).
- JavaScript syntax checks for API, frontend, service worker, evaluator and deployment scripts.
- POSIX shell syntax checks for the bootstrap, backup and restore scripts.
- YAML parsing of the Docker Compose file.
- ZIP integrity verification and a final archive scan for private environment files and common provider-secret patterns.

These checks validate source-level behavior and package hygiene. They do **not** substitute for importing the full server with installed packages, executing SQL against PostgreSQL, building the Vite bundle, booting Docker, or testing live services.

## Remaining external gates — required before real customer data

1. **Dependency/build gate:** Install dependencies on a network-connected Node.js 26 environment, generate and commit `package-lock.json`, use `npm ci`, run `npm audit`/license review, and complete the Vite production build. The npm registry timed out in this workspace; no lockfile has been fabricated.
2. **Runtime gate:** Build and boot the complete Compose stack with Docker; verify health checks, migrations, Valkey connection, Caddy certificates, restart behavior and graceful shutdown. Docker was unavailable here.
3. **Database gate:** Execute all migrations on a fresh PostgreSQL 17.12 instance and test every forced-RLS policy using multiple independent users and shops. Also test upgrade migration 006 against a realistic pre-existing database. `psql`/PostgreSQL were unavailable here.
4. **Authentication gate:** Configure Supabase project, verified email, allowed origins/redirects, and test signup, verification, token expiry/revocation, staff/manager/owner permissions and invitation edge cases.
5. **AI and speech gate:** Supply OpenAI and Sarvam credentials; verify actual model access, timeouts, quota/rate limiting, transcription quality, language detection, code-switching, noisy-shop audio, replay behavior and privacy/retention terms.
6. **Native-speaker gate:** Complete consented speaker tests across all six language groups. The included 120-slot worksheet and synthetic fixtures are test infrastructure; no real speaker session or live microphone score has been completed here.
7. **Payment gate:** Use Razorpay test credentials and webhook signing to test successful, duplicate, delayed, out-of-order, partial and failed payments. Reconcile pending payment links if a customer pays by cash or another route after a link was created; payment links can remain payable until expiry/cancellation.
8. **Messaging gate:** Configure Meta WhatsApp Cloud API and approved templates, then verify opt-in, opt-out, accepted, delivered, failed and duplicate webhook paths. API acceptance is not proof of delivery.
9. **Backup/recovery gate:** Encrypt backups before off-site storage, protect the encryption key separately, run scheduled backups, restore into an isolated environment, and document recovery-point/recovery-time objectives. The included dump script creates a restricted-permission dump but does not encrypt it.
10. **Scale/availability gate:** Compose is a single-host reference deployment. Valkey shares rate-limit counters across API replicas, but the stack has not been load-tested. Multi-host/high-availability operation needs managed/HA PostgreSQL, managed/HA Valkey, a load balancer, database connection budgeting/PgBouncer, central logs/metrics, alerts and tested failover.
11. **Security/privacy gate:** Commission an independent code review and penetration test. Review data-processing agreements and retention settings for speech/LLM providers. IndexedDB and most ledger/customer fields are not app-level encrypted; only customer phone numbers receive field encryption. Audit logs are not tamper-proof.
12. **Accounting/compliance gate:** GSTIN is a shop-profile field only. GST calculation, statutory tax invoices/e-invoices, tax filing and certified accounting are not implemented. Have an Indian tax professional review requirements before presenting the product as GST-compliant or using it for statutory books.
13. **Usability/accessibility gate:** Test real Android devices and supported desktop browsers, microphone permission flows, barcode scanning, screen-reader/accessibility, color/contrast, keyboard navigation and PWA install/update behavior.

## Scale notes

The backend is a modular monolith to keep transactions and deployment understandable. It can run multiple API replicas behind a load balancer; Valkey centralizes the rate-limit counters. PostgreSQL remains the financial source of truth. The current Compose topology is not an HA architecture and does not establish a measured concurrent-user or transaction throughput limit. Do not advertise a capacity figure until a representative load test has been run.

## Product scope boundaries

- Receipt printing is not a GST tax invoice.
- Estimated gross profit applies to itemised POS sales with recorded item cost; it is not a complete audited P&L.
- Reorder advice is a simple recent-sales/stock-cover heuristic, not predictive inventory optimisation.
- Browser speech fallback may send audio to the browser's configured speech service. Cloud transcription requires network connectivity.
- WhatsApp sends require explicit opt-in and an approved template; sent/accepted is not the same as delivered/read.
- Razorpay payment links are external payment instruments. A link may still be usable after the shopkeeper records another form of repayment; reconcile status and cancel/expire obsolete links before treating the ledger balance as final.

**Go-live decision:** Do not enter real customer balances or enable live payment/reminder credentials until gates 1–9 and the tenant/security gates have passed in a staging environment. For multi-shop commercial scale, complete gates 10–13 as well.

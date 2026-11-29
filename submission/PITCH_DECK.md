---
marp: true
theme: default
paginate: true
---

# Slide 1: Title & Product Identity
## **DukaanSaathi**
### The Voice-First Business Assistant for India’s Kirana Shops
- **Speak naturally.** Review clearly. Save accurately.
- Built for customer *udhaar* (credit), collections, cash sales, POS billing, and inventory.
- Configured for **Hindi, Marathi, Bengali, Tamil, Gujarati, and Indian English**.

---

# Slide 2: The Real Problem
## Millions of Neighbourhood Shops Still Run on Paper & Memory
- **Forgotten Udhaar:** During peak counter rush, shopkeepers postpone writing down ₹50–₹500 credit entries—leading to direct revenue leakage.
- **Disputes & Lost Notebooks:** Paper *bahi-khatas* get damaged, lost, or tally-mismatched, creating friction with loyal neighbourhood customers.
- **High Typing Friction:** Entering multi-field forms on a small smartphone screen while weighing groceries is impractical.

---

# Slide 3: Target Users
## Who We Built DukaanSaathi For
- **Primary Users:** Small & medium Indian kirana stores, general stores, provision shops, and neighbourhood counters.
- **User Reality:**
  - Speaks regional languages or code-mixed Hinglish.
  - Operates in a fast-paced, noisy counter environment.
  - Experiences intermittent mobile data / broadband connectivity.
  - Needs immediate clarity on *"Who owes me how much?"* without learning complex accounting software.

---

# Slide 4: Why Existing Approaches Are Insufficient
## The Gap Between Traditional Apps and Raw Voice AI
1. **Traditional Digital Khata / Accounting Apps:**
   - Form-heavy, keyboard-driven navigation requiring multiple taps per transaction.
2. **Naive Voice-to-Database Bots:**
   - Dangerous for finance: background noise or an LLM hallucination can silently write `₹5,000` instead of `₹500` into a customer's debt ledger.
3. **Cloud-Only Web Apps:**
   - Fail completely when shop connectivity drops, losing transactions or creating duplicate entries on retry.

---

# Slide 5: Our Solution
## Voice Speed + Deterministic Financial Safety
- **Speak or Type in Your Language:** *"Ramesh ko 500 rupaye udhaar diya"* or *"रमेशकडून ३०० रुपये मिळाले"*.
- **Deterministic Guardrails:** The server validates that any extracted monetary amount actually appears in the speech transcript (digits or supported regional number words).
- **Mandatory Human Confirmation:** Nothing is ever written silently to the ledger. The shopkeeper reviews the parsed card and taps **Confirm & save**.
- **Speak-Back Ledger Queries:** Ask *"Ramesh ka udhaar kitna hai?"* or *"Aaj ki sales kitni hui?"* and hear the answer read aloud.

---

# Slide 6: Product Walkthrough
## Cohesive 7-View Shop Workspace
1. **Voice Ledger (`#view-voice`):** Voice/text composer, language selector, mandatory confirmation panel, speak-back answers, and live daily metrics.
2. **Customers (`#view-customers`):** Customer list, individual running balance, chronological ledger history, encrypted phone storage, and payment collection.
3. **Activity Log (`#view-activity`):** Searchable, filterable audit trail of all confirmed transactions.
4. **Billing / POS & Inventory (`#view-pos`, `#view-inventory`):** Barcode/SKU lookup, cart checkout with partial credit due, stock levels, and 7-day reorder heuristics.
5. **Reports & Settings (`#view-reports`, `#view-settings`):** 7/30/90-day summaries, JSON/CSV data portability, and team role management.

---

# Slide 7: Technical Architecture
## Modular, Reproducible Full-Stack Design
- **Frontend:** Responsive HTML5/CSS3/ESM Progressive Web App (PWA) built with Vite, Service Worker shell caching, and IndexedDB local storage.
- **Backend API:** Node.js + Express 5 (`/api/v1`), Zod schema validation, Helmet security headers, and Server-Sent Events (SSE) via PostgreSQL `LISTEN/NOTIFY`.
- **Database:** PostgreSQL 17.12 with integer-paise arithmetic, forced Row-Level Security (RLS), and 3 least-privilege database roles (`dukaan_app`, `dukaan_webhook`, `dukaan_worker`).
- **Rate Limiting & Edge:** Private Valkey 8.1.11 store for shared rate limiting + Caddy 2 reverse proxy for automatic HTTPS.

---

# Slide 8: AI & Voice Capabilities
## Server-Side Sarvam AI + Structured LLM Extraction
- **Speech-to-Text Adapter:** Audio is uploaded to the Node.js server in memory and forwarded to **Sarvam AI** (with automatic language detection and confidence reporting).
- **Confidence Warning:** Transcripts with provider confidence below **65%** trigger an explicit review warning.
- **Structured Intent Extraction:** Server-side OpenAI Responses API with strict JSON Schema output, paired with a deterministic backend validator that rejects hallucinated amounts or malformed actions.
- **Graceful Fallback:** Disclosed browser speech recognition and deterministic local parsing when offline or in demo mode.

---

# Slide 9: Language Accessibility
## Built for Multilingual India (With Honest Verification)
- **6 Target Languages Configured:**
  - Hindi (`hi-IN`), Marathi (`mr-IN`), Bengali (`bn-IN`), Tamil (`ta-IN`), Gujarati (`gu-IN`), and English (`en-IN`).
- **Software Regression Evidence:**
  - **30 multilingual text fixtures** (`api/test/fixtures/multilingual-commands.json` — 5 per language) verified against the deterministic amount/intent validator.
- **Native Speaker Evaluation Protocol:**
  - Prepared a **120-slot native speaker worksheet** (`LANGUAGE-SPEAKER-TEST.csv`) and automated WER/CER/intent scoring CLI (`scripts/evaluate-language.mjs`).

---

# Slide 10: Security, Privacy & Offline-First Approach
## Financial Integrity in Unreliable Network Conditions
- **Offline Outbox & Idempotency:** Offline writes queue in IndexedDB with UUID idempotency keys and sync oldest-first upon reconnection. Server 409 conflicts are surfaced in `#syncConflictPanel`—never silently discarded.
- **Exact Monetary Math:** All ledger, POS, and purchase calculations use **integer paise**—zero floating-point rounding errors.
- **Privacy & Encryption:**
  - Audio is held in request memory only and never persisted to disk or database.
  - Customer phone numbers are encrypted at rest using **AES-256-GCM** (`DATA_ENCRYPTION_KEY`).
  - Zero provider keys in frontend code; PostgreSQL and Valkey run on an internal-only Docker network.

---

# Slide 11: Demonstrated Results
## Verified Engineering Evidence
- **70 / 70 Automated Node Tests Passing:** Covering integer-paise math, credit/payment balance calculations, webhook idempotency, offline operation-key reuse, and deterministic validation.
- **Release Verifier Passing:** 35 required files, 161 unique UI element IDs, 14 JS syntax checks, 0 unsafe `innerHTML` sinks, and 0 exposed secrets.
- **15 One-Tap Multilingual Shop Phrases:** Ready for instant judge evaluation across Hindi, Marathi, Bengali, Tamil, Gujarati, and Hinglish.

---

# Slide 12: Known Limitations & Roadmap
## Transparent Engineering Assessment
- **Current Limitations (Disclosed):**
  - Native-speaker audio benchmark (`LANGUAGE-SPEAKER-TEST.csv`) is prepared (120 slots) but awaits live speaker recording sessions.
  - Cloud speech recognition requires internet connectivity (offline mode supports local transaction queuing and manual/deterministic entry).
  - Printable POS receipts are business summaries, not statutory GST tax invoices.
- **Next Roadmap Milestones:**
  - Complete the 120-sample native-speaker audio benchmark across noisy shop environments.
  - Add thermal Bluetooth printer support (ESC/POS) and vernacular TTS voice readback via Sarvam Bulbul TTS.

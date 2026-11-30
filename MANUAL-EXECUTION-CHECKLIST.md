# DukaanSaathi — Manual Execution Checklist (Your Remaining Steps)

Everything achievable offline in the build environment is complete. Follow these exact steps on your local machine (with Node.js 26, Docker Desktop/Engine, internet access, and a microphone) to complete live verification, record the demo video, and submit.

---

## Step 1 — Install Dependencies, Lockfile & Production Build

```bash
unzip DukaanSaathi-Hackathon-Submission-FINAL.zip -d dukaansaathi-final
cd dukaansaathi-final

# Install exact dependencies and generate genuine package-lock.json
npm install

# Check dependency vulnerabilities (fix only safe, non-breaking issues)
npm audit

# Run all 83 automated tests, release integrity verifier, and Vite production build
npm test
npm run verify:release
npm run build
```

Expected: `83/83` tests pass, `verify:release` reports `ok: true` and `hasPackageLock: true`, and `dist/` builds cleanly with zero errors.

---

## Step 2 — Configure Live API Credentials & Encryption Key in `.env.local`

Create `.env.local` from the safe template (never commit `.env.local` or `.env` to Git):

```bash
cp .env.local.example .env.local
```

### 2a. Generate and set `DATA_ENCRYPTION_KEY`

Generate a unique 32-byte encryption key:

```bash
openssl rand -base64 32
```

Open `.env.local` and replace the placeholder `DATA_ENCRYPTION_KEY` value (`AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=`) with the generated value:

```env
DATA_ENCRYPTION_KEY=your_generated_32_byte_base64_key
```

> **Encryption key warning:**
> - Keep `DATA_ENCRYPTION_KEY` strictly private and back it up securely outside the repository. **Do not commit it to GitHub** or share it in logs/screenshots.
> - **Do not change or lose this key** after encrypted customer data (such as customer phone numbers encrypted by `api/src/crypto.js`) has been stored—doing so will make existing encrypted records undecryptable unless you perform an explicit decrypt/re-encrypt migration first.

### 2b. Set external provider credentials

In `.env.local`, fill in your real credentials for these four external services:

```env
SARVAM_API_KEY=your_real_sarvam_subscription_key
OPENAI_API_KEY=your_real_openai_api_key
SUPABASE_URL=https://YOUR_PROJECT_REF.supabase.co
SUPABASE_ANON_KEY=your_real_supabase_anon_or_publishable_key
```

### 2c. Local-only database & Valkey password notice

- The fixed hex PostgreSQL passwords (`POSTGRES_PASSWORD`, `POSTGRES_APP_PASSWORD`, `POSTGRES_WEBHOOK_PASSWORD`, `POSTGRES_WORKER_PASSWORD`) and Valkey password (`VALKEY_PASSWORD`) in `.env.local.example` and `docker-compose.local.yml` are **local-development defaults only** and **must not be reused in production**. For any staging or production deployment (`docker-compose.yml` + `.env`), generate fresh unique secrets with `openssl rand -hex 32` as documented in `README.md`.
- Keep `.env.local` strictly local (already ignored by `.gitignore` and `.dockerignore`). In your Supabase dashboard, enable Email Auth and add `http://localhost:8080` to allowed Site/Redirect URLs for local testing.

---

## Step 3 — Start Local Docker Compose Stack

```bash
sh scripts/start-local.sh
```
*(Or manually: `docker compose --env-file .env.local -f docker-compose.local.yml up --build`)*

Verify health in a second terminal:

```bash
curl -s http://localhost:8080/healthz
```

Expected JSON:
- `"ok": true`
- `"database": "connected"`
- `"rateLimitStore": "connected"`
- `"piiEncryption": true`
- `"auth": true`, `"llm": true`, `"transcription": true`

---

## Step 4 — Live End-to-End Verification Checklist (Browser + Mic + PostgreSQL)

Open `http://localhost:8080` in Chrome/Edge:

- [ ] **Auth & Shop Setup:** Open **Connect shop** → Create account / Sign in → Create a shop workspace.
- [ ] **Live Sarvam Voice + OpenAI Intent:** Select **Auto-detect** or **Hindi**, click **Speak**, grant microphone permission, and speak *"Ramesh ko 500 rupaye udhaar diya"*. Confirm Sarvam returns the transcript and language confidence.
- [ ] **Mandatory Review & Save:** Click **Understand**, verify the **Review before save** card shows `Ramesh` and `₹500`, then click **Confirm & save**.
- [ ] **Customer Balance & Payment:** Open **Customers**, search `Ramesh`, verify balance is `₹500.00`. Record a `₹200` payment (via voice or **Record payment** button) and verify balance drops to `₹300.00`.
- [ ] **Non-Destructive Reversal:** Click **Reverse** on the `₹200` payment, enter reason `"Entered by mistake"`, confirm a compensating entry is added, original entry shows `Reversed`, and balance returns to `₹500.00`.
- [ ] **PostgreSQL Persistence:** Hard-refresh the page (`Ctrl+Shift+R` / `Cmd+Shift+R`) and verify Ramesh's `₹500.00` balance and full ledger history persist from PostgreSQL.
- [ ] **Manual Fallback:** Click **Add udhaar** in Customers to verify manual credit entry works without voice.

---

## Step 5 — Record Your Demo Video (Max 3 Minutes; Aim for 60–90 Seconds)

- Follow `submission/DEMO_SCRIPT.md` (includes 75-second script, 6-frame storyboard, backup procedure, and pre-recording checklist).
- Note: Do **not** submit the bundled `web/public/DukaanSaathi-Demo-Video.mp4` as the final expanded demo—it is an older 84-second preview clip.
- Keep `.env.local`, `DATA_ENCRYPTION_KEY`, and any API keys completely off-screen.

---

## Step 6 — Initialize & Push Public GitHub Repository

```bash
git init
git add .
git status   # DOUBLE-CHECK: .env and .env.local MUST NOT appear here!
git commit -m "DukaanSaathi hackathon MVP submission (v1.2.1)"
git branch -M main
git remote add origin https://github.com/YOUR_USERNAME/dukaansaathi.git
git push -u origin main
```

---

## Step 7 — Final Hackathon Portal Submission

Submit:
1. Public GitHub repository URL (with `README.md`, `docker-compose.local.yml`, `docker-compose.yml`, and `package-lock.json` committed).
2. Exported Pitch Deck PDF (`submission/PITCH_DECK.pdf`).
3. Freshly recorded Demo Video (≤ 3 minutes).

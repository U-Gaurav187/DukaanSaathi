# DukaanSaathi — Hackathon Demo Script & Storyboard

**Target Duration:** 60–90 seconds (recommended; competition maximum is 3 minutes)  
**Product:** DukaanSaathi — The Voice-First Business Assistant for India's Kirana Shops  
**Note:** No new video recording was generated during this autonomous build. The repository retains an earlier 84-second preview clip (`web/public/DukaanSaathi-Demo-Video.mp4`) covering only the core voice-ledger prototype. Use this script to record a fresh end-to-end submission demo.

---

## 1. Compelling Demo Narrative

Millions of Indian kirana shopkeepers still track customer credit (*udhaar*) in paper notebooks and memory. When the counter gets busy, entries are forgotten, balances are disputed, and complex accounting software fails because it demands typing in English.

**DukaanSaathi** turns natural speech—in Hindi, Marathi, Bengali, Tamil, Gujarati, or English—into a verified digital ledger entry. Every financial entry requires explicit shopkeeper confirmation before writing to PostgreSQL, uses exact paise arithmetic, supports non-destructive reversals, and queues transactions offline in IndexedDB when shop connectivity drops.

---

## 2. Recommended 75-Second Recording Script

| Time | Scene | On-Screen Action | Narration (Read Naturally) |
|---|---|---|---|
| **0:00–0:10** | **1. Hook & Product Identity** | Show DukaanSaathi Voice Ledger dashboard with live ₹ metrics (`Sales Recorded Today`, `Customer Udhaar`, `Collected Today`, `Expenses Today`). | "India's kirana shopkeepers manage billions in customer credit using paper notebooks. DukaanSaathi makes digital udhaar as simple as speaking naturally." |
| **0:10–0:25** | **2. Voice-First Credit Entry & Mandatory Review** | Select **Hindi** or **Auto-detect**. Tap **Speak** (or load a real shop phrase: *"Ramesh ko 500 rupaye udhaar diya"* / *"रमेश को पाँच सौ रुपये उधार दिए"*). Click **Understand**. Show the **Review before save** card with extracted Customer, Action, and Amount (₹500). | "A shopkeeper speaks in Hindi, Marathi, Bengali, Tamil, Gujarati, or English. Sarvam Saaras v4 transcribes the audio and our server validates every rupee against the spoken words—never writing silently until the shopkeeper confirms." |
| **0:25–0:38** | **3. Confirm, Balance Update & Non-Destructive Reversal** | Click **Confirm & save**. Show Ramesh's balance increase by ₹500 and the entry appear in **Recent activity**. Open **Customers → Ramesh**, show chronological ledger history, then demonstrate **Reverse** on a mistaken entry (entering reason *"Entered by mistake"*), showing the compensating entry while preserving original history. | "Once confirmed, the ledger updates instantly with exact decimal arithmetic. If a mistake happens, owners can record a compensating reversal without ever deleting financial history." |
| **0:38–0:50** | **4. Voice Query & Manual Fallback** | Click *"Ramesh ka udhaar kitna hai?"* or speak it. Show the **From your ledger** answer panel + click **Speak back**. Briefly show manual entry in **Customers** / **Billing / POS**. | "Need a quick check at a busy counter? Just ask for a customer's balance or today's sales—and DukaanSaathi reads the verified ledger answer back aloud." |
| **0:50–1:03** | **5. Offline-First & Full Shop Operations** | Briefly switch to **Billing / POS** (show cart, partial payment → udhaar, receipt) and **Reports & expenses**. Mention or toggle offline mode to show IndexedDB queueing and sync status. | "When shop internet drops, DukaanSaathi caches the workspace in IndexedDB and queues transactions with UUID idempotency keys—preventing duplicate writes when reconnected." |
| **1:03–1:15** | **6. Architecture, Security & Close** | Return to Voice Ledger dashboard showing clean ₹ totals and privacy disclosure. | "Built with PostgreSQL forced Row-Level Security, AES-256-GCM encrypted phone numbers, and server-side Sarvam AI. DukaanSaathi: your shop, understood." |

---

## 3. Scene-by-Scene Storyboard

1. **Frame 1 — Counter Dashboard:** Clean deep-green & warm-paper kirana aesthetic; ₹ metrics front and center; zero developer clutter.
2. **Frame 2 — Multilingual Voice Composer:** Large mic button, 6-language selector (`Auto-detect`, `Hindi`, `English (India)`, `Marathi`, `Bengali`, `Tamil`, `Gujarati`), privacy disclosure, quick shop phrases.
3. **Frame 3 — Mandatory Confirmation Gate:** Highlighted green review card (`CHECK THIS BEFORE IT'S SAVED`), structured fields (`Action`, `Customer`, `Amount`, `Payment Method`), `Edit text` vs. `Confirm & save`.
4. **Frame 4 — Customer Ledger & Reversal:** Customer detail pane showing running balance, chronological entries, `Receipt` and `Reverse` controls, preserving full audit trail.
5. **Frame 5 — POS & Reports:** Fast counter billing with partial payment to udhaar, inventory low-stock watch, and daily sales/expense summary.
6. **Frame 6 — Offline Resilience:** Sync status indicator, IndexedDB outbox queue, and conflict review panel.

---

## 4. Backup Demonstration Procedure (If Live Mic / Network / APIs Fail)

1. **If microphone permission or Sarvam API is unavailable during recording:**
   - Use the built-in **Local Demo Mode** (works 100% offline in the browser with no external credentials required).
   - Click any of the multilingual example chips (e.g., `Hinglish · Add udhaar`, `Hindi · उधार`, `Marathi · उधार`, `Voice POS · Item sale`) or type directly into the command bar and click **Understand → Confirm & save**.
   - Explicitly state in narration: *"I'm demonstrating the workflow in local demo mode; live Sarvam Saaras v4 transcription and server-side LLM extraction activate automatically when API keys are configured on the server."*
2. **If Docker/PostgreSQL is unavailable on the recording machine:**
   - Run `npm run dev:web` or serve `web/` locally and demonstrate the full offline-first PWA workflow, while showing `docker-compose.local.yml` and `npm test` (83/83 passing) in a terminal split if desired.

---

## 5. Pre-Recording Checklist

- [ ] Use a clean browser profile (no personal bookmarks, tabs, or autofill popups).
- [ ] Reset demo workspace (`Reset demo data`) before starting so ₹ totals are clean and predictable.
- [ ] Verify **no `.env` files, API keys, passwords, or real customer phone numbers** appear anywhere on screen.
- [ ] Confirm browser zoom is `100%` at `1920×1080` (or `1280×720`) with clear audio levels.
- [ ] Test microphone input once before recording (or prepare the backup typed/chip flow).
- [ ] Keep final video strictly under **3:00** (aim for **60–90 seconds**).
- [ ] Never claim GST tax-invoice compliance or unmeasured speech-recognition accuracy percentages in the narration.

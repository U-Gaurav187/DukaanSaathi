# DukaanSaathi — Hackathon Demo Video Script & Storyboard

**Target Duration:** 90 seconds (Recommended) / Maximum 3 minutes (180 seconds)
**Product Identity:** DukaanSaathi — The Voice-First Business Assistant for India’s Kirana Shops

---

## 1. Compelling Demo Narrative
Every day, millions of Indian kirana shopkeepers manage customer credit (*udhaar*), cash sales, and collections during busy counter rushes using paper notebooks (*bahi-khata*) or memory. Existing accounting apps require typing through complex forms in English, while pure voice assistants risk writing misheard numbers directly into financial records.

**DukaanSaathi** solves both problems: speak naturally in Hindi, Marathi, Bengali, Tamil, Gujarati, or Hinglish, review the structured extraction on a high-contrast confirmation card, and tap **Confirm & save** to update the customer's digital udhaar ledger with exact integer-paise accuracy—even when the shop's internet drops.

---

## 2. Scene-by-Scene Storyboard & Recording Script (90-Second Cut)

### Scene 1: The Problem & The Voice-First Counter (0:00 – 0:15)
- **Visual on Screen:** Open DukaanSaathi on the **Voice ledger** view (`#view-voice`). Point out the headline *"Your shop, understood."* and the badge *"Nothing saves silently: Review → Confirm → Saved"*.
- **Voiceover Narration:**
  > "Meet DukaanSaathi—the voice-first digital ledger built for India's neighbourhood kirana shops. When three customers are waiting at the counter, a shopkeeper doesn't have time to type into accounting software. With DukaanSaathi, managing udhaar is as simple as speaking naturally."

### Scene 2: Multilingual Voice Udhaar Entry + Mandatory Confirmation (0:15 – 0:40)
- **Visual on Screen:**
  1. Select **Auto-detect** (or Hindi/Marathi) in the language selector (`#voiceLanguage`).
  2. Click the **Speak** button (`#micBtn`) or tap the Hindi/Hinglish chip: `"Ramesh ko 500 rupaye udhaar diya"` (or `"रमेश को पाँच सौ रुपये उधार दिए"`).
  3. Click **Understand →** (`#understandBtn`).
  4. Highlight the green **Check This Before It's Saved** review card (`#reviewPanel`) showing:
     - **Action:** Udhaar / Credit
     - **Customer:** Ramesh
     - **Amount:** ₹500.00
     - **Warning:** *"Nothing has been added to the ledger yet."*
  5. Click **Confirm & save ✓** (`#confirmEntry`).
  6. Show the **CUSTOMER UDHAAR** metric (`#outstanding`) and **Recent activity** list (`#recentEntries`) updating immediately.
- **Voiceover Narration:**
  > "The shopkeeper simply says: *'Ramesh ko 500 rupaye udhaar diya.'* Our server-side Sarvam AI speech integration and deterministic validator extract the customer, action, and exact amount—checking that 500 was actually spoken in the transcript. Crucially, DukaanSaathi never writes an uncertain voice interpretation silently into the ledger. The shopkeeper reviews the card and taps Confirm. Ramesh's balance and the shop's total outstanding udhaar update immediately."

### Scene 3: Recording a Customer Payment & Asking the Ledger (0:40 – 1:05)
- **Visual on Screen:**
  1. Enter or speak a Marathi or Hindi payment: `"रमेशकडून ३०० रुपये मिळाले"` / `"Ramesh se 300 rupaye vasool hue"`.
  2. Review and click **Confirm & save ✓**.
  3. Under **Ask Your Ledger**, tap `"Ramesh ka udhaar kitna hai?"`.
  4. Show the blue **From Your Ledger** answer panel (`#answerPanel`) displaying Ramesh's updated net balance, and click **◖ Speak back** (`#speakAnswer`).
  5. Switch to the **Customers** tab (`#view-customers`) and select **Ramesh** to show his complete chronological credit and payment history.
- **Voiceover Narration:**
  > "Whether a payment comes in via cash or UPI—in Hindi, Marathi, Bengali, Tamil, Gujarati, or English—DukaanSaathi logs the collection and recalculates the running balance using exact integer-paise arithmetic. The shopkeeper can even ask, *'Ramesh ka udhaar kitna hai?'* and hear the answer spoken back from confirmed records."

### Scene 4: Offline Resilience & Complete Shop Operations (1:05 – 1:30)
- **Visual on Screen:**
  1. Briefly open DevTools → Network → **Offline** (or point to the sync status indicator `#syncStatus`).
  2. Enter a manual transaction while offline; show it queued safely in local IndexedDB with an idempotency key. Reconnect to show automatic sync.
  3. Quickly click through **Billing / POS** (`#view-pos`), **Inventory** (`#view-inventory`), and **Reports** (`#view-reports`).
- **Voiceover Narration:**
  > "Because shop internet can drop anytime, DukaanSaathi is an installable offline-first PWA. Pending transactions queue locally in IndexedDB with UUID idempotency keys so retries never duplicate a debt. And as the shop grows, POS billing, inventory reorder alerts, and encrypted WhatsApp reminders are built right in. DukaanSaathi: voice speed with financial-grade trust."

---

## 3. Backup Demonstration Procedure (If Live Microphone or Internet Fails During Recording)
1. **If Live API / Internet Drops:** DukaanSaathi includes a built-in **Local Demo Mode** (`LOCAL DEMO` badge in top right) with a deterministic client-side fallback parser (`voice-core.js`) and sample chips.
2. **If Browser Microphone Permission Is Blocked:** Click any of the 15 pre-loaded multilingual shop phrase chips under `TRY A REAL SHOP PHRASE` (covering Hinglish, Hindi, Marathi, Bengali, Tamil, Gujarati, English, Voice POS, and Voice Inventory) or type directly into `#commandInput` and click **Understand →**.
3. **Resetting Between Takes:** Click **Reset demo data** (`#resetDemoBtn`) in the bottom-left sidebar and confirm in the modal to restore a clean, repeatable starting state in 1 second.

---

## 4. Pre-Recording Checklist
- [ ] Use a clean browser window at `1440x900` (desktop) and briefly show mobile responsive view (`390x844`).
- [ ] Ensure `.env`, terminal windows with keys, and personal bookmarks are hidden.
- [ ] Click **Reset demo data** before starting Take 1 so balances start clean.
- [ ] Test system audio capture so the **◖ Speak back** and **◖ Speak shop summary** voice output is audible.
- [ ] Do not claim live GST invoicing or completed 120-speaker audio benchmarks during narration.

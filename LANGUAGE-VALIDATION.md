# Multilingual validation status and native-speaker protocol

## Current status — do not market as native-speaker validated

The app is configured for Hindi (`hi-IN`), Marathi (`mr-IN`), Bengali (`bn-IN`), Tamil (`ta-IN`), Gujarati (`gu-IN`) and English (India, `en-IN`). The dedicated path uses Sarvam Saaras v4 with automatic language detection by default. The API response includes the detected language and provider confidence when supplied. The interface warns when confidence is below 65% and sends the user back to transcript review. Browser speech recognition is only a fallback; it uses the selected language or the browser locale, not reliable automatic language detection.

The repository now has **30 synthetic text fixtures (five per language)** covering credit, sale, collection, customer-balance query and today-sales query. The deterministic validator also recognises a conservative set of spoken amount words in the six languages and common Hinglish transliterations. For financial entries, the model's amount must match an explicit digit or supported number phrase in the transcript. An unsupported number phrase or mismatch remains invalid and is not saved as a transaction.

These are software regression fixtures, not audio samples, not a native-speaker review and not measured Sarvam/LLM accuracy. The number-word dictionary is intentionally incomplete; it must not be treated as a full language grammar. A shop user still reviews and confirms every financial transaction.

## Prepared speaker test set

`LANGUAGE-SPEAKER-TEST.csv` contains **120 test slots: 20 per language**. It allocates the first ten samples to speaker A and the next ten to speaker B. Each row has a task prompt, expected intent/action/customer/amount, and blank fields for the exact utterance, audio file, Sarvam transcript, detected language/confidence, LLM output, noise environment and reviewer sign-off.

A native speaker should interpret the English task prompt and say it naturally in the target language, including natural code-mixing where that is normal for their region. Do not ask speakers to read the same artificial translated sentence. Record the exact words they actually said in `nativeTranscriptGroundTruth`; retain the audio only with informed consent. Use fictional names and amounts in this dataset. Do not upload real customer names, balances, phone numbers or financial recordings into a test corpus.

Recommended capture conditions:

- Two speakers per language, ideally with different genders/accents/regions; record the dialect/region without recording unnecessary personal information.
- At least one quiet and one realistic shop-counter/noisy sample per speaker; use a phone at normal speaking distance.
- Keep audio under 25 seconds, use a normal device microphone, and record in the same environment intended for the demo.
- Run both automatic detection (`unknown`) and a manually selected language for a subset. Do not mix the two result groups when reporting scores.
- Store only consented test audio in a private location. The app sends audio to Sarvam; its processing/retention follows Sarvam's terms, not this repository.

## Evaluation and proposed launch gates

The no-dependency evaluator computes word error rate (WER), character error rate (CER), transcript exact rate, intent exact rate, amount exact rate and customer-name exact rate, grouped by language. It scores only the JSONL records supplied by the reviewer.

Create one JSON object per line with this shape:

```json
{"language":"hi-IN","speakerId":"speaker-a","referenceTranscript":"रमेश को 500 रुपये उधार दिए","transcript":"रमेश को 500 रुपये उधार दिए","provider":"sarvam-saaras","languageProbability":0.97,"expected":{"kind":"transaction","action":"credit","amount":500,"customerName":"रमेश"},"actual":{"kind":"transaction","action":"credit","amount":500,"customerName":"रमेश"}}
```

Run:

```bash
npm run evaluate:language -- ./private-language-results.jsonl ./private-language-report.json
```

Keep the recordings, JSONL file and report private; they may contain a speaker's voice and spoken data. Proposed acceptance gates (not achieved claims): **100% amount exactness**, **100% customer-name exactness for named ledger entries**, **at least 95% intent exactness**, and **WER no higher than 20%** per language. If a speaker's phrase is ambiguous or the transcript changes a number/name, the system should request correction rather than save. Review samples with the native speaker before final sign-off; do not rely only on aggregate scores.

## Sign-off table

| Language | Speaker sessions | Audio samples | Intent exact | Amount exact | Customer exact | WER | Native reviewer sign-off |
|---|---:|---:|---:|---:|---:|---:|---|
| Hindi | 0 | 0 | Pending | Pending | Pending | Pending | Pending |
| Marathi | 0 | 0 | Pending | Pending | Pending | Pending | Pending |
| Bengali | 0 | 0 | Pending | Pending | Pending | Pending | Pending |
| Tamil | 0 | 0 | Pending | Pending | Pending | Pending | Pending |
| Gujarati | 0 | 0 | Pending | Pending | Pending | Pending | Pending |
| English (India) | 0 | 0 | Pending | Pending | Pending | Pending | Pending |

**No audio or native-speaker sessions have been run in this workspace.** The blank speaker-test CSV is ready for the sessions; it must be completed on real recordings before publishing any language quality claim.

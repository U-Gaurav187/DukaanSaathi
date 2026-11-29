#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { evaluateLanguageRecords } from '../api/src/language-eval.js';

const input = process.argv[2];
if (!input) {
  console.error('Usage: node scripts/evaluate-language.mjs <evaluation.jsonl> [report.json]');
  process.exit(2);
}
const lines = fs.readFileSync(path.resolve(input), 'utf8').split(/\r?\n/u).filter(line => line.trim());
const records = lines.map((line, index) => {
  try { return JSON.parse(line); }
  catch { throw new Error(`Invalid JSON on line ${index + 1}`); }
});
const report = {
  generatedAt: new Date().toISOString(),
  records: records.length,
  note: 'Scores apply only to the supplied records. They are not provider-wide or native-speaker claims.',
  languages: evaluateLanguageRecords(records)
};
const output = process.argv[3];
const json = `${JSON.stringify(report, null, 2)}\n`;
if (output) fs.writeFileSync(path.resolve(output), json, { mode: 0o600 });
process.stdout.write(json);

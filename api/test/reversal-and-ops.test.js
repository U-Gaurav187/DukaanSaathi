import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseWithLlm } from '../src/intent.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '../..');

test('migration 008 enforces non-destructive single compensating reversals on ledger_transactions', () => {
  const sql = fs.readFileSync(path.join(root, 'db/init/008-transaction-reversals.sql'), 'utf8');
  assert.match(sql, /ADD COLUMN IF NOT EXISTS reversed_transaction_id UUID/);
  assert.match(sql, /FOREIGN KEY \(shop_id, reversed_transaction_id\)\s+REFERENCES ledger_transactions\(shop_id, id\)/);
  assert.match(sql, /CHECK \(reversed_transaction_id IS NULL OR reversed_transaction_id <> id\)/);
  assert.match(sql, /CREATE UNIQUE INDEX IF NOT EXISTS ledger_transactions_single_reversal_idx/);
  assert.doesNotMatch(sql, /DELETE FROM ledger_transactions/i);
});

test('server exposes authenticated role-checked idempotent transaction reversal route', () => {
  const server = fs.readFileSync(path.join(root, 'api/src/server.js'), 'utf8');
  const routeStart = server.indexOf("app.post('/api/v1/transactions/:transactionId/reverse'");
  assert.ok(routeStart > 0, 'Missing reversal route');
  const route = server.slice(routeStart, routeStart + 3200);
  assert.match(route, /requireAuth, requireShopId/);
  assert.match(route, /!\['owner', 'manager'\]\.includes\(role\)/);
  assert.match(route, /reversalSchema\.parse\(req\.body\)/);
  assert.match(route, /alreadyReversed/);
  assert.match(route, /idempotencyConflict/);
  assert.match(route, /ledger\.transaction\.reversed/);
  assert.doesNotMatch(route, /DELETE FROM ledger_transactions/i);
});

test('frontend wires non-destructive reversal, customer search, and manual credit entry cleanly', () => {
  const app = fs.readFileSync(path.join(root, 'web/app.js'), 'utf8');
  const html = fs.readFileSync(path.join(root, 'web/index.html'), 'utf8');
  assert.match(app, /async function reverseTransaction\(tx\)/);
  assert.match(app, /const clientId = makeId\(\);/);
  assert.match(app, /await refreshCloudLedger\(false\);/);
  assert.match(app, /\/api\/v1\/transactions\/\$\{encodeURIComponent\(tx\.id\)\}\/reverse/);
  assert.match(app, /Compensating reversal recorded\. Original entry preserved\./);
  assert.match(app, /async function recordCustomerCredit\(customer\)/);
  assert.match(html, /id="customerSearch"/);
  assert.doesNotMatch(app, /\.innerHTML\s*=/);
  assert.doesNotMatch(app, /loadCloudLedger|saveDemoState/);
});

test('UI CSS fixes prevent toast click interception and badge dot duplication', () => {
  const css = fs.readFileSync(path.join(root, 'web/styles.css'), 'utf8');
  assert.match(css, /\.toast-region\{[^}]*pointer-events:none/);
  assert.match(css, /\.demo-badge>span:first-child\{/);
});

test('Caddyfile allows same-origin camera permission for HTTPS barcode scanning', () => {
  const caddy = fs.readFileSync(path.join(root, 'ops/Caddyfile'), 'utf8');
  assert.match(caddy, /Permissions-Policy "microphone=\(self\), camera=\(self\), geolocation=\(\)"/);
});

test('local Docker Compose and .env.local.example use valid hex DB passwords required by 001-bootstrap.sh', () => {
  const localCompose = fs.readFileSync(path.join(root, 'docker-compose.local.yml'), 'utf8');
  const envLocal = fs.readFileSync(path.join(root, '.env.local.example'), 'utf8');
  assert.match(localCompose, /127\.0\.0\.1:8080:8080/);
  assert.match(localCompose, /NODE_ENV: development/);
  assert.match(localCompose, /\.\/db\/init:\/docker-entrypoint-initdb\.d:ro/);
  assert.match(localCompose, /postgres:17\.12-alpine/);
  assert.match(localCompose, /valkey\/valkey:8\.1\.11-alpine/);
  for (const key of ['POSTGRES_APP_PASSWORD', 'POSTGRES_WEBHOOK_PASSWORD', 'POSTGRES_WORKER_PASSWORD']) {
    const match = envLocal.match(new RegExp(`^${key}=([A-Fa-f0-9]+)$`, 'm'));
    assert.ok(match && match[1].length >= 32, `${key} in .env.local.example must be a valid hex string for 001-bootstrap.sh`);
  }
});

test('LLM intent parser handles missing API key, HTTP errors, malformed JSON, and ambiguous outputs safely', async () => {
  const originalFetch = globalThis.fetch;
  const originalKey = process.env.OPENAI_API_KEY;
  try {
    delete process.env.OPENAI_API_KEY;
    await assert.rejects(() => parseWithLlm('Ramesh ko 500 rupaye udhaar diya'), err => err.status === 503);

    process.env.OPENAI_API_KEY = 'test-key';
    globalThis.fetch = async () => new Response('rate limit', { status: 429 });
    await assert.rejects(() => parseWithLlm('Ramesh ko 500 rupaye udhaar diya'), err => err.status === 503);

    globalThis.fetch = async () => new Response('upstream error', { status: 500 });
    await assert.rejects(() => parseWithLlm('Ramesh ko 500 rupaye udhaar diya'), err => err.status === 502);

    globalThis.fetch = async () => new Response(JSON.stringify({ output_text: '{broken-json' }), { status: 200 });
    await assert.rejects(() => parseWithLlm('Ramesh ko 500 rupaye udhaar diya'), err => err.status === 502);

    globalThis.fetch = async () => new Response(JSON.stringify({ output_text: '' }), { status: 200 });
    await assert.rejects(() => parseWithLlm('Ramesh ko 500 rupaye udhaar diya'), err => err.status === 502);

    globalThis.fetch = async () => new Response(JSON.stringify({
      output_text: JSON.stringify({ kind: 'invalid', action: null, query: null, customerName: null, amount: null, paymentMethod: null, productName: null, quantity: null, category: null })
    }), { status: 200 });
    const ambiguous = await parseWithLlm('hello there');
    assert.equal(ambiguous.kind, 'invalid');
  } finally {
    globalThis.fetch = originalFetch;
    if (originalKey === undefined) delete process.env.OPENAI_API_KEY; else process.env.OPENAI_API_KEY = originalKey;
  }
});

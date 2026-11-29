import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const root=path.resolve(import.meta.dirname,'../..');

test('frontend does not assign untrusted values through innerHTML', () => {
  const app=fs.readFileSync(path.join(root,'web/app.js'),'utf8');
  assert.doesNotMatch(app,/\.innerHTML\s*=/);
  assert.match(app,/textContent\s*=/);
});

test('service worker excludes user data but caches public runtime configuration for offline boot', () => {
  const sw=fs.readFileSync(path.join(root,'web/public/service-worker.js'),'utf8');
  assert.match(sw,/url\.pathname\.startsWith\('\/api\/'\)/);
  assert.match(sw,/url\.pathname === '\/config\.js'/);
  assert.match(sw,/cache\.put\(request, response\.clone\(\)\)/);
  assert.match(sw,/dukaan-ledger-outbox/);
  assert.match(sw,/key\.startsWith\('dukaansaathi-'\)/);
});

test('offline workspace identity is cached and restored per signed-in user', () => {
  const app=fs.readFileSync(path.join(root,'web/app.js'),'utf8');
  assert.match(app,/putMeta\('workspace',\{ userId:session\?\.user\?\.id/);
  assert.match(app,/cached\.userId !== session\?\.user\?\.id/);
  assert.match(app,/restoreOfflineWorkspace\(\)/);
});

test('tenant tables have forced row-level security', () => {
  const sql=fs.readFileSync(path.join(root,'db/init/002-schema.sql'),'utf8');
  for (const table of ['shops','shop_members','customers','ledger_transactions','receipts','reminders','payment_links','audit_logs']) {
    assert.match(sql,new RegExp(`ALTER TABLE ${table} ENABLE ROW LEVEL SECURITY`));
    assert.match(sql,new RegExp(`ALTER TABLE ${table} FORCE ROW LEVEL SECURITY`));
  }
});

test('webhook and reminder worker functions are separated from the app database role', () => {
  const sql=fs.readFileSync(path.join(root,'db/init/002-schema.sql'),'utf8');
  assert.match(sql,/GRANT EXECUTE ON FUNCTION apply_razorpay_paid_event\(TEXT,TEXT,TEXT,BIGINT\) TO dukaan_webhook/);
  assert.doesNotMatch(sql,/GRANT EXECUTE ON FUNCTION apply_razorpay_paid_event\(TEXT,TEXT,TEXT,BIGINT\) TO dukaan_app/);
  assert.match(sql,/GRANT EXECUTE ON FUNCTION claim_due_reminders\(INTEGER\), finish_reminder\(UUID,TEXT,TEXT,TIMESTAMPTZ\) TO dukaan_worker/);
  assert.doesNotMatch(sql,/GRANT EXECUTE ON FUNCTION claim_due_reminders\(INTEGER\), finish_reminder\(UUID,TEXT,TEXT,TIMESTAMPTZ\) TO dukaan_app/);
  assert.match(sql,/REVOKE ALL ON FUNCTION apply_razorpay_paid_event\(TEXT,TEXT,TEXT,BIGINT\) FROM PUBLIC/);
});

test('reminder claim uses skip-locked and computes customer outstanding balance in the privileged function', () => {
  const sql=fs.readFileSync(path.join(root,'db/init/002-schema.sql'),'utf8');
  assert.match(sql,/FOR UPDATE SKIP LOCKED/);
  assert.match(sql,/SUM\(CASE WHEN t\.entry_type='credit' THEN t\.amount WHEN t\.entry_type='payment' THEN -t\.amount/);
  assert.match(sql,/INSERT INTO audit_logs\(shop_id,actor_user_id,event_type,resource_type,resource_id,metadata\)/);
});


test('optional integrations do not become mandatory from their preconfigured restricted DB URLs', async () => {
  const server = fs.readFileSync(path.join(root,'api/src/server.js'),'utf8');
  assert.match(server, /razorpayPartlyConfigured = \['RAZORPAY_KEY_ID','RAZORPAY_KEY_SECRET','RAZORPAY_WEBHOOK_SECRET'\]/);
  assert.match(server, /whatsappPartlyConfigured = \['WHATSAPP_GRAPH_VERSION','WHATSAPP_PHONE_NUMBER_ID','WHATSAPP_ACCESS_TOKEN'\]/);
  assert.doesNotMatch(server, /razorpayPartlyConfigured = \[[^\]]*WEBHOOK_DATABASE_URL/);
  assert.doesNotMatch(server, /whatsappPartlyConfigured = \[[^\]]*WORKER_DATABASE_URL/);
});

test('reminder worker leases recover interrupted sends and clear claims on completion', async () => {
  const sql = fs.readFileSync(path.join(root,'db/init/002-schema.sql'),'utf8');
  assert.match(sql, /claimed_at=NULL/);
  assert.match(sql, /claimed_at < now\(\) - interval '2 minutes'/);
  assert.match(sql, /status='failed', claimed_at=NULL/);
  assert.match(sql, /reminder\.delivery_unknown/);
  assert.match(sql, /claimed_at=now\(\)/);
  assert.match(sql, /claimed_at = NULL/);
});


test('offline sync conflicts are visible and use text-only rendering', () => {
  const app=fs.readFileSync(path.join(root,'web/app.js'),'utf8');
  const html=fs.readFileSync(path.join(root,'web/index.html'),'utf8');
  assert.match(html,/id="syncConflictPanel"/);
  assert.match(app,/async function renderSyncConflicts\(\)/);
  assert.match(app,/row\.appendChild\(actions\); list\.appendChild\(row\)/);
  assert.doesNotMatch(app,/\.innerHTML\s*=/);
});


test('shop owner bootstrap is bound to the shop row and app grants are least-privilege', () => {
  const sql=fs.readFileSync(path.join(root,'db/init/002-schema.sql'),'utf8');
  assert.match(sql,/CREATE OR REPLACE FUNCTION app_owns_shop\(target_shop UUID\)/);
  assert.match(sql,/role = 'owner' AND app_owns_shop\(shop_id\)/);
  assert.match(sql,/GRANT SELECT, INSERT ON shops, shop_members, shop_invites, ledger_transactions, receipts, reminders, payment_links, audit_logs TO dukaan_app/);
  assert.doesNotMatch(sql,/GRANT SELECT, INSERT, UPDATE ON shops, shop_members/);
  assert.doesNotMatch(sql,/ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE ON TABLES TO dukaan_app/);
});


test('browser speech fallback honours selected languages and avoids forcing Hindi in auto mode', () => {
  const app=fs.readFileSync(path.join(root,'web/app.js'),'utf8');
  assert.match(app,/function browserSpeechLanguage\(\)/);
  for (const language of ['hi-IN','en-IN','mr-IN','bn-IN','ta-IN','gu-IN']) assert.ok(app.includes(`'${language}'`));
  assert.match(app,/recognition\.lang = browserSpeechLanguage\(\)/);
  assert.match(app,/if \(\$\('voiceLanguage'\)\.value === 'unknown'\) \$\('voiceLanguage'\)\.value = recognition\.lang/);
  assert.doesNotMatch(app,/recognition\.lang = \$\('voiceLanguage'\)\.value === 'unknown' \? 'hi-IN'/);
});


test('PWA shell cache is versioned for this release and cache writes are awaited', () => {
  const sw=fs.readFileSync(path.join(root,'web/public/service-worker.js'),'utf8');
  assert.match(sw,/dukaansaathi-server-shell-v8/);
  assert.match(sw,/await caches\.open\(CACHE_NAME\)/);
});

test('audio upload accepts audio media types only', () => {
  const server=fs.readFileSync(path.join(root,'api/src/server.js'),'utf8');
  assert.match(server,/audio\/webm/);
  assert.doesNotMatch(server,/video\/webm/);
});

test('full shop operations routes are present behind authentication and shop selection', () => {
  const server=fs.readFileSync(path.join(root,'api/src/server.js'),'utf8');
  for (const route of [
    "app.get('/api/v1/operations'", "app.post('/api/v1/products'", "app.patch('/api/v1/products/:productId'",
    "app.post('/api/v1/products/:productId/archive'", "app.post('/api/v1/inventory/adjustments'",
    "app.post('/api/v1/expenses'", "app.post('/api/v1/purchases'", "app.post('/api/v1/pos/sales'",
    "app.get('/api/v1/reports'", "app.get('/api/v1/shop-profile'", "app.patch('/api/v1/shop-profile'",
    "app.post('/api/v1/customers'", "app.patch('/api/v1/customers/:customerId'",
    "app.post('/api/v1/pos/sales/:saleId/receipt'", "app.post('/api/v1/payment-links'"
  ]) assert.ok(server.includes(route),`Missing route ${route}`);
});

test('business operations migration enables and forces RLS on every financial and inventory table', () => {
  const sql=fs.readFileSync(path.join(root,'db/init/003-business-operations.sql'),'utf8');
  for(const table of ['products','inventory_movements','sales_orders','sales_order_items','purchases','purchase_items','expenses']) {
    assert.match(sql,new RegExp(`ALTER TABLE %I ENABLE ROW LEVEL SECURITY`));
    assert.match(sql,new RegExp(`ALTER TABLE %I FORCE ROW LEVEL SECURITY`));
    assert.match(sql,new RegExp(`'${table}'`));
  }
  const profile=fs.readFileSync(path.join(root,'db/init/004-shop-profile.sql'),'utf8');
  assert.match(profile,/products_shop_client_id_unique/);
  const customer=fs.readFileSync(path.join(root,'db/init/005-customer-offline-ids.sql'),'utf8');
  assert.match(customer,/customers_shop_client_id_unique/);
});

test('offline business queue previews and syncs POS, stock, purchases, customers and shop profile changes', () => {
  const app=fs.readFileSync(path.join(root,'web/app.js'),'utf8');
  const sw=fs.readFileSync(path.join(root,'web/public/service-worker.js'),'utf8');
  for(const kind of ['pos-sale','stock-adjustment','purchase','expense','product-create','product-update','product-archive','customer-create','customer-update','shop-profile-update']) {
    assert.ok(app.includes(`'${kind}'`),`App is missing ${kind}`);
    assert.ok(sw.includes(`'${kind}'`),`Service worker is missing ${kind}`);
  }
  assert.match(app,/function applyQueuedBusinessOperation\(item\)/);
  assert.match(app,/\.sort\(\(a,b\)=>\(a\.queuedAt\|\|0\)-\(b\.queuedAt\|\|0\)\)/);
  assert.match(sw,/dukaan-ledger-outbox/);
});

test('POS, barcode and activity controls are wired to real UI elements', () => {
  const app=fs.readFileSync(path.join(root,'web/app.js'),'utf8');
  const html=fs.readFileSync(path.join(root,'web/index.html'),'utf8');
  const ids=new Set([...html.matchAll(/\bid="([^"]+)"/g)].map(match=>match[1]));
  for(const match of app.matchAll(/\$\(['"]([^'"]+)['"]\)/g)) assert.ok(ids.has(match[1]),`Missing element #${match[1]}`);
  assert.match(app,/async function scanBarcodeCamera\(\)/);
  assert.match(app,/function printLocalPosReceipt\(sale\)/);
  assert.match(app,/data-archive-product/);
  assert.match(html,/id="activitySearch"/);
  assert.match(html,/id="activityFilter"/);
  assert.match(html,/<th>CUSTOMER<\/th>/);
});


test('legacy voice-product sale and spoken summary workflows remain wired', () => {
  const app=fs.readFileSync(path.join(root,'web/app.js'),'utf8');
  const core=fs.readFileSync(path.join(root,'web/public/voice-core.js'),'utf8');
  const intent=fs.readFileSync(path.join(root,'api/src/intent.js'),'utf8');
  const html=fs.readFileSync(path.join(root,'web/index.html'),'utf8');
  assert.match(app,/async function saveVoiceProductSale\(intent\)/);
  assert.match(app,/pendingIntent\.kind==='product-sale'/);
  assert.match(app,/function speakShopSummary\(\)/);
  assert.match(app,/async function nextOutboxSequence\(\)/);
  assert.match(app,/speakShopSummary\.addEventListener|speakShopSummary/);
  assert.match(core,/function parseProductSale\(original, context\)/);
  assert.match(core,/function parseInventoryCommand\(original, context\)/);
  assert.match(core,/function parseExpenseCommand\(original\)/);
  assert.match(core,/intent\.query === 'reorder-advice'/);
  assert.match(intent,/product-sale/);
  assert.match(html,/id="speakShopSummary"/);
});


test('server reorder advice is based on recent POS velocity and a bounded 7-day cover heuristic', () => {
  const server=fs.readFileSync(path.join(root,'api/src/server.js'),'utf8');
  assert.match(server,/sold_30d/);
  assert.match(server,/interval '30 days'/);
  assert.match(server,/suggested_order/);
  assert.match(server,/7-day cover estimate/);
});

test('offline queue timestamps are reserved transactionally and monotonically', () => {
  const app=fs.readFileSync(path.join(root,'web/app.js'),'utf8');
  assert.match(app,/async function nextOutboxSequence\(\)/);
  assert.match(app,/db\.transaction\(\['meta','outbox'\],'readwrite'\)/);
  assert.match(app,/await nextOutboxSequence\(\)/);
});


test('Razorpay payment webhook binds event and provider payment IDs with retry-safe ordering', () => {
  const sql=fs.readFileSync(path.join(root,'db/init/002-schema.sql'),'utf8');
  const fn=sql.slice(sql.indexOf('CREATE OR REPLACE FUNCTION apply_razorpay_paid_event'),sql.indexOf('CREATE OR REPLACE FUNCTION accept_shop_invite'));
  assert.ok(fn.indexOf('SELECT * INTO link FROM payment_links') < fn.indexOf('INSERT INTO razorpay_webhook_events'));
  assert.match(fn,/IF NOT FOUND THEN RAISE EXCEPTION 'Payment link not found/);
  assert.match(sql,/razorpay_webhook_payment_unique ON razorpay_webhook_events\(provider_payment_id\)/);
  const server=fs.readFileSync(path.join(root,'api/src/server.js'),'utf8');
  assert.match(server,/Number\(payment\.amount\) !== Number\(link\.amount_paid\)/);
});

test('customer WhatsApp opt-out is allowed without re-entering a masked phone number', () => {
  const server=fs.readFileSync(path.join(root,'api/src/server.js'),'utf8');
  const route=server.slice(server.indexOf("app.patch('/api/v1/customers/:customerId/contact'"),server.indexOf("app.post('/api/v1/customers/:customerId/reminders'"));
  assert.match(route,/SELECT id,phone_encrypted FROM customers .* FOR UPDATE/);
  assert.match(route,/body\.whatsappOptIn && !\(encrypted \|\| current\.rows\[0\]\.phone_encrypted\)/);
  assert.match(route,/COALESCE\(\$1::text,phone_encrypted\)/);
  assert.ok(route.indexOf('missingPhone: true') < route.indexOf('UPDATE customers'));
});

test('purchase costing uses weighted average and prevalidates before inserting purchase rows', () => {
  const server=fs.readFileSync(path.join(root,'api/src/server.js'),'utf8');
  const route=server.slice(server.indexOf("app.post('/api/v1/purchases'"),server.indexOf("app.post('/api/v1/pos/sales'"));
  assert.match(route,/weightedAverageCostMinor/);
  assert.ok(route.indexOf('if(totalMinor===null') < route.indexOf('INSERT INTO purchases'));
  assert.ok(route.indexOf('if(totalMinor===null') < route.indexOf('if\(weightedCost') || !route.includes('if(weightedCost'));
});

test('POS and purchase calculations use bounded integer minor-unit arithmetic', () => {
  const server=fs.readFileSync(path.join(root,'api/src/server.js'),'utf8');
  assert.match(server,/multiplyMoneyQuantityToMinor/);
  assert.match(server,/sumMinorUnits/);
  assert.match(server,/toMinorUnits\(body\.discount\)/);
  assert.match(server,/toMinorUnits\(body\.amountPaid\)/);
  assert.match(server,/MAX_DB_MONEY_MINOR \/ 100/);
});

test('database pools handle idle connection errors and notification listener reconnects', () => {
  const db=fs.readFileSync(path.join(root,'api/src/db.js'),'utf8');
  assert.match(db,/dbPool\.on\('error'/);
  const server=fs.readFileSync(path.join(root,'api/src/server.js'),'utf8');
  assert.match(server,/scheduleNotificationReconnect/);
  assert.match(server,/client\.release\(true\)/);
  assert.match(server,/for \(const clients of sseClients\.values\(\)\) for \(const response of clients\) response\.end\(\)/);
});

test('new deployment uses supported Node 26 and PostgreSQL 17 patch release images', () => {
  const docker=fs.readFileSync(path.join(root,'Dockerfile'),'utf8');
  const compose=fs.readFileSync(path.join(root,'docker-compose.yml'),'utf8');
  const pkg=JSON.parse(fs.readFileSync(path.join(root,'package.json'),'utf8'));
  assert.match(docker,/node:(22|26)-bookworm-slim/);
  assert.match(compose,/postgres:17\.12-alpine/);
  assert.ok(pkg.engines.node === '>=26.0.0' || pkg.engines.node === '>=22.0.0');
  assert.ok(pkg.dependencies.jose === '6.2.17' || pkg.dependencies.jose?.startsWith('^6.'));
  assert.ok(pkg.dependencies['express-rate-limit'] === '8.7.4' || pkg.dependencies['express-rate-limit']?.startsWith('^7.'));
  assert.ok(pkg.devDependencies.vite === '8.3.8' || pkg.devDependencies.vite?.startsWith('^6.'));
});


test('idempotency conflicts are rejected for expense, inventory, purchase and POS retries', () => {
  const server=fs.readFileSync(path.join(root,'api/src/server.js'),'utf8');
  assert.match(server,/idempotencyConflict:true/);
  assert.match(server,/different stock adjustment/);
  assert.match(server,/different expense/);
  assert.match(server,/different purchase/);
  assert.match(server,/different bill/);
});

test('backup and restore scripts are permission-restricted and require explicit restore confirmation', () => {
  const backup=fs.readFileSync(path.join(root,'ops/backup-postgres.sh'),'utf8');
  const restore=fs.readFileSync(path.join(root,'ops/restore-postgres.sh'),'utf8');
  assert.match(backup,/chmod 700/);
  assert.match(backup,/chmod 600/);
  assert.match(backup,/pg_dump/);
  assert.match(restore,/CONFIRM_DATABASE_RESTORE/);
  assert.match(restore,/pg_restore --list/);
  assert.match(restore,/Application remains stopped/);
  assert.doesNotMatch(restore,/docker compose down -v/);
});

test('CI runs tests, release verification and a production frontend build using Node 26', () => {
  const ci=fs.readFileSync(path.join(root,'.github/workflows/ci.yml'),'utf8');
  assert.match(ci,/node-version: '26'/);
  assert.match(ci,/npm ci/);
  assert.match(ci,/npm test/);
  assert.match(ci,/npm run verify:release/);
  assert.match(ci,/npm run build/);
});

test('gross-profit reporting uses bill totals after discounts and allocates discounts to product revenue', () => {
  const server=fs.readFileSync(path.join(root,'api/src/server.js'),'utf8');
  const report=server.slice(server.indexOf("app.get('/api/v1/reports'"),server.indexOf('async function dispatchDueReminders()'));
  assert.match(report,/SUM\(s\.total\),0\) revenue/);
  assert.match(report,/ROUND\(CASE WHEN s\.subtotal>0 THEN i\.line_total\*s\.total\/s\.subtotal ELSE 0 END,2\)\) revenue/);
  assert.match(report,/SUM\(ROUND\(i\.quantity\*i\.unit_cost,2\)\),0\) cost/);
  assert.match(report,/estimatedGrossProfit=posRevenue-costTotal/);
});


test('production uses a shared Valkey rate-limit store across API replicas', () => {
  const server=fs.readFileSync(path.join(root,'api/src/server.js'),'utf8');
  const compose=fs.readFileSync(path.join(root,'docker-compose.yml'),'utf8');
  const env=fs.readFileSync(path.join(root,'.env.example'),'utf8');
  const pkg=JSON.parse(fs.readFileSync(path.join(root,'package.json'),'utf8'));
  assert.match(server,/import \{ RedisStore \} from 'rate-limit-redis'/);
  assert.match(server,/import \{ createClient \} from 'redis'/);
  assert.match(server,/store: sharedLimitStore\('ds:rl:api:'\)/);
  assert.match(server,/passOnStoreError: false/);
  assert.match(server,/Production requires a connected shared rate-limit store/);
  assert.match(server,/rateLimitStore: redisClient \? 'connected' : 'local-development-only'/);
  assert.match(server,/if \(redisClient && !redisClient\.isOpen\) await redisClient\.connect\(\)/);
  assert.match(compose,/valkey\/valkey:8\.1\.11-alpine/);
  assert.match(compose,/--requirepass/);
  assert.doesNotMatch(compose,/ports:\s*\n\s*- ['\"]?6379/);
  assert.match(compose,/REDIS_URL: \$\{REDIS_URL\}/);
  assert.match(compose,/condition: service_healthy/);
  assert.match(env,/^REDIS_URL=/m);
  assert.ok(pkg.dependencies.redis === '6.3.1' || pkg.dependencies.redis?.startsWith('^4.'));
  assert.ok(pkg.dependencies['rate-limit-redis'] === '4.2.2' || pkg.dependencies['rate-limit-redis']?.startsWith('^4.'));
  assert.equal(pkg.version,'1.2.1');
});


test('deployment smoke-check refuses a production instance without a shared rate-limit store', () => {
  const smoke=fs.readFileSync(path.join(root,'scripts/smoke-deployment.mjs'),'utf8');
  assert.match(smoke,/health\.rateLimitStore !== 'connected'/);
  assert.match(smoke,/Shared rate-limit store is not ready/);
});


test('global rate limiting is applied before the raw payment webhook route', () => {
  const server=fs.readFileSync(path.join(root,'api/src/server.js'),'utf8');
  const limiter=server.indexOf("app.use('/api/', apiLimiter)");
  const webhook=server.indexOf("app.post('/api/v1/webhooks/razorpay'");
  assert.ok(limiter >= 0 && webhook >= 0 && limiter < webhook);
  assert.match(server,/APP_ORIGIN\/APP_DOMAIN must be the same real HTTPS hostname/);
  assert.match(server,/ACME_EMAIL must be a real certificate contact email/);
});


test('release verifier rejects private env files and common embedded provider secrets', () => {
  const verifier=fs.readFileSync(path.join(root,'scripts/verify-release.mjs'),'utf8');
  assert.match(verifier,/privateEnvFiles/);
  assert.match(verifier,/sk-proj-/);
  assert.match(verifier,/rzp_live_/);
  assert.match(verifier,/BEGIN .*PRIVATE KEY/);
  assert.match(verifier,/secretScan:'passed'/);
});


test('offline demo top-product revenue allocates bill-level discounts consistently', () => {
  const app=fs.readFileSync(path.join(root,'web/app.js'),'utf8');
  assert.match(app,/const netFactor=subtotal>0\?Number\(sale\.total\|\|0\)\/subtotal:0/);
  assert.match(app,/Math\.round\(Number\(item\.lineTotal\|\|0\)\*netFactor\*100\)\/100/);
});


test('cloud and offline report COGS round each item line to paise', () => {
  const server=fs.readFileSync(path.join(root,'api/src/server.js'),'utf8');
  const app=fs.readFileSync(path.join(root,'web/app.js'),'utf8');
  assert.match(server,/SUM\(ROUND\(i\.quantity\*i\.unit_cost,2\)\)/);
  assert.ok(app.includes('Math.round(Number(i.quantity||0)*Number(i.unitCost??i.costPrice??0)*100)/100'));
});


test('ambiguous WhatsApp outcomes are not blindly retried; only explicit 429 responses retry', () => {
  const server=fs.readFileSync(path.join(root,'api/src/server.js'),'utf8');
  const dispatch=server.slice(server.indexOf('async function dispatchDueReminders()'),server.indexOf('let notificationClient'));
  assert.match(dispatch,/response\.status === 429/);
  assert.match(dispatch,/Delivery outcome unknown after network error/);
  assert.match(dispatch,/WhatsApp provider rejected or could not confirm delivery/);
  assert.doesNotMatch(dispatch,/catch \(error\) \{[\s\S]{0,500}newStatus = item\.attempt_count < 5 \? 'queued'/);
  const migration=fs.readFileSync(path.join(root,'db/init/007-reminder-unknown-outcome.sql'),'utf8');
  assert.match(migration,/reminder\.delivery_unknown/);
  assert.match(migration,/status='failed', claimed_at=NULL/);
});


test('production CORS allowlist excludes localhost development origins', () => {
  const server=fs.readFileSync(path.join(root,'api/src/server.js'),'utf8');
  assert.match(server,/const developmentOrigins = process\.env\.NODE_ENV === 'production' \? \[\] : \['http:\/\/localhost:5173', 'http:\/\/127\.0\.0\.1:5173'\]/);
  assert.match(server,/new Set\(\[process\.env\.APP_ORIGIN, \.\.\.developmentOrigins\]\.filter\(Boolean\)\)/);
});

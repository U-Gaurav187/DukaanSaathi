import 'node:process';
import { randomUUID, randomBytes, createHash, createHmac, timingSafeEqual } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import multer from 'multer';
import { rateLimit } from 'express-rate-limit';
import { RedisStore } from 'rate-limit-redis';
import { createClient } from 'redis';
import { z } from 'zod';
import { pool, webhookPool, workerPool, withTenant, withUser, withNewShop, appendAudit, closePool } from './db.js';
import { requireAuth, requireShopId } from './auth.js';
import { encryptPii, decryptPii, hasEncryptionKey } from './crypto.js';
import { parseWithLlm } from './intent.js';
import { transcribeWithSarvam } from './speech.js';
import { MAX_DB_MONEY_MINOR, fromMinorUnits, hasDecimalPlaces, multiplyMoneyQuantityToMinor, sumMinorUnits, toMinorUnits, weightedAverageCostMinor } from './numeric.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '../..');
const DIST = path.join(ROOT, 'dist');
if (process.env.NODE_ENV === 'production') {
  const required = ['APP_ORIGIN','DATABASE_URL','SUPABASE_URL','SUPABASE_ANON_KEY','OPENAI_API_KEY','SARVAM_API_KEY','DATA_ENCRYPTION_KEY','REDIS_URL'];
  const missing = required.filter(key => !process.env[key] || process.env[key].includes('REPLACE_WITH') || process.env[key].includes('YOUR_'));
  try {
    const origin = new URL(process.env.APP_ORIGIN || '');
    if (origin.protocol !== 'https:' || origin.origin !== process.env.APP_ORIGIN || !process.env.APP_DOMAIN || origin.hostname !== process.env.APP_DOMAIN || origin.hostname.endsWith('.example.com')) missing.push('APP_ORIGIN/APP_DOMAIN must be the same real HTTPS hostname');
  } catch { missing.push('APP_ORIGIN must be a valid HTTPS origin'); }
  if (!process.env.ACME_EMAIL || process.env.ACME_EMAIL.endsWith('@example.com')) missing.push('ACME_EMAIL must be a real certificate contact email');
  const razorpayPartlyConfigured = ['RAZORPAY_KEY_ID','RAZORPAY_KEY_SECRET','RAZORPAY_WEBHOOK_SECRET'].some(key => Boolean(process.env[key]));
  const whatsappPartlyConfigured = ['WHATSAPP_GRAPH_VERSION','WHATSAPP_PHONE_NUMBER_ID','WHATSAPP_ACCESS_TOKEN'].some(key => Boolean(process.env[key]));
  if (razorpayPartlyConfigured) missing.push(...['RAZORPAY_KEY_ID','RAZORPAY_KEY_SECRET','RAZORPAY_WEBHOOK_SECRET','WEBHOOK_DATABASE_URL'].filter(key => !process.env[key] || process.env[key].includes('REPLACE_WITH') || process.env[key].includes('YOUR_')));
  if (whatsappPartlyConfigured) missing.push(...['WHATSAPP_GRAPH_VERSION','WHATSAPP_PHONE_NUMBER_ID','WHATSAPP_ACCESS_TOKEN','WHATSAPP_TEMPLATE_NAME','WHATSAPP_TEMPLATE_LANGUAGE','WORKER_DATABASE_URL'].filter(key => !process.env[key] || process.env[key].includes('REPLACE_WITH') || process.env[key].includes('YOUR_')));
  if (missing.length || !hasEncryptionKey()) {
    console.error(`Refusing production startup. Configure: ${[...missing, ...(!hasEncryptionKey() ? ['a valid 32-byte DATA_ENCRYPTION_KEY'] : [])].join(', ')}`);
    process.exit(1);
  }
}

const app = express();
const PORT = Number(process.env.PORT || 8080);
const redisClient = process.env.REDIS_URL ? createClient({ url: process.env.REDIS_URL, socket: { connectTimeout: 5_000, reconnectStrategy: retries => Math.min(250 * 2 ** Math.min(retries, 6), 10_000) } }) : null;
if (redisClient) {
  redisClient.on('error', error => console.error('Shared rate-limit store error:', error.message));
  if (!redisClient.isOpen) await redisClient.connect().catch(error => console.error('Redis connect error:', error.message));
}
const whatsappReady = () => Boolean(process.env.WHATSAPP_GRAPH_VERSION && process.env.WHATSAPP_PHONE_NUMBER_ID && process.env.WHATSAPP_ACCESS_TOKEN && process.env.WHATSAPP_TEMPLATE_NAME && process.env.WHATSAPP_TEMPLATE_LANGUAGE && process.env.WORKER_DATABASE_URL);
const razorpayReady = () => Boolean(process.env.RAZORPAY_KEY_ID && process.env.RAZORPAY_KEY_SECRET && process.env.RAZORPAY_WEBHOOK_SECRET && process.env.WEBHOOK_DATABASE_URL);
const developmentOrigins = process.env.NODE_ENV === 'production' ? [] : ['http://localhost:5173', 'http://127.0.0.1:5173'];
const allowedOrigins = new Set([process.env.APP_ORIGIN, ...developmentOrigins].filter(Boolean));
const sseClients = new Map();

app.disable('x-powered-by');
app.set('trust proxy', process.env.TRUST_PROXY === 'false' ? false : 1);
app.use(helmet({
  crossOriginEmbedderPolicy: false,
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"], scriptSrc: ["'self'"], styleSrc: ["'self'"],
      imgSrc: ["'self'", 'data:'], connectSrc: ["'self'", ...(process.env.SUPABASE_URL ? [process.env.SUPABASE_URL] : [])],
      fontSrc: ["'self'", 'data:'], mediaSrc: ["'self'", 'blob:'], objectSrc: ["'none'"],
      baseUri: ["'self'"], formAction: ["'self'"], frameAncestors: ["'none'"]
    }
  }
}));
app.use(cors({ origin(origin, callback) {
  if (!origin || allowedOrigins.has(origin)) return callback(null, true);
  return callback(new Error('Origin is not allowed by CORS.'));
}, allowedHeaders: ['authorization','content-type','x-shop-id','x-razorpay-signature','x-razorpay-event-id'], methods: ['GET','POST','PATCH','OPTIONS'] }));

const sharedLimitStore = prefix => redisClient ? new RedisStore({ prefix, sendCommand: (...args) => redisClient.sendCommand(args) }) : undefined;
const apiLimiter = rateLimit({ windowMs: 60_000, limit: 120, standardHeaders: 'draft-8', legacyHeaders: false, store: sharedLimitStore('ds:rl:api:'), passOnStoreError: false });
const aiLimiter = rateLimit({ windowMs: 60_000, limit: 20, standardHeaders: 'draft-8', legacyHeaders: false, store: sharedLimitStore('ds:rl:ai:'), passOnStoreError: false });
const transcribeLimiter = rateLimit({ windowMs: 60_000, limit: 5, standardHeaders: 'draft-8', legacyHeaders: false, store: sharedLimitStore('ds:rl:transcribe:'), passOnStoreError: false });
app.use('/api/', apiLimiter);


const webhookRaw = express.raw({ type: 'application/json', limit: '256kb' });
app.post('/api/v1/webhooks/razorpay', webhookRaw, async (req, res, next) => {
  try {
    const secret = process.env.RAZORPAY_WEBHOOK_SECRET;
    const signature = String(req.headers['x-razorpay-signature'] || '');
    if (!secret || !Buffer.isBuffer(req.body) || !/^[a-f0-9]{64}$/i.test(signature)) return res.status(503).json({ error: 'Webhook is not configured or signature is malformed.' });
    const expected = createHmac('sha256', secret).update(req.body).digest('hex');
    const a = Buffer.from(expected, 'hex');
    const b = Buffer.from(signature, 'hex');
    if (a.length !== b.length || !timingSafeEqual(a, b)) return res.status(400).json({ error: 'Invalid webhook signature.' });
    const payload = JSON.parse(req.body.toString('utf8'));
    if (payload.event !== 'payment_link.paid') return res.status(200).json({ received: true, ignored: true });
    const eventId = String(req.headers['x-razorpay-event-id'] || '');
    const link = payload.payload?.payment_link?.entity;
    const payment = payload.payload?.payment?.entity;
    if (!eventId || eventId.length > 200 || !link?.id || !payment?.id ||
        !Number.isSafeInteger(Number(link.amount_paid)) || !Number.isSafeInteger(Number(payment.amount)) ||
        Number(link.amount_paid) <= 0 || Number(payment.amount) !== Number(link.amount_paid)) {
      return res.status(400).json({ error: 'Webhook payment details are incomplete or inconsistent.' });
    }
    if (!razorpayReady()) return res.status(503).json({ error: 'Razorpay webhook processing is not fully configured.' });
    if (link.currency !== 'INR' || payment.currency !== 'INR') return res.status(400).json({ error: 'Only INR payments are supported.' });
    await webhookPool.query('SELECT apply_razorpay_paid_event($1,$2,$3,$4)', [eventId, link.id, payment.id, Number(payment.amount)]);
    return res.status(200).json({ received: true });
  } catch (error) { next(error); }
});

app.use(express.json({ limit: '256kb' }));
app.use(express.urlencoded({ extended: false, limit: '32kb' }));

app.get('/config.js', (_req, res) => {
  res.setHeader('content-type', 'application/javascript; charset=utf-8');
  res.setHeader('cache-control', 'no-store');
  res.send(`window.DS_CONFIG=${JSON.stringify({
    apiBaseUrl: '',
    supabaseUrl: process.env.SUPABASE_URL || '',
    supabaseAnonKey: process.env.SUPABASE_ANON_KEY || '',
    audioMaxSeconds: Math.max(5, Math.min(25, Number(process.env.AUDIO_MAX_SECONDS || 25)))
  }).replace(/</g, '\\u003c')};`);
});

app.get('/healthz', async (_req, res) => {
  try {
    await pool.query('SELECT 1');
    if (redisClient && !redisClient.isReady) throw new Error('Shared rate-limit store unavailable.');
    res.json({ ok: true, database: 'connected', rateLimitStore: redisClient ? 'connected' : 'local-development-only', features: {
      auth: Boolean(process.env.SUPABASE_URL && process.env.SUPABASE_ANON_KEY),
      llm: Boolean(process.env.OPENAI_API_KEY),
      transcription: Boolean(process.env.SARVAM_API_KEY),
      piiEncryption: hasEncryptionKey(),
      payments: razorpayReady(),
      whatsapp: whatsappReady()
    } });
  } catch { res.status(503).json({ ok: false, database: 'unavailable' }); }
});

const uuidSchema = z.string().uuid();
const shopSchema = z.object({ name: z.string().trim().min(2).max(100) });
const moneyNumber = (min = 0, max = MAX_DB_MONEY_MINOR / 100) => z.number().finite().min(min).max(max).refine(value => hasDecimalPlaces(value, 2), 'Money values must use at most two decimal places.');
const positiveMoney = (max = MAX_DB_MONEY_MINOR / 100) => moneyNumber(0, max).refine(value => value > 0, 'Amount must be greater than zero.');
const quantityNumber = (min = 0, max = 1000000) => z.number().finite().min(min).max(max).refine(value => hasDecimalPlaces(value, 3), 'Quantities must use at most three decimal places.');

const transactionSchema = z.object({
  clientId: uuidSchema,
  action: z.enum(['sale','credit','payment']),
  amount: positiveMoney(),
  customerName: z.string().trim().max(100).default(''),
  paymentMethod: z.enum(['Cash','UPI','Card','Bank','Other']).default('Cash'),
  note: z.string().trim().max(240).optional(),
  clientCreatedAt: z.string().datetime().optional()
});
const reversalSchema = z.object({
  clientId: uuidSchema,
  reason: z.string().trim().min(3).max(200)
});
const contactSchema = z.object({ phone: z.string().trim().regex(/^\+[1-9]\d{7,14}$/).optional().or(z.literal('')), whatsappOptIn: z.boolean() });
const reminderSchema = z.object({ scheduledAt: z.string().datetime().optional(), message: z.string().trim().min(1).max(1000).optional() });
const inviteSchema = z.object({ email: z.string().trim().email().max(254), role: z.enum(['manager','staff']) });
const customerCreateSchema = z.object({
  clientId: uuidSchema.optional(),
  name: z.string().trim().min(1).max(100),
  phone: z.string().trim().regex(/^\+[1-9]\d{7,14}$/).optional().or(z.literal('')),
  whatsappOptIn: z.boolean().default(false)
}).refine(body => !body.whatsappOptIn || Boolean(body.phone), 'A phone number is required before WhatsApp opt-in can be recorded.');
const customerRenameSchema = z.object({ name: z.string().trim().min(1).max(100) });
const shopProfileSchema = z.object({
  name: z.string().trim().min(2).max(100), ownerName: z.string().trim().max(80).default(''),
  phone: z.string().trim().max(20).default(''), address: z.string().trim().max(240).default(''),
  gstin: z.string().trim().toUpperCase().max(15).default('')
}).refine(body => !body.gstin || /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(body.gstin), 'Enter a valid GSTIN format or leave it blank.');
const audioUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: Number(process.env.MAX_AUDIO_BYTES || 5 * 1024 * 1024), files: 1 },
  fileFilter(_req, file, callback) {
    const allowed = new Set(['audio/webm','audio/ogg','audio/mp4','audio/mpeg','audio/wav','audio/x-wav','audio/aac','audio/m4a']);
    const type = String(file.mimetype || '').split(';')[0].trim().toLowerCase();
    callback(allowed.has(type) ? null : new Error('Unsupported audio format.'), allowed.has(type));
  }
});

app.get('/api/v1/shops', requireAuth, async (req, res, next) => {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query("SELECT set_config('app.user_id',$1,true), set_config('app.shop_id','',true)", [req.user.id]);
    const result = await client.query(
      `SELECT s.id, s.name, sm.role FROM shops s JOIN shop_members sm ON sm.shop_id=s.id
       WHERE sm.user_id=$1 ORDER BY s.created_at ASC`, [req.user.id]
    );
    await client.query('COMMIT');
    res.json({ shops: result.rows });
  } catch (error) { await client.query('ROLLBACK').catch(()=>{}); next(error); }
  finally { client.release(); }
});

app.post('/api/v1/shops', requireAuth, async (req, res, next) => {
  try {
    const body = shopSchema.parse(req.body);
    const shopId = randomUUID();
    const shop = await withNewShop(req.user.id, shopId, async client => {
      const inserted = await client.query('INSERT INTO shops(id,name,owner_user_id) VALUES ($1,$2,$3) RETURNING id,name', [shopId, body.name, req.user.id]);
      await client.query("INSERT INTO shop_members(shop_id,user_id,role) VALUES ($1,$2,'owner')", [shopId, req.user.id]);
      await appendAudit(client, req.user.id, shopId, 'shop.created', 'shop', shopId, {});
      return { ...inserted.rows[0], role: 'owner' };
    });
    res.status(201).json({ shop });
  } catch (error) { next(error); }
});


app.get('/api/v1/shop-profile', requireAuth, requireShopId, async (req, res, next) => {
  try {
    const profile = await withTenant(req.user.id, req.shopId, async client => {
      const result = await client.query('SELECT id,name,owner_name,business_phone,address,gstin,created_at,updated_at FROM shops WHERE id=$1', [req.shopId]);
      return result.rows[0] || null;
    });
    if (!profile) return res.status(404).json({ error: 'Shop profile not found.' });
    res.json({ profile: { ...profile, ownerName: profile.owner_name, phone: profile.business_phone } });
  } catch (error) { next(error); }
});

app.patch('/api/v1/shop-profile', requireAuth, requireShopId, async (req, res, next) => {
  try {
    const body = shopProfileSchema.parse(req.body);
    const result = await withTenant(req.user.id, req.shopId, async (client, role) => {
      if (role !== 'owner') return { forbidden: true };
      const saved = await client.query(
        `UPDATE shops SET name=$2,owner_name=$3,business_phone=$4,address=$5,gstin=$6,updated_at=now()
         WHERE id=$1 RETURNING id,name,owner_name,business_phone,address,gstin,updated_at`,
        [req.shopId, body.name, body.ownerName, body.phone, body.address, body.gstin]
      );
      await appendAudit(client, req.user.id, req.shopId, 'shop.profile.updated', 'shop', req.shopId, { fields: Object.keys(body) });
      return saved.rows[0];
    });
    if (result.forbidden) return res.status(403).json({ error: 'Only the shop owner can edit the shop profile.' });
    res.json({ profile: { ...result, ownerName: result.owner_name, phone: result.business_phone } });
  } catch (error) { next(error); }
});

app.post('/api/v1/invites', requireAuth, requireShopId, async (req, res, next) => {
  try {
    const body=inviteSchema.parse(req.body);
    const result=await withTenant(req.user.id,req.shopId,async(client,role)=>{
      if(!['owner','manager'].includes(role) || (role==='manager' && body.role!=='staff')) return {forbidden:true};
      const token=randomBytes(32).toString('base64url');
      const tokenHash=createHash('sha256').update(token).digest('hex');
      const saved=await client.query(
        `INSERT INTO shop_invites(shop_id,email,role,token_hash,expires_at,created_by)
         VALUES($1,lower($2),$3,$4,now()+interval '72 hours',$5) RETURNING id,role,expires_at`,
        [req.shopId,body.email,body.role,tokenHash,req.user.id]
      );
      await appendAudit(client,req.user.id,req.shopId,'shop.invite.created','shop_invite',saved.rows[0].id,{role:body.role});
      const base=(process.env.APP_ORIGIN || `${req.protocol}://${req.get('host')}`).replace(/\/$/,'');
      return {invite:{...saved.rows[0],email:body.email,url:`${base}/?invite=${token}`}};
    });
    if(result.forbidden) return res.status(403).json({error:'Your shop role cannot invite this member role.'});
    res.status(201).json(result);
  } catch(error) { next(error); }
});

app.post('/api/v1/invites/accept', requireAuth, async (req,res,next)=>{
  try {
    const token=z.string().min(32).max(128).parse(req.body?.token);
    if(!req.user.email) return res.status(403).json({error:'The signed-in account does not expose a verified email address.'});
    const tokenHash=createHash('sha256').update(token).digest('hex');
    const accepted=await withUser(req.user.id, async client => {
      const result=await client.query('SELECT * FROM accept_shop_invite($1,$2,$3)',[tokenHash,req.user.id,req.user.email]);
      return result.rows[0];
    });
    res.json({accepted:true,shopId:accepted.accepted_shop_id,role:accepted.accepted_role});
  } catch(error) {
    if(!error.status && error.code==='P0001') error.status=400;
    next(error);
  }
});

app.get('/api/v1/ledger', requireAuth, requireShopId, async (req, res, next) => {
  try {
    const ledger = await withTenant(req.user.id, req.shopId, async client => {
      const shop = await client.query('SELECT id,name FROM shops WHERE id=$1', [req.shopId]);
      const customers = await client.query('SELECT id,name,phone_encrypted,whatsapp_opt_in,created_at FROM customers WHERE shop_id=$1 ORDER BY name', [req.shopId]);
      const transactions = await client.query(
        `SELECT t.id,t.entry_type,t.amount,t.payment_method,t.note,t.created_at,t.client_created_at,t.reversed_transaction_id,t.reversal_reason,
                EXISTS (SELECT 1 FROM ledger_transactions r WHERE r.shop_id=t.shop_id AND r.reversed_transaction_id=t.id) AS is_reversed,
                c.name AS customer_name
         FROM ledger_transactions t LEFT JOIN customers c ON c.id=t.customer_id
         WHERE t.shop_id=$1 ORDER BY t.created_at DESC,t.id DESC`, [req.shopId]
      );
      return {
        shopName: shop.rows[0]?.name || 'Shop',
        customers: customers.rows.map(row => ({ id: row.id, name: row.name, phone: row.phone_encrypted ? '••••' : '', whatsappOptIn: row.whatsapp_opt_in, createdAt: row.created_at })),
        transactions: transactions.rows.map(row => ({ id: row.id, type: row.entry_type, amount: Number(row.amount), paymentMethod: row.payment_method, note: row.note, customerName: row.customer_name || '', reversedTransactionId: row.reversed_transaction_id || null, reversalReason: row.reversal_reason || '', isReversed: Boolean(row.is_reversed), date: new Date(row.created_at).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' }), createdAt: row.created_at }))
      };
    });
    res.json({ ledger });
  } catch (error) { next(error); }
});

app.post('/api/v1/intents/parse', requireAuth, requireShopId, aiLimiter, async (req, res, next) => {
  try {
    const transcript = z.string().trim().min(2).max(1000).parse(req.body?.transcript);
    const intent = await parseWithLlm(transcript);
    if (intent.kind === 'query') {
      const result = await withTenant(req.user.id, req.shopId, async client => {
        if (intent.query === 'customer-balance') {
          const nameKey = intent.customerName.toLocaleLowerCase('en-IN');
          const balanceResult = await client.query(
            `SELECT c.name, COALESCE(SUM(CASE WHEN t.entry_type='credit' THEN t.amount WHEN t.entry_type='payment' THEN -t.amount ELSE 0 END),0) AS balance
             FROM customers c LEFT JOIN ledger_transactions t ON t.customer_id=c.id AND t.shop_id=c.shop_id
             WHERE c.shop_id=$1 AND c.name_key=$2 GROUP BY c.id,c.name`, [req.shopId, nameKey]
          );
          if (!balanceResult.rowCount) return { kind: 'invalid', reason: 'I could not find that customer in this shop ledger.', source: transcript };
          const balance = Math.max(0, Number(balanceResult.rows[0].balance));
          return { kind: 'answer', label: `${balanceResult.rows[0].name} · outstanding`, text: `${balanceResult.rows[0].name} ka baki udhaar ₹${balance.toLocaleString('en-IN',{maximumFractionDigits:2})} hai.`, amount: balance };
        }
        if (intent.query === 'today-sales') {
          const row = await client.query("SELECT COALESCE(SUM(amount),0) AS amount FROM ledger_transactions WHERE shop_id=$1 AND entry_type='sale' AND (created_at AT TIME ZONE 'Asia/Kolkata')::date=(now() AT TIME ZONE 'Asia/Kolkata')::date", [req.shopId]);
          const amount = Number(row.rows[0].amount);
          return { kind: 'answer', label: "Today's sales", text: `Aaj ki recorded sales ₹${amount.toLocaleString('en-IN',{maximumFractionDigits:2})} hain.`, amount };
        }
        if (intent.query === 'top-products') {
          const rows=await client.query(`SELECT i.product_name name,SUM(i.quantity) quantity,SUM(i.line_total) revenue FROM sales_order_items i JOIN sales_orders s ON s.id=i.order_id AND s.shop_id=i.shop_id WHERE i.shop_id=$1 AND s.created_at>=now()-interval '30 days' GROUP BY i.product_name ORDER BY quantity DESC LIMIT 5`,[req.shopId]);
          if(!rows.rowCount)return {kind:'answer',label:'Top products',text:'No product-wise POS sales have been recorded yet.'};
          const text=rows.rows.map((r,i)=>`${i+1}. ${r.name}: ${Number(r.quantity)} units · ₹${Number(r.revenue).toLocaleString('en-IN',{maximumFractionDigits:2})}`).join('. ');
          return {kind:'answer',label:'Top products · last 30 days',text};
        }
        if (intent.query === 'low-stock') {
          const rows=await client.query(`SELECT name,stock_qty,reorder_level FROM products WHERE shop_id=$1 AND is_active=TRUE AND stock_qty<=reorder_level ORDER BY stock_qty ASC,name LIMIT 10`,[req.shopId]);
          if(!rows.rowCount)return {kind:'answer',label:'Stock watch',text:'No products are currently at or below their reorder level.'};
          const text=rows.rows.map(r=>`${r.name}: ${Number(r.stock_qty)} left; reorder level ${Number(r.reorder_level)}`).join('. ');
          return {kind:'answer',label:'Low-stock items',text};
        }
        if (intent.query === 'reorder-advice') {
          const rows=await client.query(`WITH velocity AS (
              SELECT i.product_id,SUM(i.quantity)::numeric AS sold_30d
              FROM sales_order_items i JOIN sales_orders s ON s.id=i.order_id AND s.shop_id=i.shop_id
              WHERE i.shop_id=$1 AND s.created_at>=now()-interval '30 days'
              GROUP BY i.product_id
            ), recommendations AS (
              SELECT p.name,p.stock_qty,p.reorder_level,COALESCE(v.sold_30d,0) AS sold_30d,
                GREATEST(p.reorder_level,CEIL(COALESCE(v.sold_30d,0)/30.0*7))::numeric AS target_stock,
                GREATEST(0,CEIL(GREATEST(p.reorder_level,COALESCE(v.sold_30d,0)/30.0*7)-p.stock_qty))::numeric AS suggested_order
              FROM products p LEFT JOIN velocity v ON v.product_id=p.id
              WHERE p.shop_id=$1 AND p.is_active=TRUE
            )
            SELECT name,stock_qty,reorder_level,sold_30d,suggested_order FROM recommendations
            WHERE suggested_order>0 ORDER BY suggested_order DESC,stock_qty ASC,name LIMIT 10`,[req.shopId]);
          if(!rows.rowCount)return {kind:'answer',label:'Reorder advice · 7-day cover',text:'No reorder quantity is indicated by current stock, reorder thresholds and 30-day POS movement.'};
          const text=rows.rows.map(r=>`${r.name}: ${Number(r.stock_qty)} in stock, sold ${Number(r.sold_30d)} in the last 30 days; consider ordering ${Number(r.suggested_order)} to cover 7 days or meet the stock threshold`).join('. ');
          return {kind:'answer',label:'Reorder advice · 7-day cover estimate',text};
        }
        if (intent.query === 'period-sales') {
          const row=await client.query(`SELECT COALESCE((SELECT SUM(total) FROM sales_orders WHERE shop_id=$1 AND created_at>=now()-interval '7 days'),0)+COALESCE((SELECT SUM(amount) FROM ledger_transactions WHERE shop_id=$1 AND entry_type='sale' AND note NOT LIKE 'POS bill %' AND created_at>=now()-interval '7 days'),0) amount`,[req.shopId]);
          const amount=Number(row.rows[0].amount);return {kind:'answer',label:'Sales · last 7 days',text:`Last 7 days ki recorded sales ₹${amount.toLocaleString('en-IN',{maximumFractionDigits:2})} hain.`,amount};
        }
        const row = await client.query("SELECT COALESCE(SUM(CASE WHEN entry_type='credit' THEN amount WHEN entry_type='payment' THEN -amount ELSE 0 END),0) AS amount FROM ledger_transactions WHERE shop_id=$1", [req.shopId]);
        const amount = Math.max(0, Number(row.rows[0].amount));
        return { kind: 'answer', label: 'Total outstanding', text: `Total customer udhaar ₹${amount.toLocaleString('en-IN',{maximumFractionDigits:2})} hai.`, amount };
      });
      return res.json({ intent: result });
    }
    return res.json({ intent });
  } catch (error) { next(error); }
});

app.post('/api/v1/transcribe', requireAuth, requireShopId, transcribeLimiter, audioUpload.single('audio'), async (req, res, next) => {
  try {
    if (!req.file) return res.status(400).json({ error: 'Audio file is required.' });
    const result = await transcribeWithSarvam(req.file, String(req.body?.languageCode || 'unknown'));
    // Audio is held in memory for this request only and is not persisted by this application.
    res.json(result);
  } catch (error) { next(error); }
});

app.post('/api/v1/transactions', requireAuth, requireShopId, async (req, res, next) => {
  try {
    const body = transactionSchema.parse(req.body);
    if (body.action !== 'sale' && !body.customerName) return res.status(422).json({ error: 'A customer name is required for udhaar and collections.' });
    const result = await withTenant(req.user.id, req.shopId, async (client, role) => {
      let customerId = null;
      if (body.customerName) {
        const nameKey = body.customerName.normalize('NFKC').toLocaleLowerCase('en-IN');
        const customer = await client.query(
          `INSERT INTO customers(shop_id,name,name_key) VALUES ($1,$2,$3)
           ON CONFLICT(shop_id,name_key) DO UPDATE SET updated_at=now() RETURNING id,name`,
          [req.shopId, body.customerName, nameKey]
        );
        customerId = customer.rows[0].id;
      }
      const existing = await client.query(
        `SELECT id,entry_type,amount,payment_method,customer_id,note FROM ledger_transactions
         WHERE shop_id=$1 AND idempotency_key=$2`, [req.shopId, body.clientId]
      );
      if (existing.rowCount) {
        const old = existing.rows[0];
        const same = old.entry_type === body.action && Number(old.amount) === body.amount && old.customer_id === customerId && old.payment_method === body.paymentMethod;
        if (!same) {
          const error = new Error('This queued entry conflicts with an earlier write using the same idempotency key. The local copy has been kept for review.');
          error.status = 409;
          throw error;
        }
        return { transaction: { id: old.id, duplicate: true }, duplicate: true };
      }
      const inserted = await client.query(
        `INSERT INTO ledger_transactions(id,shop_id,customer_id,entry_type,amount,payment_method,note,idempotency_key,client_created_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$1,$8)
         RETURNING id,entry_type,amount,payment_method,note,created_at`,
        [body.clientId, req.shopId, customerId, body.action, body.amount, body.paymentMethod,
         body.note || (body.action === 'credit' ? 'Udhaar given' : body.action === 'payment' ? 'Customer payment received' : 'Shop sale'), body.clientCreatedAt || null]
      );
      await appendAudit(client, req.user.id, req.shopId, 'ledger.transaction.created', 'ledger_transaction', body.clientId, { action: body.action, amount: body.amount });
      return { transaction: { id: inserted.rows[0].id, duplicate: false }, duplicate: false };
    });
    res.status(result.duplicate ? 200 : 201).json(result);
  } catch (error) { next(error); }
});

app.post('/api/v1/transactions/:transactionId/reverse', requireAuth, requireShopId, async (req, res, next) => {
  try {
    const transactionId = uuidSchema.parse(req.params.transactionId);
    const body = reversalSchema.parse(req.body);
    const result = await withTenant(req.user.id, req.shopId, async (client, role) => {
      if (!['owner', 'manager'].includes(role)) return { forbidden: true };
      const target = await client.query(
        `SELECT id,customer_id,entry_type,amount,payment_method,reversed_transaction_id
         FROM ledger_transactions WHERE shop_id=$1 AND id=$2 FOR UPDATE`,
        [req.shopId, transactionId]
      );
      if (!target.rowCount) return { notFound: true };
      const original = target.rows[0];
      if (original.reversed_transaction_id) return { invalid: 'A reversal entry cannot be reversed again.' };
      if (!['credit', 'payment'].includes(original.entry_type)) {
        return { invalid: 'Only customer udhaar (credit) and payment entries can be reversed via compensating ledger entries.' };
      }
      const compensatingType = original.entry_type === 'credit' ? 'payment' : 'credit';
      const existingByKey = await client.query(
        `SELECT id,entry_type,amount,customer_id,reversed_transaction_id
         FROM ledger_transactions WHERE shop_id=$1 AND idempotency_key=$2`,
        [req.shopId, body.clientId]
      );
      if (existingByKey.rowCount) {
        const old = existingByKey.rows[0];
        if (old.reversed_transaction_id === original.id && old.entry_type === compensatingType && Number(old.amount) === Number(original.amount)) {
          return { transaction: { id: old.id, duplicate: true }, duplicate: true };
        }
        return { idempotencyConflict: true };
      }
      const alreadyReversed = await client.query(
        'SELECT id FROM ledger_transactions WHERE shop_id=$1 AND reversed_transaction_id=$2',
        [req.shopId, original.id]
      );
      if (alreadyReversed.rowCount) return { alreadyReversed: true };
      const inserted = await client.query(
        `INSERT INTO ledger_transactions(id,shop_id,customer_id,entry_type,amount,payment_method,note,idempotency_key,reversed_transaction_id,reversal_reason)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$1,$8,$9)
         RETURNING id,entry_type,amount,payment_method,note,reversed_transaction_id,reversal_reason,created_at`,
        [body.clientId, req.shopId, original.customer_id, compensatingType, Number(original.amount), original.payment_method,
         `Reversal: ${body.reason}`, original.id, body.reason]
      );
      await appendAudit(client, req.user.id, req.shopId, 'ledger.transaction.reversed', 'ledger_transaction', original.id, {
        reversalId: inserted.rows[0].id,
        originalType: original.entry_type,
        compensatingType,
        amount: Number(original.amount),
        reason: body.reason
      });
      return { transaction: { id: inserted.rows[0].id, reversedTransactionId: original.id, duplicate: false }, duplicate: false };
    });
    if (result.forbidden) return res.status(403).json({ error: 'Only shop owners and managers can reverse ledger transactions.' });
    if (result.notFound) return res.status(404).json({ error: 'Transaction not found.' });
    if (result.invalid) return res.status(400).json({ error: result.invalid });
    if (result.alreadyReversed) return res.status(409).json({ error: 'This transaction has already been reversed.' });
    if (result.idempotencyConflict) return res.status(409).json({ error: 'This idempotency key was already used for a different transaction.' });
    res.status(result.duplicate ? 200 : 201).json(result);
  } catch (error) {
    if (error.code === '23505') error.status = 409;
    next(error);
  }
});

app.get('/api/v1/events', requireAuth, requireShopId, async (req, res, next) => {
  try {
    await withTenant(req.user.id, req.shopId, async () => true);
    res.setHeader('content-type', 'text/event-stream');
    res.setHeader('cache-control', 'no-cache, no-transform');
    res.setHeader('connection', 'keep-alive');
    res.flushHeaders?.();
    if (!sseClients.has(req.shopId)) sseClients.set(req.shopId, new Set());
    sseClients.get(req.shopId).add(res);
    res.write(`event: ready\ndata: ${JSON.stringify({ shopId: req.shopId })}\n\n`);
    const heartbeat = setInterval(() => res.write(': ping\n\n'), 25_000);
    req.on('close', () => {
      clearInterval(heartbeat);
      sseClients.get(req.shopId)?.delete(res);
      if (sseClients.get(req.shopId)?.size === 0) sseClients.delete(req.shopId);
    });
  } catch (error) { next(error); }
});

app.post('/api/v1/customers', requireAuth, requireShopId, async (req, res, next) => {
  try {
    const body = customerCreateSchema.parse(req.body);
    if (body.phone && !hasEncryptionKey()) return res.status(503).json({ error: 'Phone encryption is not configured on the server.' });
    const nameKey = body.name.normalize('NFKC').toLocaleLowerCase('en-IN');
    const result = await withTenant(req.user.id, req.shopId, async (client, role) => {
      const clientId=body.clientId||randomUUID();
      const prior=await client.query('SELECT id,name,whatsapp_opt_in,created_at FROM customers WHERE shop_id=$1 AND client_id=$2',[req.shopId,clientId]);
      if(prior.rowCount)return prior.rows[0];
      const saved = await client.query(
        `INSERT INTO customers(id,shop_id,client_id,name,name_key,phone_encrypted,whatsapp_opt_in)
         VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING id,name,whatsapp_opt_in,created_at`,
        [clientId,req.shopId,clientId,body.name,nameKey,body.phone ? encryptPii(body.phone) : null,body.whatsappOptIn]
      );
      await appendAudit(client, req.user.id, req.shopId, 'customer.created', 'customer', saved.rows[0].id, { whatsappOptIn: body.whatsappOptIn });
      return saved.rows[0];
    });
    res.status(201).json({ customer: result });
  } catch (error) { if (error.code === '23505') error.status = 409; next(error); }
});

app.patch('/api/v1/customers/:customerId', requireAuth, requireShopId, async (req, res, next) => {
  try {
    const body = customerRenameSchema.parse(req.body);
    const nameKey = body.name.normalize('NFKC').toLocaleLowerCase('en-IN');
    const result = await withTenant(req.user.id, req.shopId, async (client, role) => {
      if (role === 'staff') return { forbidden: true };
      const saved = await client.query(
        'UPDATE customers SET name=$3,name_key=$4,updated_at=now() WHERE shop_id=$1 AND id=$2 RETURNING id,name,whatsapp_opt_in,created_at',
        [req.shopId, req.params.customerId, body.name, nameKey]
      );
      if (!saved.rowCount) return null;
      await appendAudit(client, req.user.id, req.shopId, 'customer.renamed', 'customer', req.params.customerId, {});
      return saved.rows[0];
    });
    if (result?.forbidden) return res.status(403).json({ error: 'Only owners and managers can rename customers.' });
    if (!result) return res.status(404).json({ error: 'Customer not found.' });
    res.json({ customer: result });
  } catch (error) { if (error.code === '23505') error.status = 409; next(error); }
});

app.patch('/api/v1/customers/:customerId/contact', requireAuth, requireShopId, async (req, res, next) => {
  try {
    const body = contactSchema.parse(req.body);
    if (body.phone && !hasEncryptionKey()) return res.status(503).json({ error: 'Phone encryption is not configured on the server.' });
    const encrypted = body.phone ? encryptPii(body.phone) : null;
    const result = await withTenant(req.user.id, req.shopId, async (client, role) => {
      if (role === 'staff') return { forbidden: true };
      const current = await client.query(
        'SELECT id,phone_encrypted FROM customers WHERE shop_id=$1 AND id=$2 FOR UPDATE',
        [req.shopId, req.params.customerId]
      );
      if (!current.rowCount) return null;
      if (body.whatsappOptIn && !(encrypted || current.rows[0].phone_encrypted)) return { missingPhone: true };
      const updated = await client.query(
        `UPDATE customers SET phone_encrypted=COALESCE($1::text,phone_encrypted),
          whatsapp_opt_in=$2,updated_at=now()
         WHERE shop_id=$3 AND id=$4 RETURNING id,name,whatsapp_opt_in`,
        [encrypted, body.whatsappOptIn, req.shopId, req.params.customerId]
      );
      await appendAudit(client, req.user.id, req.shopId, 'customer.contact.updated', 'customer', req.params.customerId, { whatsappOptIn: body.whatsappOptIn, phoneChanged: Boolean(encrypted) });
      return { id: updated.rows[0].id, name: updated.rows[0].name, whatsappOptIn: updated.rows[0].whatsapp_opt_in };
    });
    if (result?.forbidden) return res.status(403).json({ error: 'Only shop owners and managers can change customer contact details.' });
    if (result?.missingPhone) return res.status(422).json({ error: 'Add a phone number before recording WhatsApp opt-in.' });
    if (!result) return res.status(404).json({ error: 'Customer not found.' });
    res.json({ customer: result });
  } catch (error) { next(error); }
});

app.post('/api/v1/customers/:customerId/reminders', requireAuth, requireShopId, async (req, res, next) => {
  try {
    const body = reminderSchema.parse(req.body);
    if (!whatsappReady()) return res.status(503).json({ error: 'WhatsApp Cloud API and an approved reminder template are not configured on the server.' });
    const result = await withTenant(req.user.id, req.shopId, async (client, role) => {
      if (!['owner','manager'].includes(role)) return { forbidden: true };
      const customer = await client.query(
        `SELECT c.id,c.name,c.phone_encrypted,c.whatsapp_opt_in,
         GREATEST(0,COALESCE(SUM(CASE WHEN t.entry_type='credit' THEN t.amount WHEN t.entry_type='payment' THEN -t.amount ELSE 0 END),0)) AS balance
         FROM customers c LEFT JOIN ledger_transactions t ON t.customer_id=c.id AND t.shop_id=c.shop_id
         WHERE c.shop_id=$1 AND c.id=$2 GROUP BY c.id`, [req.shopId, req.params.customerId]
      );
      if (!customer.rowCount) return null;
      const c = customer.rows[0];
      if (!c.phone_encrypted || !c.whatsapp_opt_in) return { needsContact: true };
      if (Number(c.balance) <= 0) return { noBalance: true };
      const message = body.message || `Namaste ${c.name}, aapke khate mein ₹${Number(c.balance).toLocaleString('en-IN',{maximumFractionDigits:2})} baki hain. Kripya payment kar dein. Dhanyavaad!`;
      const scheduledAt = body.scheduledAt || new Date().toISOString();
      const inserted = await client.query(
        `INSERT INTO reminders(shop_id,customer_id,message,scheduled_at,created_by)
         VALUES($1,$2,$3,$4,$5) RETURNING id,status,scheduled_at`,
        [req.shopId, c.id, message, scheduledAt, req.user.id]
      );
      await appendAudit(client, req.user.id, req.shopId, 'reminder.created', 'reminder', inserted.rows[0].id, { scheduledAt });
      return { reminder: inserted.rows[0] };
    });
    if (result?.forbidden) return res.status(403).json({ error: 'Only shop owners and managers can send reminders.' });
    if (!result) return res.status(404).json({ error: 'Customer not found.' });
    if (result.needsContact) return res.status(409).json({ error: 'Add a phone number and record WhatsApp opt-in before sending a reminder.' });
    if (result.noBalance) return res.status(409).json({ error: 'This customer has no outstanding balance.' });
    res.status(201).json(result);
  } catch (error) { next(error); }
});

app.get('/api/v1/reminders', requireAuth, requireShopId, async (req, res, next) => {
  try {
    const reminders = await withTenant(req.user.id, req.shopId, async client => {
      const result = await client.query(
        `SELECT r.id,r.message,r.scheduled_at,r.status,r.sent_at,c.name AS customer_name
         FROM reminders r JOIN customers c ON c.id=r.customer_id AND c.shop_id=r.shop_id
         WHERE r.shop_id=$1 ORDER BY r.created_at DESC LIMIT 100`, [req.shopId]
      );
      return result.rows;
    });
    res.json({ reminders });
  } catch (error) { next(error); }
});

app.post('/api/v1/transactions/:transactionId/receipt', requireAuth, requireShopId, async (req, res, next) => {
  try {
    const result = await withTenant(req.user.id, req.shopId, async client => {
      const tx = await client.query(
        `SELECT t.id,t.entry_type,t.amount,t.payment_method,t.note,t.created_at,c.name AS customer_name,s.name AS shop_name
         FROM ledger_transactions t JOIN shops s ON s.id=t.shop_id
         LEFT JOIN customers c ON c.id=t.customer_id
         WHERE t.shop_id=$1 AND t.id=$2`, [req.shopId, req.params.transactionId]
      );
      if (!tx.rowCount) return null;
      const row = tx.rows[0];
      const prior = await client.query('SELECT receipt_no,created_at FROM receipts WHERE shop_id=$1 AND transaction_id=$2', [req.shopId,row.id]);
      if (prior.rowCount) return { ...row, receiptNo: prior.rows[0].receipt_no, receiptCreatedAt: prior.rows[0].created_at };
      const receiptNo = `DS-${new Date().toISOString().slice(0,10).replaceAll('-','')}-${randomUUID().slice(0,8).toUpperCase()}`;
      const saved = await client.query(
        'INSERT INTO receipts(shop_id,transaction_id,receipt_no,created_by) VALUES($1,$2,$3,$4) RETURNING receipt_no,created_at',
        [req.shopId,row.id,receiptNo,req.user.id]
      );
      await appendAudit(client, req.user.id, req.shopId, 'receipt.created', 'receipt', row.id, { receiptNo });
      return { ...row, receiptNo: saved.rows[0].receipt_no, receiptCreatedAt: saved.rows[0].created_at };
    });
    if (!result) return res.status(404).json({ error: 'Ledger transaction not found.' });
    res.json({ receipt: result });
  } catch (error) { next(error); }
});

app.post('/api/v1/payment-links', requireAuth, requireShopId, async (req, res, next) => {
  try {
    if (!razorpayReady()) return res.status(503).json({ error: 'Razorpay test keys, webhook secret, and restricted webhook database role are required.' });
    const customerId = uuidSchema.parse(req.body?.customerId);
    const result = await withTenant(req.user.id, req.shopId, async (client, role) => {
      if (!['owner','manager'].includes(role)) return { forbidden: true };
      const row = await client.query(
        `SELECT id,name,phone_encrypted FROM customers WHERE shop_id=$1 AND id=$2 FOR UPDATE`,
        [req.shopId, customerId]
      );
      if (!row.rowCount) return null;
      const customer = row.rows[0];
      const balanceRow = await client.query(
        `SELECT GREATEST(0,COALESCE(SUM(CASE WHEN entry_type='credit' THEN amount WHEN entry_type='payment' THEN -amount ELSE 0 END),0)) AS balance
         FROM ledger_transactions WHERE shop_id=$1 AND customer_id=$2`, [req.shopId, customerId]
      );
      const reservedRow = await client.query(
        `SELECT COALESCE(SUM(amount),0) AS reserved FROM payment_links
         WHERE shop_id=$1 AND customer_id=$2 AND status='created' AND created_at > now()-interval '7 days'`,
        [req.shopId, customerId]
      );
      const amount = Math.max(0, Math.round((Number(balanceRow.rows[0].balance) - Number(reservedRow.rows[0].reserved)) * 100) / 100);
      if (!amount) return { noBalance: true };
      const requestBody = {
        amount: Math.round(amount * 100), currency: 'INR',
        reference_id: `DS${randomUUID().replaceAll('-','').slice(0,30)}`,
        expire_by: Math.floor(Date.now() / 1000) + 7 * 24 * 60 * 60,
        description: `Udhaar payment for ${customer.name}`,
        customer: { name: customer.name, ...(customer.phone_encrypted ? { contact: decryptPii(customer.phone_encrypted) } : {}) },
        notify: { sms: false, email: false }, reminder_enable: false,
        notes: { shopId: req.shopId, customerId: customer.id }
      };
      const apiResponse = await fetch('https://api.razorpay.com/v1/payment_links', {
        method: 'POST',
        headers: {
          authorization: `Basic ${Buffer.from(`${process.env.RAZORPAY_KEY_ID}:${process.env.RAZORPAY_KEY_SECRET}`).toString('base64')}`,
          'content-type': 'application/json'
        }, body: JSON.stringify(requestBody), signal: AbortSignal.timeout(15_000)
      });
      const payload = await apiResponse.json().catch(()=>({}));
      if (!apiResponse.ok || !payload.id || !payload.short_url) {
        const error = new Error(`Razorpay could not create a payment link (HTTP ${apiResponse.status}).`);
        error.status = 502;
        throw error;
      }
      const saved = await client.query(
        `INSERT INTO payment_links(shop_id,customer_id,amount,provider_link_id,short_url,created_by)
         VALUES($1,$2,$3,$4,$5,$6) RETURNING id,provider_link_id,short_url,amount,status`,
        [req.shopId,customer.id,amount,payload.id,payload.short_url,req.user.id]
      );
      await appendAudit(client, req.user.id, req.shopId, 'payment_link.created', 'payment_link', saved.rows[0].id, { amount, provider: 'razorpay' });
      return { paymentLink: saved.rows[0], customerName: customer.name };
    });
    if (result?.forbidden) return res.status(403).json({ error: 'Only shop owners and managers can create payment links.' });
    if (!result) return res.status(404).json({ error: 'Customer not found.' });
    if (result.noBalance) return res.status(409).json({ error: 'This customer has no outstanding balance.' });
    res.status(201).json(result);
  } catch (error) { next(error); }
});

const productSchema = z.object({
  clientId: uuidSchema.optional(),
  name: z.string().trim().min(1).max(120), sku: z.string().trim().max(60).optional().default(''),
  category: z.string().trim().max(80).optional().default('General'),
  unit: z.enum(['piece','kg','g','litre','ml','pack','box','dozen','metre']).default('piece'),
  costPrice: moneyNumber(),
  sellPrice: moneyNumber(),
  openingStock: quantityNumber(0,100000000).default(0),
  reorderLevel: quantityNumber(0,100000000).default(0)
});
const expenseSchema = z.object({
  clientId: uuidSchema, category: z.string().trim().min(1).max(80), amount: positiveMoney(),
  vendor: z.string().trim().max(120).default(''), note: z.string().trim().max(500).default(''),
  paymentMethod: z.enum(['Cash','UPI','Card','Bank','Other']).default('Cash')
});
const purchaseSchema = z.object({
  clientId: uuidSchema, supplier: z.string().trim().max(120).default(''), note: z.string().trim().max(500).default(''),
  items: z.array(z.object({ productId: uuidSchema, quantity: quantityNumber(0.001,1000000), unitCost: moneyNumber() })).min(1).max(100)
    .superRefine((items,ctx)=>{const seen=new Set();items.forEach((item,index)=>{if(seen.has(item.productId))ctx.addIssue({code:'custom',path:[index,'productId'],message:'A product may appear only once per purchase.'});seen.add(item.productId);});})
});
const posSaleSchema = z.object({
  clientId: uuidSchema, customerName: z.string().trim().max(100).default(''),
  discount: moneyNumber().default(0), amountPaid: moneyNumber(),
  paymentMethod: z.enum(['Cash','UPI','Card','Bank','Other']).default('Cash'),
  items: z.array(z.object({ productId: uuidSchema, quantity: quantityNumber(0.001,1000000) })).min(1).max(100).superRefine((items,ctx)=>{const seen=new Set();items.forEach((item,index)=>{if(seen.has(item.productId))ctx.addIssue({code:'custom',path:[index,'productId'],message:'A product may appear only once per bill.'});seen.add(item.productId);});})
});
const stockAdjustmentSchema = z.object({
  clientId: uuidSchema, productId: uuidSchema.optional(), productName: z.string().trim().min(1).max(100).optional(),
  direction: z.enum(['in','out']), quantity: quantityNumber(0.001,1000000), note: z.string().trim().max(500).default('')
}).refine(body=>Boolean(body.productId||body.productName),'A product ID or exact product name is required.');

app.get('/api/v1/operations', requireAuth, requireShopId, async (req, res, next) => {
  try {
    const result = await withTenant(req.user.id, req.shopId, async client => {
      const [products, expenses, purchases, sales, movements] = await Promise.all([
        client.query(`SELECT id,name,sku,category,unit,cost_price,sell_price,stock_qty,reorder_level,is_active,created_at,updated_at
          FROM products WHERE shop_id=$1 AND is_active=TRUE ORDER BY lower(name)`, [req.shopId]),
        client.query(`SELECT id,category,amount,vendor,note,payment_method,created_at FROM expenses WHERE shop_id=$1 ORDER BY created_at DESC LIMIT 500`, [req.shopId]),
        client.query(`SELECT p.id,p.supplier,p.total_cost,p.note,p.created_at,
            COALESCE(json_agg(json_build_object('productName',pr.name,'quantity',pi.quantity,'unitCost',pi.unit_cost,'lineTotal',pi.line_total)) FILTER (WHERE pi.id IS NOT NULL),'[]'::json) items
          FROM purchases p LEFT JOIN purchase_items pi ON pi.purchase_id=p.id AND pi.shop_id=p.shop_id
          LEFT JOIN products pr ON pr.id=pi.product_id AND pr.shop_id=pi.shop_id
          WHERE p.shop_id=$1 GROUP BY p.id ORDER BY p.created_at DESC LIMIT 300`, [req.shopId]),
        client.query(`SELECT s.id,s.bill_no,s.customer_id,c.name customer_name,s.subtotal,s.discount,s.total,s.amount_paid,s.balance_due,s.payment_method,s.status,s.created_at,
            COALESCE(json_agg(json_build_object('productName',i.product_name,'quantity',i.quantity,'unitPrice',i.unit_price,'unitCost',i.unit_cost,'lineTotal',i.line_total)) FILTER (WHERE i.id IS NOT NULL),'[]'::json) items
          FROM sales_orders s LEFT JOIN customers c ON c.id=s.customer_id AND c.shop_id=s.shop_id
          LEFT JOIN sales_order_items i ON i.order_id=s.id AND i.shop_id=s.shop_id
          WHERE s.shop_id=$1 GROUP BY s.id,c.name ORDER BY s.created_at DESC LIMIT 500`, [req.shopId]),
        client.query(`SELECT m.id,m.movement_type,m.quantity,m.unit_cost,m.note,m.created_at,p.name product_name,p.sku,p.unit
          FROM inventory_movements m JOIN products p ON p.id=m.product_id AND p.shop_id=m.shop_id
          WHERE m.shop_id=$1 ORDER BY m.created_at DESC LIMIT 500`, [req.shopId])
      ]);
      return {
        products: products.rows.map(p=>({...p,costPrice:Number(p.cost_price),sellPrice:Number(p.sell_price),stockQty:Number(p.stock_qty),reorderLevel:Number(p.reorder_level)})),
        expenses: expenses.rows.map(e=>({...e,amount:Number(e.amount),paymentMethod:e.payment_method})),
        purchases: purchases.rows.map(p=>({...p,totalCost:Number(p.total_cost),items:p.items})),
        sales: sales.rows.map(s=>({...s,customerName:s.customer_name||'',subtotal:Number(s.subtotal),discount:Number(s.discount),total:Number(s.total),amountPaid:Number(s.amount_paid),balanceDue:Number(s.balance_due),billNo:s.bill_no,paymentMethod:s.payment_method,items:s.items})),
        movements: movements.rows.map(m=>({...m,productName:m.product_name,unit:m.unit,quantity:Number(m.quantity),unitCost:Number(m.unit_cost)}))
      };
    });
    res.json({ operations: result });
  } catch(error) { next(error); }
});

app.post('/api/v1/products', requireAuth, requireShopId, async (req,res,next)=>{
  try {
    const body=productSchema.parse(req.body);
    const result=await withTenant(req.user.id,req.shopId,async(client,role)=>{
      if(!['owner','manager'].includes(role)) return {forbidden:true};
      const clientId=body.clientId||randomUUID();
      const prior=await client.query(`SELECT id,name,sku,category,unit,cost_price,sell_price,stock_qty,reorder_level,is_active FROM products WHERE shop_id=$1 AND client_id=$2`,[req.shopId,clientId]);
      if(prior.rowCount){const p=prior.rows[0];return {duplicate:true,product:{...p,costPrice:Number(p.cost_price),sellPrice:Number(p.sell_price),stockQty:Number(p.stock_qty),reorderLevel:Number(p.reorder_level)}};}
      const saved=await client.query(`INSERT INTO products(id,shop_id,client_id,name,sku,category,unit,cost_price,sell_price,stock_qty,reorder_level,created_by)
        VALUES($1,$2,$3,$4,NULLIF($5,''),$6,$7,$8,$9,$10,$11,$12)
        RETURNING id,name,sku,category,unit,cost_price,sell_price,stock_qty,reorder_level,is_active`,
        [clientId,req.shopId,clientId,body.name,body.sku,body.category,body.unit,body.costPrice,body.sellPrice,body.openingStock,body.reorderLevel,req.user.id]);
      const p=saved.rows[0];
      if(body.openingStock>0) await client.query(`INSERT INTO inventory_movements(shop_id,product_id,movement_type,quantity,unit_cost,note,idempotency_key,created_by)
        VALUES($1,$2,'opening',$3,$4,'Opening stock',$5,$6)`,[req.shopId,p.id,body.openingStock,body.costPrice,randomUUID(),req.user.id]);
      await appendAudit(client,req.user.id,req.shopId,'product.created','product',p.id,{sku:p.sku,openingStock:body.openingStock});
      return {product:{...p,costPrice:Number(p.cost_price),sellPrice:Number(p.sell_price),stockQty:Number(p.stock_qty),reorderLevel:Number(p.reorder_level)}};
    });
    if(result.forbidden) return res.status(403).json({error:'Only owners and managers can manage the product catalogue.'});
    res.status(201).json(result);
  } catch(error){ if(error.code==='23505') error.status=409; next(error); }
});

app.patch('/api/v1/products/:productId', requireAuth, requireShopId, async (req,res,next)=>{
  try {
    const body=productSchema.omit({openingStock:true}).partial().parse(req.body);
    const result=await withTenant(req.user.id,req.shopId,async(client,role)=>{
      if(!['owner','manager'].includes(role)) return {forbidden:true};
      const fields={name:'name',sku:'sku',category:'category',unit:'unit',costPrice:'cost_price',sellPrice:'sell_price',reorderLevel:'reorder_level'};
      const sets=[]; const vals=[req.shopId,req.params.productId];
      for(const [key,col] of Object.entries(fields)) if(body[key]!==undefined){vals.push(key==='sku'?(body[key]||null):body[key]);sets.push(`${col}=$${vals.length}`);}
      if(!sets.length) return {invalid:true};
      sets.push('updated_at=now()');
      const updated=await client.query(`UPDATE products SET ${sets.join(',')} WHERE shop_id=$1 AND id=$2 AND is_active=TRUE RETURNING id,name,sku,category,unit,cost_price,sell_price,stock_qty,reorder_level,is_active`,vals);
      if(!updated.rowCount)return null;
      await appendAudit(client,req.user.id,req.shopId,'product.updated','product',req.params.productId,Object.keys(body));
      const p=updated.rows[0];return {product:{...p,costPrice:Number(p.cost_price),sellPrice:Number(p.sell_price),stockQty:Number(p.stock_qty),reorderLevel:Number(p.reorder_level)}};
    });
    if(result.forbidden)return res.status(403).json({error:'Only owners and managers can edit products.'});
    if(result.invalid)return res.status(400).json({error:'No product fields were supplied.'});
    if(!result)return res.status(404).json({error:'Product not found.'});
    res.json(result);
  }catch(error){if(error.code==='23505')error.status=409;next(error);}
});

app.post('/api/v1/products/:productId/archive', requireAuth, requireShopId, async (req, res, next) => {
  try {
    const result=await withTenant(req.user.id,req.shopId,async(client,role)=>{
      if(!['owner','manager'].includes(role))return {forbidden:true};
      const archived=await client.query('UPDATE products SET is_active=FALSE,updated_at=now() WHERE shop_id=$1 AND id=$2 AND is_active=TRUE RETURNING id,name',[req.shopId,req.params.productId]);
      if(!archived.rowCount)return null;
      await appendAudit(client,req.user.id,req.shopId,'product.archived','product',req.params.productId,{});return archived.rows[0];
    });
    if(result?.forbidden)return res.status(403).json({error:'Only owners and managers can archive products.'});
    if(!result)return res.status(404).json({error:'Product not found.'});
    res.json({archived:result});
  }catch(error){next(error);}
});

app.post('/api/v1/inventory/adjustments', requireAuth, requireShopId, async(req,res,next)=>{
  try {
    const body=stockAdjustmentSchema.parse(req.body);
    const result=await withTenant(req.user.id,req.shopId,async(client,role)=>{
      if(!['owner','manager'].includes(role))return {forbidden:true};
      const prior=await client.query(`SELECT m.id,m.product_id,m.movement_type,m.quantity,m.note,p.name product_name,p.stock_qty
        FROM inventory_movements m JOIN products p ON p.id=m.product_id AND p.shop_id=m.shop_id
        WHERE m.shop_id=$1 AND m.idempotency_key=$2`,[req.shopId,body.clientId]);
      if(prior.rowCount){
        const old=prior.rows[0];
        const productMatches=body.productId ? old.product_id===body.productId : old.product_name.toLocaleLowerCase('en-IN')===body.productName.toLocaleLowerCase('en-IN');
        const same=productMatches && old.movement_type===(body.direction==='in'?'adjustment-in':'adjustment-out') && Number(old.quantity)===body.quantity && old.note===body.note;
        return same?{duplicate:true,stockQty:Number(old.stock_qty)}:{idempotencyConflict:true};
      }
      const p=body.productId
        ? await client.query('SELECT id,stock_qty,cost_price FROM products WHERE shop_id=$1 AND id=$2 AND is_active=TRUE FOR UPDATE',[req.shopId,body.productId])
        : await client.query('SELECT id,stock_qty,cost_price FROM products WHERE shop_id=$1 AND lower(name)=lower($2) AND is_active=TRUE ORDER BY created_at LIMIT 2 FOR UPDATE',[req.shopId,body.productName]);
      if(!p.rowCount)return null;
      if(p.rowCount>1)return {ambiguous:true};
      const productId=p.rows[0].id;
      const current=Number(p.rows[0].stock_qty); if(body.direction==='out'&&body.quantity>current)return {insufficient:true,stock:current};
      const movementType=body.direction==='in'?'adjustment-in':'adjustment-out';
      const updated=await client.query('UPDATE products SET stock_qty=stock_qty + $1,updated_at=now() WHERE shop_id=$2 AND id=$3 RETURNING stock_qty',[(body.direction==='in'?1:-1)*body.quantity,req.shopId,productId]);
      await client.query(`INSERT INTO inventory_movements(shop_id,product_id,movement_type,quantity,unit_cost,note,idempotency_key,created_by)
       VALUES($1,$2,$3,$4,$5,$6,$7,$8)`,[req.shopId,productId,movementType,body.quantity,p.rows[0].cost_price,body.note,body.clientId,req.user.id]);
      await appendAudit(client,req.user.id,req.shopId,'inventory.adjusted','product',productId,{direction:body.direction,quantity:body.quantity});
      return {stockQty:Number(updated.rows[0].stock_qty)};
    });
    if(result.forbidden)return res.status(403).json({error:'Only owners and managers can adjust stock.'});
    if(result.ambiguous)return res.status(409).json({error:'More than one product has that name. Select the product from Inventory instead.'});
    if(result.insufficient)return res.status(409).json({error:'Not enough stock for this adjustment.',available:result.stock});
    if(result.idempotencyConflict)return res.status(409).json({error:'This offline operation key was already used for a different stock adjustment.'});
    if(!result)return res.status(404).json({error:'Product not found.'});
    res.status(result.duplicate?200:201).json(result);
  }catch(error){next(error);}
});

app.post('/api/v1/expenses', requireAuth, requireShopId, async(req,res,next)=>{
  try {
    const body=expenseSchema.parse(req.body);
    const result=await withTenant(req.user.id,req.shopId,async(client,role)=>{
      if(!['owner','manager'].includes(role))return {forbidden:true};
      const saved=await client.query(`INSERT INTO expenses(shop_id,category,amount,vendor,note,payment_method,idempotency_key,created_by)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT(shop_id,idempotency_key) DO NOTHING RETURNING id,category,amount,vendor,note,payment_method,created_at`,
        [req.shopId,body.category,body.amount,body.vendor,body.note,body.paymentMethod,body.clientId,req.user.id]);
      if(!saved.rowCount){
        const prior=await client.query('SELECT id,category,amount,vendor,note,payment_method FROM expenses WHERE shop_id=$1 AND idempotency_key=$2',[req.shopId,body.clientId]);
        if(!prior.rowCount)return {idempotencyConflict:true};
        const old=prior.rows[0];
        const same=old.category===body.category && Number(old.amount)===body.amount && old.vendor===body.vendor && old.note===body.note && old.payment_method===body.paymentMethod;
        return same?{duplicate:true}:{idempotencyConflict:true};
      }
      await appendAudit(client,req.user.id,req.shopId,'expense.created','expense',saved.rows[0].id,{category:body.category,amount:body.amount});
      return {expense:saved.rows[0]};
    });
    if(result.forbidden)return res.status(403).json({error:'Only owners and managers can record expenses.'});
    if(result.idempotencyConflict)return res.status(409).json({error:'This offline operation key was already used for a different expense.'});
    res.status(result.duplicate?200:201).json(result);
  }catch(error){next(error);}
});

app.post('/api/v1/purchases', requireAuth, requireShopId, async(req,res,next)=>{
  try {
    const body=purchaseSchema.parse(req.body);
    const result=await withTenant(req.user.id,req.shopId,async(client,role)=>{
      if(!['owner','manager'].includes(role))return {forbidden:true};
      const prior=await client.query('SELECT id,supplier,note,total_cost FROM purchases WHERE shop_id=$1 AND idempotency_key=$2',[req.shopId,body.clientId]);
      if(prior.rowCount){
        const oldLines=await client.query('SELECT product_id,quantity,unit_cost FROM purchase_items WHERE shop_id=$1 AND purchase_id=$2',[req.shopId,prior.rows[0].id]);
        const expected=[...body.items].sort((a,b)=>a.productId.localeCompare(b.productId));
        const actual=[...oldLines.rows].sort((a,b)=>a.product_id.localeCompare(b.product_id));
        const same=prior.rows[0].supplier===body.supplier && prior.rows[0].note===body.note && actual.length===expected.length &&
          actual.every((item,index)=>item.product_id===expected[index].productId && Number(item.quantity)===expected[index].quantity && Number(item.unit_cost)===expected[index].unitCost);
        return same?{duplicate:true,purchase:prior.rows[0]}:{idempotencyConflict:true};
      }
      const productIds=[...new Set(body.items.map(i=>i.productId))];
      const products=await client.query('SELECT id,name,cost_price,stock_qty FROM products WHERE shop_id=$1 AND id=ANY($2::uuid[]) AND is_active=TRUE FOR UPDATE',[req.shopId,productIds]);
      if(products.rowCount!==productIds.length)return {missingProduct:true};
      const byId=new Map(products.rows.map(p=>[p.id,p]));
      const lines=body.items.map(i=>{
        const product=byId.get(i.productId);
        return {...i,product,lineTotalMinor:multiplyMoneyQuantityToMinor(i.unitCost,i.quantity),
          weightedCostMinor:weightedAverageCostMinor(Number(product.cost_price),Number(product.stock_qty),i.unitCost,i.quantity)};
      });
      const totalMinor=sumMinorUnits(lines.map(i=>i.lineTotalMinor));
      if(totalMinor===null || totalMinor<=0 || lines.some(i=>i.lineTotalMinor===null || i.weightedCostMinor===null))return {invalid:true};
      const total=fromMinorUnits(totalMinor);
      const purchase=await client.query(`INSERT INTO purchases(shop_id,supplier,total_cost,note,idempotency_key,created_by)
       VALUES($1,$2,$3,$4,$5,$6) RETURNING id,supplier,total_cost,created_at`,[req.shopId,body.supplier,total,body.note,body.clientId,req.user.id]);
      for(const item of lines){
        await client.query('INSERT INTO purchase_items(shop_id,purchase_id,product_id,quantity,unit_cost,line_total) VALUES($1,$2,$3,$4,$5,$6)',[req.shopId,purchase.rows[0].id,item.productId,item.quantity,item.unitCost,fromMinorUnits(item.lineTotalMinor)]);
        await client.query('UPDATE products SET stock_qty=stock_qty+$1,cost_price=$2,updated_at=now() WHERE shop_id=$3 AND id=$4',[item.quantity,fromMinorUnits(item.weightedCostMinor),req.shopId,item.productId]);
        await client.query(`INSERT INTO inventory_movements(shop_id,product_id,movement_type,quantity,unit_cost,note,idempotency_key,created_by)
          VALUES($1,$2,'purchase',$3,$4,$5,$6,$7)`,[req.shopId,item.productId,item.quantity,item.unitCost,`Purchase ${purchase.rows[0].id}`,randomUUID(),req.user.id]);
      }
      await appendAudit(client,req.user.id,req.shopId,'purchase.created','purchase',purchase.rows[0].id,{total,lines:lines.length});
      return {purchase:{...purchase.rows[0],totalCost:Number(purchase.rows[0].total_cost)}};
    });
    if(result.forbidden)return res.status(403).json({error:'Only owners and managers can record purchases.'});
    if(result.missingProduct)return res.status(422).json({error:'One or more products were not found in this shop.'});
    if(result.idempotencyConflict)return res.status(409).json({error:'This offline operation key was already used for a different purchase.'});
    if(result.invalid)return res.status(422).json({error:'Purchase total must be greater than zero or exceeds the supported financial limit.'});
    res.status(result.duplicate?200:201).json(result);
  }catch(error){next(error);}
});

app.post('/api/v1/pos/sales', requireAuth, requireShopId, async(req,res,next)=>{
  try {
    const body=posSaleSchema.parse(req.body);
    const result=await withTenant(req.user.id,req.shopId,async(client)=>{
      const prior=await client.query(`SELECT s.id,s.bill_no,s.total,s.balance_due,s.status,s.discount,s.amount_paid,s.payment_method,c.name customer_name
        FROM sales_orders s LEFT JOIN customers c ON c.id=s.customer_id AND c.shop_id=s.shop_id
        WHERE s.shop_id=$1 AND s.idempotency_key=$2`,[req.shopId,body.clientId]);
      if(prior.rowCount){
        const oldItems=await client.query('SELECT product_id,quantity FROM sales_order_items WHERE shop_id=$1 AND order_id=$2',[req.shopId,prior.rows[0].id]);
        const expected=[...body.items].sort((a,b)=>a.productId.localeCompare(b.productId));
        const actual=[...oldItems.rows].sort((a,b)=>a.product_id.localeCompare(b.product_id));
        const old=prior.rows[0];
        const customerMatches=(old.customer_name||'')===body.customerName;
        const expectedMethod=Number(old.balance_due)===0?body.paymentMethod:Number(old.amount_paid)===0?'Credit':'Mixed';
        const same=customerMatches && Number(old.discount)===body.discount && Number(old.amount_paid)===body.amountPaid && old.payment_method===expectedMethod &&
          actual.length===expected.length && actual.every((item,index)=>item.product_id===expected[index].productId && Number(item.quantity)===expected[index].quantity);
        return same?{duplicate:true,sale:{id:old.id,billNo:old.bill_no,total:Number(old.total),balanceDue:Number(old.balance_due),status:old.status}}:{idempotencyConflict:true};
      }
      const productIds=[...new Set(body.items.map(i=>i.productId))];
      const products=await client.query('SELECT id,name,sku,stock_qty,sell_price,cost_price FROM products WHERE shop_id=$1 AND id=ANY($2::uuid[]) AND is_active=TRUE FOR UPDATE',[req.shopId,productIds]);
      if(products.rowCount!==productIds.length)return {missingProduct:true};
      const map=new Map(products.rows.map(p=>[p.id,p]));
      for(const line of body.items){const p=map.get(line.productId);if(Number(p.stock_qty)<line.quantity)return {insufficient:true,name:p.name,available:Number(p.stock_qty)};}
      const lines=body.items.map(line=>{
        const p=map.get(line.productId);
        const unitPrice=Number(p.sell_price);
        const unitCost=Number(p.cost_price);
        return {...line,product:p,unitPrice,unitCost,lineTotalMinor:multiplyMoneyQuantityToMinor(unitPrice,line.quantity)};
      });
      const subtotalMinor=sumMinorUnits(lines.map(line=>line.lineTotalMinor));
      const discountMinor=toMinorUnits(body.discount);
      const amountPaidMinor=toMinorUnits(body.amountPaid);
      if(subtotalMinor===null || lines.some(line=>line.lineTotalMinor===null) || discountMinor===null || amountPaidMinor===null) return {invalidTotal:true};
      if(discountMinor>subtotalMinor)return {invalidDiscount:true};
      const totalMinor=subtotalMinor-discountMinor;
      if(totalMinor<=0)return {invalidTotal:true};
      if(amountPaidMinor>totalMinor)return {overpaid:true};
      const balanceDueMinor=totalMinor-amountPaidMinor;
      const subtotal=fromMinorUnits(subtotalMinor);
      const total=fromMinorUnits(totalMinor);
      const balanceDue=fromMinorUnits(balanceDueMinor);
      const linesWithTotals=lines.map(line=>({...line,lineTotal:fromMinorUnits(line.lineTotalMinor)}));
      if(balanceDue>0&&!body.customerName)return {customerRequired:true};
      let customerId=null;
      if(body.customerName){const nk=body.customerName.normalize('NFKC').toLocaleLowerCase('en-IN');const c=await client.query(`INSERT INTO customers(shop_id,name,name_key) VALUES($1,$2,$3) ON CONFLICT(shop_id,name_key) DO UPDATE SET updated_at=now() RETURNING id`,[req.shopId,body.customerName,nk]);customerId=c.rows[0].id;}
      const billNo=`DS-${new Date().toISOString().slice(0,10).replaceAll('-','')}-${randomBytes(3).toString('hex').toUpperCase()}`;
      const order=await client.query(`INSERT INTO sales_orders(shop_id,bill_no,customer_id,subtotal,discount,total,amount_paid,balance_due,payment_method,status,idempotency_key,created_by)
       VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING id,bill_no,total,balance_due,status,created_at`,
       [req.shopId,billNo,customerId,subtotal,body.discount,total,body.amountPaid,balanceDue,balanceDue===0?body.paymentMethod:body.amountPaid===0?'Credit':'Mixed',balanceDue===0?'paid':body.amountPaid===0?'credit':'partial',body.clientId,req.user.id]);
      for(const line of linesWithTotals){
        await client.query(`INSERT INTO sales_order_items(shop_id,order_id,product_id,product_name,sku,quantity,unit_price,unit_cost,line_total)
          VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)`,[req.shopId,order.rows[0].id,line.productId,line.product.name,line.product.sku,line.quantity,line.unitPrice,line.unitCost,line.lineTotal]);
        await client.query('UPDATE products SET stock_qty=stock_qty-$1,updated_at=now() WHERE shop_id=$2 AND id=$3',[line.quantity,req.shopId,line.productId]);
        await client.query(`INSERT INTO inventory_movements(shop_id,product_id,movement_type,quantity,unit_cost,note,idempotency_key,created_by)
          VALUES($1,$2,'sale',$3,$4,$5,$6,$7)`,[req.shopId,line.productId,line.quantity,line.unitCost,`POS ${billNo}`,randomUUID(),req.user.id]);
      }
      await client.query(`INSERT INTO ledger_transactions(shop_id,customer_id,entry_type,amount,payment_method,note,idempotency_key)
        VALUES($1,$2,'sale',$3,$4,$5,$6)`,[req.shopId,customerId,total,body.paymentMethod,`POS bill ${billNo}`,body.clientId]);
      if(balanceDue>0){await client.query(`INSERT INTO ledger_transactions(shop_id,customer_id,entry_type,amount,payment_method,note,idempotency_key)
        VALUES($1,$2,'credit',$3,'Other',$4,$5)`,[req.shopId,customerId,balanceDue,`POS balance due ${billNo}`,randomUUID()]);}
      await appendAudit(client,req.user.id,req.shopId,'pos.sale.created','sales_order',order.rows[0].id,{billNo,total,balanceDue,lines:lines.length});
      return {sale:{...order.rows[0],total:Number(order.rows[0].total),balanceDue:Number(order.rows[0].balance_due),items:linesWithTotals.map(l=>({name:l.product.name,quantity:l.quantity,unitPrice:l.unitPrice,lineTotal:l.lineTotal}))}};
    });
    if(result.idempotencyConflict)return res.status(409).json({error:'This offline operation key was already used for a different bill.'});
    if(result.missingProduct)return res.status(422).json({error:'One or more products are unavailable.'});
    if(result.insufficient)return res.status(409).json({error:`Not enough stock for ${result.name}.`,available:result.available});
    if(result.invalidDiscount||result.invalidTotal||result.overpaid)return res.status(422).json({error:'Check bill discount and payment amount.'});
    if(result.customerRequired)return res.status(422).json({error:'Add a customer name when the bill has an unpaid balance.'});
    res.status(result.duplicate?200:201).json(result);
  }catch(error){next(error);}
});

app.post('/api/v1/pos/sales/:saleId/receipt', requireAuth, requireShopId, async (req, res, next) => {
  try {
    const result = await withTenant(req.user.id, req.shopId, async client => {
      const sale = await client.query(`SELECT s.id,s.bill_no,s.subtotal,s.discount,s.total,s.amount_paid,s.balance_due,s.payment_method,s.status,s.created_at,
        c.name customer_name,sh.name shop_name,sh.owner_name,sh.business_phone,sh.address,sh.gstin,
        COALESCE(json_agg(json_build_object('name',i.product_name,'sku',i.sku,'quantity',i.quantity,'unitPrice',i.unit_price,'lineTotal',i.line_total)) FILTER(WHERE i.id IS NOT NULL),'[]'::json) items
        FROM sales_orders s JOIN shops sh ON sh.id=s.shop_id LEFT JOIN customers c ON c.id=s.customer_id AND c.shop_id=s.shop_id
        LEFT JOIN sales_order_items i ON i.order_id=s.id AND i.shop_id=s.shop_id
        WHERE s.shop_id=$1 AND s.id=$2 GROUP BY s.id,c.name,sh.name,sh.owner_name,sh.business_phone,sh.address,sh.gstin`, [req.shopId, req.params.saleId]);
      if (!sale.rowCount) return null;
      const prior = await client.query('SELECT receipt_no,created_at FROM sales_order_receipts WHERE shop_id=$1 AND sales_order_id=$2', [req.shopId, req.params.saleId]);
      if (prior.rowCount) return { ...sale.rows[0], receiptNo: prior.rows[0].receipt_no, receiptCreatedAt: prior.rows[0].created_at };
      const receiptNo = `DS-${new Date().toISOString().slice(0,10).replaceAll('-','')}-${randomUUID().slice(0,8).toUpperCase()}`;
      const saved = await client.query('INSERT INTO sales_order_receipts(shop_id,sales_order_id,receipt_no,created_by) VALUES($1,$2,$3,$4) RETURNING receipt_no,created_at', [req.shopId, req.params.saleId, receiptNo, req.user.id]);
      await appendAudit(client, req.user.id, req.shopId, 'receipt.created', 'sales_order_receipt', req.params.saleId, { receiptNo });
      return { ...sale.rows[0], receiptNo: saved.rows[0].receipt_no, receiptCreatedAt: saved.rows[0].created_at };
    });
    if (!result) return res.status(404).json({ error: 'POS sale not found.' });
    res.json({ receipt: result });
  } catch (error) { next(error); }
});

app.get('/api/v1/reports', requireAuth, requireShopId, async(req,res,next)=>{
  try {
    const period=z.enum(['7d','30d','90d','month']).default('7d').parse(req.query.period || '7d');
    const result=await withTenant(req.user.id,req.shopId,async client=>{
      const [summary,daily,topProducts,lowStock,expenseBreakdown,cogsResult,paymentMix]=await Promise.all([
        client.query(`SELECT
          (COALESCE((SELECT SUM(total) FROM sales_orders WHERE shop_id=$1 AND created_at >= CASE WHEN $2='month' THEN date_trunc('month',now()) WHEN $2='30d' THEN now()-interval '30 days' WHEN $2='90d' THEN now()-interval '90 days' ELSE now()-interval '7 days' END),0)+
           COALESCE((SELECT SUM(amount) FROM ledger_transactions WHERE shop_id=$1 AND entry_type='sale' AND note NOT LIKE 'POS bill %' AND created_at >= CASE WHEN $2='month' THEN date_trunc('month',now()) WHEN $2='30d' THEN now()-interval '30 days' WHEN $2='90d' THEN now()-interval '90 days' ELSE now()-interval '7 days' END),0)) sales,
          COALESCE((SELECT SUM(discount) FROM sales_orders WHERE shop_id=$1 AND created_at >= CASE WHEN $2='month' THEN date_trunc('month',now()) WHEN $2='30d' THEN now()-interval '30 days' WHEN $2='90d' THEN now()-interval '90 days' ELSE now()-interval '7 days' END),0) discounts,
          (COALESCE((SELECT SUM(amount_paid) FROM sales_orders WHERE shop_id=$1 AND created_at >= CASE WHEN $2='month' THEN date_trunc('month',now()) WHEN $2='30d' THEN now()-interval '30 days' WHEN $2='90d' THEN now()-interval '90 days' ELSE now()-interval '7 days' END),0)+
           COALESCE((SELECT SUM(amount) FROM ledger_transactions WHERE shop_id=$1 AND entry_type IN ('sale','payment') AND note NOT LIKE 'POS bill %' AND created_at >= CASE WHEN $2='month' THEN date_trunc('month',now()) WHEN $2='30d' THEN now()-interval '30 days' WHEN $2='90d' THEN now()-interval '90 days' ELSE now()-interval '7 days' END),0)) collected,
          COALESCE((SELECT SUM(balance_due) FROM sales_orders WHERE shop_id=$1 AND created_at >= CASE WHEN $2='month' THEN date_trunc('month',now()) WHEN $2='30d' THEN now()-interval '30 days' WHEN $2='90d' THEN now()-interval '90 days' ELSE now()-interval '7 days' END),0) receivables,
          (SELECT COUNT(*) FROM sales_orders WHERE shop_id=$1 AND created_at >= CASE WHEN $2='month' THEN date_trunc('month',now()) WHEN $2='30d' THEN now()-interval '30 days' WHEN $2='90d' THEN now()-interval '90 days' ELSE now()-interval '7 days' END) bills`,[req.shopId,period]),
        client.query(`SELECT day,SUM(amount) sales,COUNT(*) bills FROM (
          SELECT (created_at AT TIME ZONE 'Asia/Kolkata')::date day,total amount FROM sales_orders WHERE shop_id=$1 AND created_at >= CASE WHEN $2='month' THEN date_trunc('month',now()) WHEN $2='30d' THEN now()-interval '30 days' WHEN $2='90d' THEN now()-interval '90 days' ELSE now()-interval '7 days' END
          UNION ALL SELECT (created_at AT TIME ZONE 'Asia/Kolkata')::date day,amount FROM ledger_transactions WHERE shop_id=$1 AND entry_type='sale' AND note NOT LIKE 'POS bill %' AND created_at >= CASE WHEN $2='month' THEN date_trunc('month',now()) WHEN $2='30d' THEN now()-interval '30 days' WHEN $2='90d' THEN now()-interval '90 days' ELSE now()-interval '7 days' END
          ) daily_sales GROUP BY day ORDER BY day`,[req.shopId,period]),
        client.query(`SELECT i.product_name name,SUM(i.quantity) quantity,SUM(ROUND(CASE WHEN s.subtotal>0 THEN i.line_total*s.total/s.subtotal ELSE 0 END,2)) revenue,SUM(ROUND(i.quantity*i.unit_cost,2)) cost
          FROM sales_order_items i JOIN sales_orders s ON s.id=i.order_id AND s.shop_id=i.shop_id WHERE i.shop_id=$1 AND s.created_at >= CASE WHEN $2='month' THEN date_trunc('month',now()) WHEN $2='30d' THEN now()-interval '30 days' WHEN $2='90d' THEN now()-interval '90 days' ELSE now()-interval '7 days' END
          GROUP BY i.product_name ORDER BY quantity DESC LIMIT 10`,[req.shopId,period]),
        client.query(`SELECT id,name,sku,stock_qty,reorder_level FROM products WHERE shop_id=$1 AND is_active AND stock_qty<=reorder_level ORDER BY stock_qty ASC,name LIMIT 100`,[req.shopId]),
        client.query(`SELECT category,SUM(amount) amount FROM expenses WHERE shop_id=$1 AND created_at >= CASE WHEN $2='month' THEN date_trunc('month',now()) WHEN $2='30d' THEN now()-interval '30 days' WHEN $2='90d' THEN now()-interval '90 days' ELSE now()-interval '7 days' END GROUP BY category ORDER BY amount DESC`,[req.shopId,period]),
        client.query(`SELECT COALESCE(SUM(ROUND(i.quantity*i.unit_cost,2)),0) cost,COALESCE(SUM(s.total),0) revenue FROM sales_order_items i JOIN sales_orders s ON s.id=i.order_id AND s.shop_id=i.shop_id WHERE i.shop_id=$1 AND s.created_at >= CASE WHEN $2='month' THEN date_trunc('month',now()) WHEN $2='30d' THEN now()-interval '30 days' WHEN $2='90d' THEN now()-interval '90 days' ELSE now()-interval '7 days' END`,[req.shopId,period]),
        client.query(`SELECT payment_method,SUM(amount) amount FROM (SELECT payment_method,amount_paid amount FROM sales_orders WHERE shop_id=$1 AND created_at >= CASE WHEN $2='month' THEN date_trunc('month',now()) WHEN $2='30d' THEN now()-interval '30 days' WHEN $2='90d' THEN now()-interval '90 days' ELSE now()-interval '7 days' END UNION ALL SELECT payment_method,amount FROM ledger_transactions WHERE shop_id=$1 AND entry_type IN ('sale','payment') AND note NOT LIKE 'POS bill %' AND created_at >= CASE WHEN $2='month' THEN date_trunc('month',now()) WHEN $2='30d' THEN now()-interval '30 days' WHEN $2='90d' THEN now()-interval '90 days' ELSE now()-interval '7 days' END) payment_totals GROUP BY payment_method ORDER BY amount DESC`,[req.shopId,period])
      ]);
      const expenseTotal=expenseBreakdown.rows.reduce((s,r)=>s+Number(r.amount),0);
      const costTotal=Number(cogsResult.rows[0].cost);
      const posRevenue=Number(cogsResult.rows[0].revenue);
      const sales=Number(summary.rows[0].sales);
      const estimatedGrossProfit=posRevenue-costTotal;
      return {period,summary:{...summary.rows[0],sales,collected:Number(summary.rows[0].collected),receivables:Number(summary.rows[0].receivables),discounts:Number(summary.rows[0].discounts),bills:Number(summary.rows[0].bills),expenses:expenseTotal,costOfGoods:costTotal,itemisedPosRevenue:posRevenue,estimatedGrossProfit,estimatedNetAfterExpenses:estimatedGrossProfit-expenseTotal},daily:daily.rows.map(r=>({...r,sales:Number(r.sales),bills:Number(r.bills)})),topProducts:topProducts.rows.map(r=>({...r,quantity:Number(r.quantity),revenue:Number(r.revenue),cost:Number(r.cost)})),lowStock:lowStock.rows.map(r=>({...r,stockQty:Number(r.stock_qty),reorderLevel:Number(r.reorder_level)})),expenseBreakdown:expenseBreakdown.rows.map(r=>({...r,amount:Number(r.amount)})),paymentMix:paymentMix.rows.map(r=>({...r,amount:Number(r.amount)}))};
    });
    res.json({report:result});
  }catch(error){next(error);}
});


async function dispatchDueReminders() {
  const configured = whatsappReady() && hasEncryptionKey();
  if (!configured) return;
  let due = [];
  try {
    const result = await workerPool.query('SELECT * FROM claim_due_reminders($1)', [20]);
    due = result.rows;
  } catch (error) {
    console.error('Reminder worker could not claim due reminders:', error.message);
    return;
  }
  for (const item of due) {
    if (!configured || !item.phone_encrypted || !item.whatsapp_opt_in) {
      await workerPool.query("SELECT finish_reminder($1,'blocked',$2,NULL)", [item.reminder_id, !configured ? 'WhatsApp provider or encryption is not configured.' : 'No verified WhatsApp opt-in/contact is stored.']);
      continue;
    }
    let phone;
    let customerName;
    let balance;
    try {
      phone = decryptPii(item.phone_encrypted);
      customerName = item.customer_name || 'Customer';
      balance = Number(item.balance || 0).toLocaleString('en-IN',{maximumFractionDigits:2});
    } catch (error) {
      await workerPool.query("SELECT finish_reminder($1,'failed',$2,NULL)", [item.reminder_id, `Local reminder preparation failed: ${error.message}`]);
      continue;
    }
    let response;
    try {
      response = await fetch(`https://graph.facebook.com/${process.env.WHATSAPP_GRAPH_VERSION}/${process.env.WHATSAPP_PHONE_NUMBER_ID}/messages`, {
        method: 'POST',
        headers: { authorization: `Bearer ${process.env.WHATSAPP_ACCESS_TOKEN}`, 'content-type': 'application/json' },
        body: JSON.stringify({ messaging_product: 'whatsapp', to: phone.replace(/^\+/,''), type: 'template', template: { name: process.env.WHATSAPP_TEMPLATE_NAME, language: { code: process.env.WHATSAPP_TEMPLATE_LANGUAGE }, components: [{ type: 'body', parameters: [{ type:'text', text:customerName }, { type:'text', text:balance }] }] } }),
        signal: AbortSignal.timeout(12_000)
      });
    } catch (error) {
      // The provider may have accepted a request before the connection timed out.
      // Do not automatically resend an ambiguous operation; require provider-side review.
      await workerPool.query("SELECT finish_reminder($1,'failed',$2,NULL)", [item.reminder_id, `Delivery outcome unknown after network error: ${error.message}`]);
      continue;
    }
    if (response.status === 429) {
      const fallbackDelay = Math.min(60, 2 ** Math.min(item.attempt_count, 6));
      const retryHeader = Number(response.headers.get('retry-after'));
      const retrySeconds = Number.isFinite(retryHeader) && retryHeader > 0 ? Math.min(3600, retryHeader) : fallbackDelay * 60;
      const retryAt = new Date(Date.now() + retrySeconds * 1000);
      const newStatus = item.attempt_count < 5 ? 'queued' : 'failed';
      await workerPool.query('SELECT finish_reminder($1,$2,$3,$4)', [item.reminder_id,newStatus,'WhatsApp provider explicitly rate-limited the request (HTTP 429).',newStatus === 'queued' ? retryAt : null]);
      continue;
    }
    if (!response.ok) {
      // 4xx is a definite provider rejection; 5xx may be ambiguous, so neither is blindly retried.
      await workerPool.query("SELECT finish_reminder($1,'failed',$2,NULL)", [item.reminder_id, `WhatsApp provider rejected or could not confirm delivery (HTTP ${response.status}); verify before retrying.`]);
      continue;
    }
    // 'sent' means accepted by Meta, not delivered/read by the recipient.
    await workerPool.query("SELECT finish_reminder($1,'sent',NULL,NULL)", [item.reminder_id]);
  }
}

let notificationClient;
let notificationRetryTimer;
let notificationRetryDelay = 1_000;
let shuttingDown = false;

function scheduleNotificationReconnect(reason) {
  if (shuttingDown || notificationRetryTimer) return;
  if (reason) console.error('PostgreSQL notification listener disconnected:', reason.message || reason);
  const delay = notificationRetryDelay;
  notificationRetryDelay = Math.min(notificationRetryDelay * 2, 30_000);
  notificationRetryTimer = setTimeout(async () => {
    notificationRetryTimer = undefined;
    try { await startNotificationListener(); }
    catch (error) { scheduleNotificationReconnect(error); }
  }, delay);
  notificationRetryTimer.unref();
}

async function startNotificationListener() {
  if (shuttingDown || notificationClient) return notificationClient;
  const client = await pool.connect();
  try {
    await client.query('LISTEN dukaan_changes');
  } catch (error) {
    client.release(true);
    throw error;
  }
  notificationClient = client;
  notificationRetryDelay = 1_000;
  let released = false;
  const drop = (error) => {
    if (released) return;
    released = true;
    if (notificationClient === client) notificationClient = undefined;
    try { client.release(true); } catch { /* Pool may already have removed a broken client. */ }
    scheduleNotificationReconnect(error || new Error('Listener connection ended.'));
  };
  client.on('notification', message => {
    try {
      const payload = JSON.parse(message.payload || '{}');
      const clients = sseClients.get(payload.shopId);
      if (!clients) return;
      const frame = `event: ledger\ndata: ${JSON.stringify({ type: payload.type || 'ledger.updated' })}\n\n`;
      for (const response of clients) {
        if (response.destroyed || !response.writable) { clients.delete(response); continue; }
        if (!response.write(frame)) response.once('drain', () => {});
      }
      if (clients.size === 0) sseClients.delete(payload.shopId);
    } catch { /* Ignore malformed notification payloads. */ }
  });
  client.on('error', drop);
  client.on('end', () => drop(new Error('PostgreSQL notification listener ended.')));
  return client;
}

app.use(express.static(DIST, { index: false, maxAge: process.env.NODE_ENV === 'production' ? '1h' : 0, etag: true }));
app.get(/^(?!\/api\/).*/, (req, res, next) => {
  if (req.path === '/config.js' || req.path === '/healthz') return next();
  res.sendFile(path.join(DIST, 'index.html'));
});

app.use((error, _req, res, _next) => {
  if (error instanceof z.ZodError) return res.status(400).json({ error: 'Request validation failed.', issues: error.issues.map(issue => ({ path: issue.path.join('.'), message: issue.message })) });
  if (error instanceof multer.MulterError) return res.status(413).json({ error: 'Audio upload exceeds the configured limit.' });
  if (error.message === 'Unsupported audio format.') return res.status(415).json({ error: error.message });
  const status = Number(error.status || 500);
  if (status >= 500) console.error('Request failed:', error.message);
  res.status(status).json({ error: status >= 500 ? 'The request could not be completed. Check server configuration and logs.' : error.message });
});

let server;
async function startServer() {
  if (redisClient && !redisClient.isOpen) await redisClient.connect();
  if (shuttingDown) return;
  if (process.env.NODE_ENV === 'production' && (!redisClient || !redisClient.isReady)) {
    throw new Error('Production requires a connected shared rate-limit store (REDIS_URL).');
  }
  server = app.listen(PORT, () => console.log(`DukaanSaathi API listening on ${PORT}`));
  server.on('error', error => { console.error('HTTP server failed:', error.message); process.exit(1); });
  try { await startNotificationListener(); }
  catch (error) { console.error('Realtime listener unavailable; it will retry automatically:', error.message); scheduleNotificationReconnect(error); }
}
startServer().catch(error => { console.error('DukaanSaathi startup failed:', error.message); process.exit(1); });
const reminderTimer = setInterval(() => dispatchDueReminders().catch(error => console.error('Reminder worker error:', error.message)), 30_000);
reminderTimer.unref();

async function shutdown() {
  if (shuttingDown) return;
  shuttingDown = true;
  clearInterval(reminderTimer);
  if (notificationRetryTimer) clearTimeout(notificationRetryTimer);
  for (const clients of sseClients.values()) for (const response of clients) response.end();
  sseClients.clear();
  if (notificationClient) {
    const client = notificationClient;
    notificationClient = undefined;
    try { client.release(); } catch { /* Ignore a client already removed by pg-pool. */ }
  }
  const forceExit = setTimeout(() => process.exit(1), 10_000);
  forceExit.unref();
  const finish = async () => {
    clearTimeout(forceExit);
    try { await closePool(); if (redisClient?.isOpen) await redisClient.quit(); process.exit(0); }
    catch (error) { console.error('Dependency shutdown failed:', error.message); process.exit(1); }
  };
  if (server?.listening) server.close(finish);
  else await finish();
}
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);

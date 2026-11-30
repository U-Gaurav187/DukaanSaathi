import { createClient } from '@supabase/supabase-js';

const runtimeConfig = window.DS_CONFIG || {};
const authConfigured = Boolean(runtimeConfig.supabaseUrl && runtimeConfig.supabaseAnonKey);
const supabase = authConfigured ? createClient(runtimeConfig.supabaseUrl, runtimeConfig.supabaseAnonKey, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true } }) : null;
const Core = window.DukaanVoiceCore;
const STORAGE_KEY = 'dukaansaathi.voice-ledger.demo.v2';
const LEGACY_STORAGE_KEY = 'dukaansaathi.voice-ledger.demo.v1';
const DEMO_OPS_KEY = 'dukaansaathi.business-ops.demo.v1';
const DB_NAME = 'dukaansaathi-vault';
const DB_STORE = 'workspace';
const DB_RECORD = 'primary';
const $ = id => document.getElementById(id);
let pendingIntent = null;
let selectedCustomer = '';
let recognition = null;
let currentAnswer = '';
let memoryOnly = false;
let session = null;
let shops = [];
let activeShopId = '';
let syncBusy = false;
let realtimeAbort = null;
let realtimeReader = null;
let mediaRecorder = null;
let mediaStream = null;
let audioChunks = [];
let fallbackStarted = false;
let activeSpeechLanguage = 'en-IN';
let opsData = { products: [], expenses: [], purchases: [], sales: [], movements: [] };
let reportData = null;
let posCart = [];
let shopProfile = null;
let posPaidManuallyEdited = false;
const SUPPORTED_SPEECH_LANGUAGES = ['hi-IN','en-IN','mr-IN','bn-IN','ta-IN','gu-IN'];
function browserSpeechLanguage() {
  const selected = $('voiceLanguage')?.value || 'unknown';
  if (SUPPORTED_SPEECH_LANGUAGES.includes(selected)) { activeSpeechLanguage = selected; return selected; }
  const locale = String(navigator.language || '').toLowerCase();
  const base = locale.split('-')[0];
  const mapped = ({ hi:'hi-IN', en:'en-IN', mr:'mr-IN', bn:'bn-IN', ta:'ta-IN', gu:'gu-IN' })[base];
  activeSpeechLanguage = mapped || 'en-IN';
  return activeSpeechLanguage;
}
const makeId = () => (globalThis.crypto?.randomUUID ? globalThis.crypto.randomUUID() : `demo-${Date.now().toString(36)}-${Math.random().toString(36).slice(2,9)}`);

function localDate(daysBack = 0) {
  const d = new Date();
  d.setDate(d.getDate() - daysBack);
  return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
}
function seedState() {
  const d = new Date();
  const at = (offset, hour, minute) => {
    const stamp = new Date(d); stamp.setDate(stamp.getDate()-offset); stamp.setHours(hour,minute,0,0); return stamp;
  };
  const tx = (type, amount, customerName, note, date, createdAt) => ({ id: makeId(), type, amount, customerName, note, paymentMethod: 'Cash', sourceText: 'Sample demo entry', date, createdAt: createdAt.toISOString() });
  return {
    version: 1,
    shopName: 'Kirana Demo Store',
    customers: [
      { id: makeId(), name: 'Ramesh', phone: '', createdAt: at(12,9,0).toISOString() },
      { id: makeId(), name: 'Asha', phone: '', createdAt: at(8,10,0).toISOString() },
      { id: makeId(), name: 'Imran', phone: '', createdAt: at(5,11,0).toISOString() }
    ],
    transactions: [
      tx('sale', 3200, '', 'Cash sale', localDate(0), at(0,9,30)),
      tx('credit', 900, 'Ramesh', 'Udhaar given', localDate(0), at(0,10,15)),
      tx('payment', 400, 'Ramesh', 'Payment received', localDate(0), at(0,11,10)),
      tx('sale', 1850, '', 'Cash sale', localDate(0), at(0,12,5)),
      tx('credit', 650, 'Asha', 'Udhaar given', localDate(1), at(1,16,20)),
      tx('payment', 250, 'Asha', 'Payment received', localDate(1), at(1,17,5)),
      tx('credit', 1200, 'Imran', 'Udhaar given', localDate(3), at(3,13,35)),
      tx('payment', 300, 'Imran', 'Payment received', localDate(2), at(2,10,45)),
      tx('sale', 2700, '', 'Cash sale', localDate(1), at(1,14,15))
    ]
  };
}

function validState(value) {
  return Boolean(value && Array.isArray(value.transactions) && Array.isArray(value.customers));
}
function loadState() {
  try {
    const raw = localStorage.getItem(`${STORAGE_KEY}.${DB_RECORD}`) || localStorage.getItem(STORAGE_KEY) || localStorage.getItem(LEGACY_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (validState(parsed)) return parsed;
    }
  } catch (error) { console.warn('Local demo data could not be read; loading a fresh sample.', error); }
  return seedState();
}
let state = loadState();
function seedOperationsData() {
  const ids={rice:makeId(),oil:makeId(),maggi:makeId(),soap:makeId()};
  const now=new Date().toISOString();
  return {
    products:[
      {id:ids.rice,name:'Basmati Rice',sku:'8901001000011',category:'Grains',unit:'kg',costPrice:72,sellPrice:95,stockQty:28,reorderLevel:10,is_active:true,created_at:now},
      {id:ids.oil,name:'Sunflower Oil',sku:'8901001000028',category:'Oil',unit:'litre',costPrice:112,sellPrice:145,stockQty:8,reorderLevel:10,is_active:true,created_at:now},
      {id:ids.maggi,name:'Instant Noodles',sku:'8901001000035',category:'Snacks',unit:'pack',costPrice:11,sellPrice:15,stockQty:64,reorderLevel:18,is_active:true,created_at:now},
      {id:ids.soap,name:'Bath Soap',sku:'8901001000042',category:'Personal care',unit:'piece',costPrice:27,sellPrice:38,stockQty:22,reorderLevel:8,is_active:true,created_at:now}
    ],expenses:[{id:makeId(),category:'Utilities',amount:450,vendor:'Electricity board',note:'Demo bill',paymentMethod:'UPI',created_at:now}],
    purchases:[{id:makeId(),supplier:'City Wholesale',totalCost:1440,note:'Demo opening purchase',created_at:now,items:[{productName:'Basmati Rice',quantity:20,unitCost:72,lineTotal:1440}]}],
    sales:[{id:makeId(),billNo:'DS-DEMO-0001',customerName:'Walk-in',subtotal:775,discount:0,total:775,amountPaid:775,balanceDue:0,paymentMethod:'Cash',status:'paid',created_at:now,items:[{name:'Basmati Rice',productName:'Basmati Rice',quantity:8,unitPrice:95,unitCost:72,lineTotal:760},{name:'Instant Noodles',productName:'Instant Noodles',quantity:1,unitPrice:15,unitCost:11,lineTotal:15}]}],
    movements:[{id:makeId(),movement_type:'purchase',quantity:20,unitCost:72,productName:'Basmati Rice',note:'Demo opening purchase',created_at:now}]
  };
}
function loadDemoOperations(){try{const raw=localStorage.getItem(DEMO_OPS_KEY);const parsed=raw?JSON.parse(raw):null;if(parsed&&Array.isArray(parsed.products)&&Array.isArray(parsed.expenses))return {...seedOperationsData(),...parsed};}catch(error){console.warn('Local business data could not be read; loading demo sample.',error);}const seeded=seedOperationsData();try{localStorage.setItem(DEMO_OPS_KEY,JSON.stringify(seeded));}catch{}return seeded;}
function persistDemoOperations(){if(isCloudReady())return;try{localStorage.setItem(DEMO_OPS_KEY,JSON.stringify(opsData));}catch(error){console.warn('Local business data could not be saved.',error);toast('Browser storage is full. Export a backup now.',true);}}
function computeLocalReport(){
  const period=$('reportPeriod')?.value||'7d',days=period==='month'?31:period==='90d'?90:period==='30d'?30:7,cutoff=Date.now()-days*86400000;
  const inRange=date=>new Date(date).getTime()>=cutoff;
  const pos=(opsData.sales||[]).filter(x=>inRange(x.created_at)),voice=(state.transactions||[]).filter(x=>x.type==='sale'&&!String(x.note||'').startsWith('POS bill ')&&inRange(x.createdAt||x.date));
  const sales=pos.reduce((n,x)=>n+Number(x.total||0),0)+voice.reduce((n,x)=>n+Number(x.amount||0),0);
  const expenses=(opsData.expenses||[]).filter(x=>inRange(x.created_at));const expenseTotal=expenses.reduce((n,x)=>n+Number(x.amount||0),0);
  const cogs=pos.reduce((n,x)=>n+(x.items||[]).reduce((v,i)=>v+Math.round(Number(i.quantity||0)*Number(i.unitCost??i.costPrice??0)*100)/100,0),0);
  const paymentMap=new Map();for(const sale of pos)paymentMap.set(sale.paymentMethod||'Cash',(paymentMap.get(sale.paymentMethod||'Cash')||0)+Number(sale.amountPaid||0));
  for(const tx of state.transactions||[])if(inRange(tx.createdAt||tx.date)&&['sale','payment'].includes(tx.type)&&!String(tx.note||'').startsWith('POS bill ')){const method=tx.paymentMethod||'Cash';paymentMap.set(method,(paymentMap.get(method)||0)+Number(tx.amount||0));}
  const daysMap=new Map();for(const item of [...pos.map(x=>({day:String(x.created_at).slice(0,10),amount:Number(x.total||0)})),...voice.map(x=>({day:x.date,amount:Number(x.amount||0)}))])daysMap.set(item.day,(daysMap.get(item.day)||0)+item.amount);
  const topMap=new Map();for(const sale of pos)for(const item of sale.items||[]){const name=item.productName||item.name||'Item';const prior=topMap.get(name)||{name,quantity:0,revenue:0,cost:0};const subtotal=Number(sale.subtotal||0);const netFactor=subtotal>0?Number(sale.total||0)/subtotal:0;prior.quantity+=Number(item.quantity||0);prior.revenue+=Math.round(Number(item.lineTotal||0)*netFactor*100)/100;prior.cost+=Math.round(Number(item.quantity||0)*Number(item.unitCost??item.costPrice??0)*100)/100;topMap.set(name,prior);}
  const expenseMap=new Map();for(const e of expenses)expenseMap.set(e.category,(expenseMap.get(e.category)||0)+Number(e.amount||0));
  const collected=pos.reduce((n,x)=>n+Number(x.amountPaid||0),0)+voice.reduce((n,x)=>n+Number(x.amount||0),0)+(state.transactions||[]).filter(x=>x.type==='payment'&&inRange(x.createdAt||x.date)).reduce((n,x)=>n+Number(x.amount||0),0);
  const receivables=customersWithBalance().reduce((n,x)=>n+x.balance,0);
  const posRevenue=pos.reduce((n,x)=>n+Number(x.total||0),0);
  const estimatedGrossProfit=posRevenue-cogs;
  return {period,summary:{sales,collected,receivables,discounts:pos.reduce((n,x)=>n+Number(x.discount||0),0),bills:pos.length,expenses:expenseTotal,costOfGoods:cogs,estimatedGrossProfit,estimatedNetAfterExpenses:estimatedGrossProfit-expenseTotal},daily:[...daysMap].sort(([a],[b])=>a.localeCompare(b)).map(([day,amount])=>({day,sales:amount,bills:0})),topProducts:[...topMap.values()].sort((a,b)=>b.quantity-a.quantity).slice(0,10),lowStock:(opsData.products||[]).filter(p=>p.is_active!==false&&p.stockQty<=p.reorderLevel).map(p=>({id:p.id,name:p.name,stockQty:p.stockQty,reorderLevel:p.reorderLevel})),expenseBreakdown:[...expenseMap].map(([category,amount])=>({category,amount})).sort((a,b)=>b.amount-a.amount),paymentMix:[...paymentMap].map(([payment_method,amount])=>({payment_method,amount})).sort((a,b)=>b.amount-a.amount)};
}
opsData=loadDemoOperations();
reportData=computeLocalReport();
let dbPromise = null;
function openLocalDB() {
  if (!('indexedDB' in window)) return Promise.reject(new Error('IndexedDB unavailable'));
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 2);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(DB_STORE)) db.createObjectStore(DB_STORE);
      if (!db.objectStoreNames.contains('outbox')) db.createObjectStore('outbox');
      if (!db.objectStoreNames.contains('meta')) db.createObjectStore('meta');
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error('Could not open local database'));
  });
  return dbPromise;
}
async function readLocalDB(key = DB_RECORD) {
  const db = await openLocalDB();
  return new Promise((resolve, reject) => {
    const request = db.transaction(DB_STORE, 'readonly').objectStore(DB_STORE).get(key);
    request.onsuccess = () => resolve(request.result || null);
    request.onerror = () => reject(request.error || new Error('Could not read local database'));
  });
}
async function writeLocalDB(value, key = DB_RECORD) {
  const db = await openLocalDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(DB_STORE, 'readwrite');
    tx.objectStore(DB_STORE).put(value, key);
    tx.oncomplete = () => resolve(true);
    tx.onerror = () => reject(tx.error || new Error('Could not save local database'));
    tx.onabort = () => reject(tx.error || new Error('Local database write aborted'));
  });
}
async function hydrateFromIndexedDB(key = activeShopId || DB_RECORD) {
  try {
    const saved = await readLocalDB(key);
    if (validState(saved) && Number(saved.updatedAt || 0) > Number(state.updatedAt || 0)) {
      state = saved;
      try { localStorage.setItem(STORAGE_KEY, JSON.stringify(state)); } catch {}
      renderAll();
      toast('Restored your latest local ledger.');
    } else if (!saved || Number(state.updatedAt || 0) > Number(saved.updatedAt || 0)) {
      await writeLocalDB(state, key);
    }
  } catch (error) {
    console.warn('IndexedDB is unavailable; localStorage fallback remains active.', error);
  }
}
function persist() {
  state.updatedAt = Date.now();
  let stored = false;
  const key = activeShopId || DB_RECORD;
  try { localStorage.setItem(`${STORAGE_KEY}.${key}`, JSON.stringify(state)); stored = true; } catch (error) {
    if (!memoryOnly) toast('Browser storage is unavailable. Changes may last only for this tab.', true);
    memoryOnly = true;
  }
  writeLocalDB(state, key).then(() => { memoryOnly = false; }).catch(error => {
    console.warn('IndexedDB persistence failed; localStorage fallback is active.', error);
    if (!stored && !memoryOnly) toast('Persistent storage is unavailable. Export a backup.', true);
    memoryOnly = !stored;
  });
  return stored;
}
function idbRequest(storeName, mode, operation) {
  return openLocalDB().then(db => new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, mode);
    let request;
    try { request = operation(tx.objectStore(storeName)); } catch (error) { reject(error); return; }
    tx.oncomplete = () => resolve(request?.result);
    tx.onerror = () => reject(tx.error || request?.error || new Error('Local data operation failed.'));
    tx.onabort = () => reject(tx.error || new Error('Local data operation was aborted.'));
  }));
}
async function putOutbox(item) { return idbRequest('outbox','readwrite',store=>store.put(item, `${item.shopId}:${item.clientId}`)); }
async function getOutbox() { return idbRequest('outbox','readonly',store=>store.getAll()); }
async function deleteOutbox(key) { return idbRequest('outbox','readwrite',store=>store.delete(key)); }
async function nextOutboxSequence() {
  const db=await openLocalDB();
  return new Promise((resolve,reject)=>{
    const tx=db.transaction(['meta','outbox'],'readwrite');
    const meta=tx.objectStore('meta');
    const sequenceRequest=meta.get('outboxSequence');
    const itemsRequest=tx.objectStore('outbox').getAll();
    let previous=0,items=[],sequence=0,sequenceReady=false,itemsReady=false,reserved=false;
    const reserve=()=>{
      if(!sequenceReady||!itemsReady||reserved)return;
      reserved=true;
      const latestQueued=items.reduce((max,item)=>Math.max(max,Number(item.queuedAt)||0),0);
      sequence=Math.max(Date.now(),Number(previous)||0,latestQueued)+1;
      meta.put(sequence,'outboxSequence');
    };
    sequenceRequest.onsuccess=()=>{previous=sequenceRequest.result;sequenceReady=true;reserve();};
    itemsRequest.onsuccess=()=>{items=itemsRequest.result||[];itemsReady=true;reserve();};
    tx.oncomplete=()=>resolve(sequence);
    tx.onerror=()=>reject(tx.error||new Error('Could not reserve an offline sync sequence.'));
    tx.onabort=()=>reject(tx.error||new Error('Offline sync sequence reservation was aborted.'));
  });
}
async function putMeta(key, value) { return idbRequest('meta','readwrite',store=>store.put(value,key)); }
async function getMeta(key) { return idbRequest('meta','readonly',store=>store.get(key)); }
async function deleteMeta(key) { return idbRequest('meta','readwrite',store=>store.delete(key)); }
function isCloudReady() { return Boolean(authConfigured && session?.access_token && activeShopId); }
async function apiRequest(path, options = {}) {
  if (!session?.access_token) throw new Error('Sign in to access your shop workspace.');
  const headers = new Headers(options.headers || {});
  headers.set('authorization', `Bearer ${session.access_token}`);
  if (activeShopId) headers.set('x-shop-id', activeShopId);
  if (options.body && !(options.body instanceof FormData)) headers.set('content-type','application/json');
  let response = await fetch(`${runtimeConfig.apiBaseUrl || ''}${path}`, { ...options, headers });
  if (response.status === 401 && supabase) {
    const refreshed = await supabase.auth.getSession();
    if (refreshed.data.session?.access_token) {
      session = refreshed.data.session;
      headers.set('authorization', `Bearer ${session.access_token}`);
      await putMeta('session',{ accessToken:session.access_token, expiresAt:(session.expires_at || 0)*1000, shopId:activeShopId }).catch(()=>{});
      response = await fetch(`${runtimeConfig.apiBaseUrl || ''}${path}`, { ...options, headers });
    }
  }
  const payload = await response.json().catch(()=>({}));
  if (!response.ok) {
    const error = new Error(payload.error || `Request failed (${response.status}).`);
    error.status = response.status;
    throw error;
  }
  return payload;
}
function updateSyncStatus(message, error = false) {
  const node = $('syncStatus');
  if (node) { setText(node,message); node.classList.toggle('sync-error',error); }
}

function setText(nodeOrId, value) {
  const node = typeof nodeOrId === 'string' ? $(nodeOrId) : nodeOrId;
  if (node) node.textContent = String(value ?? '');
}
function addTextElement(parent, tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  node.textContent = String(text ?? '');
  parent.appendChild(node);
  return node;
}
function toast(message, isError = false) {
  const node = document.createElement('div');
  node.className = `toast${isError ? ' error' : ''}`;
  node.textContent = String(message);
  $('toastRegion').appendChild(node);
  window.setTimeout(() => node.remove(), 3500);
}
function sortedTransactions() { return [...state.transactions].sort((a,b) => String(b.createdAt).localeCompare(String(a.createdAt))); }
function customersWithBalance() {
  return state.customers.map(customer => ({ ...customer, balance: Core.customerBalance(state.transactions, customer.name) })).sort((a,b) => b.balance-a.balance || a.name.localeCompare(b.name));
}
function transactionLabel(tx) { return ({credit:'Udhaar given',payment:'Payment received',expense:'Business expense',purchase:'Stock purchase','stock-in':'Stock added','stock-out':'Stock removed'})[tx.type] || 'Sale recorded'; }
function transactionSymbol(tx) { return tx.type === 'credit' ? '+' : tx.type === 'payment' ? '↓' : tx.type==='expense'||tx.type==='purchase'||tx.type==='stock-out' ? '↘' : '↗'; }
function entryRow(tx) {
  const row = document.createElement('div'); row.className = 'entry-row';
  const sym = addTextElement(row, 'span', `entry-symbol ${tx.type}`, transactionSymbol(tx));
  const main = document.createElement('div'); main.className = 'entry-main'; row.appendChild(main);
  addTextElement(main, 'strong', '', tx.customerName ? `${transactionLabel(tx)} · ${tx.customerName}` : transactionLabel(tx));
  addTextElement(main, 'small', '', `${tx.date} · ${tx.note || 'Ledger update'}`);
  const displayAmount = ['stock-in','stock-out'].includes(tx.type) ? `${Number(tx.amount||0)} units` : Core.money(tx.amount);
  addTextElement(row, 'strong', `entry-amount ${tx.type}`, `${tx.type === 'credit' ? '+' : tx.type === 'payment' ? '−' : ''}${displayAmount}`);
  if (tx.id && ['sale','credit','payment'].includes(tx.type)) {
    const receiptButton = addTextElement(row, 'button', 'receipt-mini', 'Receipt');
    receiptButton.type = 'button';
    receiptButton.addEventListener('click', () => isCloudReady() ? createReceipt(tx) : printLocalLedgerReceipt(tx));
  }
  const canReverse = tx.id && ['credit','payment'].includes(tx.type) && !tx.reversedTransactionId && !tx.isReversed && !state.transactions.some(item => item.reversedTransactionId === tx.id);
  if (canReverse) {
    const reverseButton = addTextElement(row, 'button', 'receipt-mini', 'Reverse');
    reverseButton.type = 'button';
    reverseButton.title = 'Record a compensating reversal entry without deleting history';
    reverseButton.addEventListener('click', () => reverseTransaction(tx));
  } else if (tx.isReversed || state.transactions.some(item => item.reversedTransactionId === tx.id)) {
    addTextElement(row, 'span', 'soft-count', 'Reversed');
  }
  return row;
}
async function reverseTransaction(tx) {
  const reason = window.prompt(`Enter reason to reverse ${transactionLabel(tx)} (${Core.money(tx.amount)}):`, 'Entered by mistake');
  if (reason === null) return;
  const trimmed = reason.trim();
  if (trimmed.length < 3) { toast('Please provide at least 3 characters for the reversal reason.'); return; }
  const clientId = makeId();
  if (isCloudReady()) {
    try {
      await apiRequest(`/api/v1/transactions/${encodeURIComponent(tx.id)}/reverse`, {
        method: 'POST',
        body: JSON.stringify({ clientId, reason: trimmed })
      });
      await refreshCloudLedger(false);
      toast('Compensating reversal recorded. Original entry preserved.');
    } catch (error) {
      toast(error.message || 'Could not reverse transaction.');
    }
    return;
  }
  if (state.transactions.some(item => item.reversedTransactionId === tx.id)) {
    toast('This entry has already been reversed.');
    return;
  }
  const compensatingType = tx.type === 'credit' ? 'payment' : 'credit';
  state.transactions.unshift({
    id: clientId,
    type: compensatingType,
    amount: Number(tx.amount),
    customerName: tx.customerName || '',
    paymentMethod: tx.paymentMethod || 'Cash',
    note: `Reversal: ${trimmed}`,
    reversedTransactionId: tx.id,
    reversalReason: trimmed,
    date: localDate(0),
    createdAt: new Date().toISOString()
  });
  persist();
  renderAll();
  toast('Compensating reversal recorded. Original entry preserved.');
}
function renderMetrics() {
  const today = localDate(0);
  const sales = state.transactions.filter(tx => tx.type === 'sale' && tx.date === today).reduce((sum,tx)=>sum+Number(tx.amount||0),0);
  const payments = state.transactions.filter(tx => tx.type === 'payment' && tx.date === today).reduce((sum,tx)=>sum+Number(tx.amount||0),0);
  const balances = customersWithBalance();
  const owing = balances.reduce((sum,c)=>sum+c.balance,0);
  setText('todaySales', Core.money(sales));
  setText('outstanding', Core.money(owing));
  setText('collectedToday', Core.money(payments));
  const expenses = (opsData.expenses||[]).filter(item=>String(item.created_at||'').slice(0,10)===today).reduce((sum,item)=>sum+Number(item.amount||0),0);
  setText('todayExpenses', Core.money(expenses));
  setText('customerCount', balances.filter(c=>c.balance>0).length);
}
function fillEntryList(target, entries, emptyNode, limit) {
  target.replaceChildren();
  const shown = typeof limit === 'number' ? entries.slice(0,limit) : entries;
  shown.forEach(tx => target.appendChild(entryRow(tx)));
  if (emptyNode) emptyNode.classList.toggle('hidden', shown.length > 0);
}
function allActivityEntries() {
  const entries=[...state.transactions];
  (opsData.expenses||[]).forEach(e=>entries.push({id:e.id,type:'expense',amount:Number(e.amount),customerName:e.vendor||'',note:`${e.category}${e.note?` · ${e.note}`:''}`,date:String(e.created_at).slice(0,10),createdAt:e.created_at,paymentMethod:e.paymentMethod}));
  (opsData.purchases||[]).forEach(p=>entries.push({id:p.id,type:'purchase',amount:Number(p.totalCost),customerName:p.supplier||'',note:p.note||'Supplier purchase',date:String(p.created_at).slice(0,10),createdAt:p.created_at}));
  (opsData.movements||[]).filter(m=>!['sale','opening'].includes(m.movement_type)).forEach(m=>entries.push({id:m.id,type:m.movement_type==='adjustment-out'?'stock-out':'stock-in',amount:Number(m.quantity),customerName:m.productName,note:m.note||m.movement_type,date:String(m.created_at).slice(0,10),createdAt:m.created_at}));
  return entries.sort((a,b)=>String(b.createdAt||'').localeCompare(String(a.createdAt||'')));
}
function renderActivityEntries() {
  const query=String($('activitySearch')?.value||'').trim().toLocaleLowerCase();
  const type=$('activityFilter')?.value||'all';
  const filtered=allActivityEntries().filter(item=>(type==='all'||item.type===type)&&(!query||`${item.customerName} ${item.note} ${item.type} ${item.paymentMethod||''}`.toLocaleLowerCase().includes(query)));
  fillEntryList($('allEntries'),filtered,$('activityEmpty'));
  setText('allEntryCount',`${filtered.length} of ${allActivityEntries().length} entries`);
}
function renderCustomers() {
  const allCustomers = customersWithBalance();
  const q = String($('customerSearch')?.value || '').trim().toLocaleLowerCase('en-IN');
  const customers = q ? allCustomers.filter(c => c.name.toLocaleLowerCase('en-IN').includes(q)) : allCustomers;
  const list = $('customerList'); list.replaceChildren();
  setText('customerTotal', q ? `${customers.length} of ${allCustomers.length} people` : `${allCustomers.length} people`);
  $('customersEmpty').classList.toggle('hidden', customers.length > 0);
  customers.forEach(customer => {
    const button = document.createElement('button'); button.type='button'; button.className=`customer-button${selectedCustomer===customer.id?' selected':''}`;
    const avatar = addTextElement(button, 'span', 'customer-avatar', customer.name.trim().slice(0,1).toLocaleUpperCase('en-IN'));
    const copy = document.createElement('span'); copy.className='customer-name'; button.appendChild(copy);
    addTextElement(copy,'strong','',customer.name); addTextElement(copy,'small','', customer.balance > 0 ? 'Outstanding balance' : 'No outstanding balance');
    addTextElement(button,'strong','customer-balance',Core.money(customer.balance));
    button.addEventListener('click',()=>{ selectedCustomer=customer.id; renderCustomers(); });
    list.appendChild(button);
  });
  const detail = $('customerDetail');
  const selected = customers.find(c=>c.id===selectedCustomer) || customers[0];
  if (!selected) {
    detail.replaceChildren();
    const empty = document.createElement('div'); empty.className='empty-detail';
    addTextElement(empty,'span','','♙'); addTextElement(empty,'h3','','No customers yet'); addTextElement(empty,'p','','Confirm an udhaar entry to start a customer ledger.'); detail.appendChild(empty); return;
  }
  selectedCustomer = selected.id;
  detail.replaceChildren();
  const heading = document.createElement('div'); heading.className='surface-heading';
  const title = document.createElement('div'); heading.appendChild(title);
  addTextElement(title,'span','section-kicker','CUSTOMER ACCOUNT'); addTextElement(title,'h3','', 'Ledger details');
  detail.appendChild(heading);
  const summary = document.createElement('div'); summary.className='customer-summary'; detail.appendChild(summary);
  addTextElement(summary,'span','customer-avatar',selected.name.trim().slice(0,1).toLocaleUpperCase('en-IN'));
  const name = document.createElement('div'); summary.appendChild(name); addTextElement(name,'strong','',selected.name); addTextElement(name,'small','','Udhaar and collections');
  const due = document.createElement('div'); due.className='customer-due'; summary.appendChild(due); addTextElement(due,'span','','BALANCE DUE'); addTextElement(due,'strong','',Core.money(selected.balance));
  const history = document.createElement('div'); history.className='entry-list'; detail.appendChild(history);
  const rows = sortedTransactions().filter(tx=>Core.fold(tx.customerName)===Core.fold(selected.name));
  rows.forEach(tx=>history.appendChild(entryRow(tx)));
  if (!rows.length) addTextElement(history,'p','empty-state','No entries for this customer yet.');
  {
    const contact = document.createElement('section'); contact.className = 'customer-actions'; detail.appendChild(contact);
    addTextElement(contact,'h4','','Customer account actions');
    const coreActions = document.createElement('div'); coreActions.className='customer-action-row'; contact.appendChild(coreActions);
    const addCredit = addTextElement(coreActions,'button','account-action-button','Add udhaar'); addCredit.type='button'; addCredit.addEventListener('click',()=>recordCustomerCredit(selected));
    const collect = addTextElement(coreActions,'button','account-action-button','Record payment'); collect.type='button'; collect.disabled=selected.balance<=0; collect.addEventListener('click',()=>recordCustomerPayment(selected));
    const rename = addTextElement(coreActions,'button','account-action-button','Rename customer'); rename.type='button'; rename.addEventListener('click',()=>renameCustomer(selected));
    if (isCloudReady() && selected.id) {
      addTextElement(contact,'h4','','Contact & reminders');
    const phoneLabel = addTextElement(contact,'label','','WhatsApp number in international format');
    const phone = document.createElement('input'); phone.type='tel'; phone.placeholder='+919876543210'; phone.autocomplete='tel'; phone.maxLength=16; phoneLabel.appendChild(phone);
    const consentLabel = document.createElement('label'); consentLabel.className='consent-row'; contact.appendChild(consentLabel);
    const consent = document.createElement('input'); consent.type='checkbox'; consent.checked=Boolean(selected.whatsappOptIn); consentLabel.appendChild(consent);
    addTextElement(consentLabel,'span','','Customer has explicitly opted in to WhatsApp reminders');
    const saveContact = addTextElement(contact,'button','account-action-button','Save contact & consent'); saveContact.type='button';
    saveContact.addEventListener('click',()=>saveCustomerContact(selected,phone.value,consent.checked));
    const actionRow = document.createElement('div'); actionRow.className='customer-action-row'; contact.appendChild(actionRow);
    const remind = addTextElement(actionRow,'button','account-action-button','Send udhaar reminder'); remind.type='button';
    remind.addEventListener('click',()=>sendCustomerReminder(selected));
    const pay = addTextElement(actionRow,'button','account-action-button','Create payment link'); pay.type='button';
    pay.addEventListener('click',()=>createPaymentLink(selected));
    addTextElement(contact,'small','action-disclosure','Reminders are sent only after recorded WhatsApp opt-in. Payment links use your connected Razorpay merchant account.');
    }
  }
}
function renderAll() {
  setText('shopName', state.shopName || 'Kirana Demo Store');
  const cloud = isCloudReady();
  setText('workspaceSubtitle', cloud ? 'Shop workspace · local cache + cloud sync' : 'Sample workspace');
  setText('accountSideSummary', session?.user?.email || 'Demo workspace');
  setText('dataModeSummary', cloud ? 'Shop-scoped cloud workspace' : 'Sample data in this browser');
  setText('appModeBadge', cloud ? (navigator.onLine ? 'CLOUD WORKSPACE' : 'OFFLINE WORKSPACE') : 'LOCAL DEMO');
  $('demoDot')?.setAttribute('title', cloud ? 'Shop workspace' : 'Demo data');
  setText('activityCount', state.transactions.length);
  fillEntryList($('recentEntries'), sortedTransactions(), $('recentEmpty'), 5);
  renderActivityEntries();
  renderMetrics(); renderCustomers(); renderOperations(); renderDashboardOps();
}
function showView(view) {
  const valid = ['voice','activity','customers','pos','inventory','reports','settings'].includes(view) ? view : 'voice';
  document.querySelectorAll('.view').forEach(node=>node.classList.toggle('active',node.id===`view-${valid}`));
  document.querySelectorAll('.nav-item[data-view]').forEach(node=>node.classList.toggle('active',node.dataset.view===valid));
  setText('crumbTitle', ({voice:'Voice ledger',activity:'Activity',customers:'Customers',pos:'Billing / POS',inventory:'Inventory',reports:'Reports & expenses',settings:'Shop settings & data'})[valid]);
  $('sidebar').classList.remove('open');
}
function hideReview() { $('reviewPanel').classList.add('hidden'); pendingIntent = null; }
function showReview(intent) {
  pendingIntent = intent;
  $('answerPanel').classList.add('hidden');
  const isInventory=intent.kind==='inventory';
  setText('reviewTitle', intent.kind==='product-sale' ? 'Review itemised product sale' : isInventory ? (intent.action==='stock-in'?'Add product stock':'Remove product stock') : intent.action==='credit'?'Record customer udhaar':intent.action==='payment'?'Record a payment received':intent.action==='expense'?'Record a business expense':'Record a sale');
  setText('reviewSource', `“${intent.source}”`);
  const target = $('parsedFields'); target.replaceChildren();
  const fields = intent.kind==='product-sale'
    ? [['Action',intent.action==='credit'?'Product sale on credit':'Product sale'],['Product',intent.productName],['Quantity',intent.quantity],['Customer',intent.customerName||'Walk-in'],['Payment',intent.action==='credit'?'Udhaar':intent.paymentMethod||'Cash'],['Price','Catalogue selling price (checked at save)']]
    : isInventory
      ? [['Action',intent.action==='stock-in'?'Stock in':'Stock out'],['Product',intent.productName],['Quantity',intent.quantity]]
      : intent.action==='expense'
      ? [['Action','Business expense'],['Category',intent.category],['Amount',Core.money(intent.amount)],['Payment',intent.paymentMethod||'Cash']]
      : [['Action', transactionLabel({type:intent.action})],['Customer', intent.customerName || 'Walk-in sale'],['Amount', Core.money(intent.amount)],['Payment', intent.paymentMethod || 'Cash']];
  fields.forEach(([label,value])=>{
    const box=document.createElement('div');box.className='parsed-field';target.appendChild(box);
    addTextElement(box,'span','',label);addTextElement(box,'strong','',value);
  });
  $('reviewPanel').classList.remove('hidden');
  $('reviewPanel').scrollIntoView({behavior:'smooth',block:'nearest'});
}
function showAnswer(intent) {
  const answer = intent.kind === 'answer' ? intent : Core.answerQuery(intent,{...state,operations:opsData,report:reportData}); currentAnswer=answer.text;
  setText('answerTitle',answer.label); setText('answerText',answer.text);
  $('answerPanel').classList.remove('hidden');
  $('answerPanel').scrollIntoView({behavior:'smooth',block:'nearest'});
}
async function processCommand(value = $('commandInput').value) {
  const command = String(value || '').trim();
  if (!command) { toast('Type or speak a shop update first.', true); return; }
  hideReview(); $('answerPanel').classList.add('hidden');
  let intent;
  if (isCloudReady() && navigator.onLine) {
    try {
      const response = await apiRequest('/api/v1/intents/parse', { method:'POST', body:JSON.stringify({ transcript: command }) });
      intent = response.intent;
      setText('inputStatus','Understood by the server-side AI. Check every field before confirming.');
    } catch (error) {
      console.warn('Server-side AI parse unavailable; trying the offline deterministic parser.', error.message);
      toast('AI service unavailable. Using the limited offline parser.', true);
      intent = Core.parseCommand(command,{customers:state.customers,inventory:opsData.products});
    }
  } else {
    intent = Core.parseCommand(command,{customers:state.customers,inventory:opsData.products});
    setText('inputStatus', navigator.onLine ? 'Offline/demo parser prepared a review.' : 'Offline parser prepared a local review. Sync waits for a connection.');
  }
  if (intent.kind==='invalid') { setText('inputStatus',intent.reason); toast(intent.reason,true); return; }
  if (intent.kind==='query' || intent.kind==='answer') {
    if (intent.kind === 'query' && isCloudReady() && !navigator.onLine) {
      showAnswer(intent);
      setText('inputStatus','Offline answer uses the last saved local ledger snapshot.');
    } else showAnswer(intent);
  } else {
    setText('inputStatus','Review the structured entry. It is not saved until you confirm.');
    showReview(intent);
  }
}
async function saveVoiceProductSale(intent) {
  const product=opsData.products.find(item=>item.is_active!==false&&Core.fold(item.name)===Core.fold(intent.productName));
  if(!product)throw new Error(`I couldn't match “${intent.productName}” to an active catalogue item. Add or select the exact product first.`);
  const quantity=Number(intent.quantity);
  if(!Number.isFinite(quantity)||quantity<=0||quantity>Number(product.stockQty))throw new Error(`Only ${product.stockQty} ${product.unit} of ${product.name} are currently available.`);
  const total=Math.round(Number(product.sellPrice)*quantity*100)/100;
  if(!Number.isFinite(total)||total<=0)throw new Error('This product has no valid selling price. Update its catalogue price first.');
  const payload={clientId:makeId(),customerName:String(intent.customerName||''),discount:0,amountPaid:intent.action==='credit'?0:total,paymentMethod:intent.paymentMethod||'Cash',items:[{productId:product.id,quantity}]};
  if(intent.action==='credit'&&!payload.customerName)throw new Error('A customer name is required for a product sale on credit.');
  if(!isCloudReady()){
    const createdAt=new Date().toISOString(),billNo=`DS-DEMO-${String(opsData.sales.length+1).padStart(4,'0')}`;
    product.stockQty-=quantity;
    opsData.movements.unshift({id:makeId(),movement_type:'sale',quantity,unitCost:Number(product.costPrice),productName:product.name,note:`Voice POS ${billNo}`,created_at:createdAt});
    const sale={id:payload.clientId,billNo,customerName:payload.customerName||'Walk-in',subtotal:total,discount:0,total,amountPaid:payload.amountPaid,balanceDue:total-payload.amountPaid,paymentMethod:payload.paymentMethod,status:intent.action==='credit'?'credit':'paid',created_at:createdAt,items:[{name:product.name,productName:product.name,quantity,unitPrice:Number(product.sellPrice),unitCost:Number(product.costPrice),lineTotal:total}]};
    opsData.sales.unshift(sale);
    if(payload.customerName&&!state.customers.some(c=>Core.fold(c.name)===Core.fold(payload.customerName)))state.customers.push({id:makeId(),name:payload.customerName,phone:'',createdAt});
    state.transactions.push({id:payload.clientId,type:'sale',amount:total,customerName:payload.customerName,note:`Voice POS bill ${billNo}`,paymentMethod:payload.paymentMethod,date:localDate(),createdAt});
    if(sale.balanceDue>0)state.transactions.push({id:`${payload.clientId}:credit`,type:'credit',amount:sale.balanceDue,customerName:payload.customerName,note:`Voice POS balance due ${billNo}`,paymentMethod:'Other',date:localDate(),createdAt});
    persist();persistDemoOperations();
    return {billNo,total,quantity,productName:product.name,balanceDue:sale.balanceDue};
  }
  if(navigator.onLine){
    const result=await apiRequest('/api/v1/pos/sales',{method:'POST',body:JSON.stringify(payload)});
    await refreshCloudLedger(false);await refreshOperations();
    return {billNo:result.sale.bill_no||result.sale.billNo,total:Number(result.sale.total),quantity,productName:product.name,balanceDue:Number(result.sale.balanceDue||result.sale.balance_due||0)};
  }
  await queueBusinessOperation('pos-sale',payload);
  return {billNo:'Pending sync',total,quantity,productName:product.name,balanceDue:total-payload.amountPaid};
}

async function confirmEntry() {
  if (!pendingIntent) return;
  try {
    if (pendingIntent.kind==='product-sale') {
      const sale=await saveVoiceProductSale(pendingIntent);
      hideReview();$('commandInput').value='';setText('inputStatus',`Product sale recorded or queued · ${sale.productName} × ${sale.quantity} · ${Core.money(sale.total)}.`);
      await refreshOperations().catch(()=>{});renderAll();toast(`Voice bill ${sale.billNo} · ${Core.money(sale.total)}${sale.balanceDue>0?` · due ${Core.money(sale.balanceDue)}`:''}`);return;
    }
    if (pendingIntent.kind==='inventory' || pendingIntent.action==='expense') {
      if(pendingIntent.kind==='inventory') {
        const payload={clientId:makeId(),productName:pendingIntent.productName,direction:pendingIntent.action==='stock-in'?'in':'out',quantity:pendingIntent.quantity,note:'Voice stock update'};
        if(!isCloudReady()){const product=opsData.products.find(p=>Core.fold(p.name)===Core.fold(payload.productName));if(!product)throw new Error(`Product “${payload.productName}” was not found. Add it to Inventory first.`);const change=payload.direction==='in'?payload.quantity:-payload.quantity;if(product.stockQty+change<0)throw new Error(`Only ${product.stockQty} ${product.unit} are available.`);product.stockQty+=change;opsData.movements.unshift({id:makeId(),movement_type:payload.direction==='in'?'adjustment-in':'adjustment-out',quantity:payload.quantity,unitCost:product.costPrice,productName:product.name,note:payload.note,created_at:new Date().toISOString()});persistDemoOperations();}
        else if(navigator.onLine)await apiRequest('/api/v1/inventory/adjustments',{method:'POST',body:JSON.stringify(payload)});else await queueBusinessOperation('stock-adjustment',payload);
        toast(`${pendingIntent.action==='stock-in'?'Stock added':'Stock removed'} · ${pendingIntent.productName} · ${pendingIntent.quantity}`);
      } else {
        const payload={clientId:makeId(),category:pendingIntent.category,amount:pendingIntent.amount,vendor:'',note:pendingIntent.source,paymentMethod:pendingIntent.paymentMethod||'Cash'};
        if(!isCloudReady()){opsData.expenses.unshift({id:makeId(),...payload,created_at:new Date().toISOString()});persistDemoOperations();}
        else if(navigator.onLine)await apiRequest('/api/v1/expenses',{method:'POST',body:JSON.stringify(payload)});else await queueBusinessOperation('expense',payload);
        toast(`Expense saved · ${Core.money(pendingIntent.amount)}`);
      }
      hideReview();$('commandInput').value='';setText('inputStatus','Confirmed. The business operation is saved or queued for secure sync.');
      await refreshOperations().catch(()=>{});renderAll();return;
    }
    const tx = Core.commitIntent(pendingIntent,state);
    persist();
    if (isCloudReady()) {
      const queued = { shopId: activeShopId, clientId: tx.id, action: tx.type, amount: tx.amount,
        customerName: tx.customerName || '', paymentMethod: tx.paymentMethod || 'Cash', note: tx.note || '',
        clientCreatedAt: tx.createdAt, status: 'queued', queuedAt: await nextOutboxSequence() };
      const key = `${activeShopId}:${tx.id}`;
      await putOutbox(queued);
      await scheduleBackgroundSync();
      syncOutbox().catch(error=>console.warn('Cloud sync is pending:',error.message));
      updateSyncStatus('Saved locally · queued for secure sync');
    }
    const verb = pendingIntent.action==='credit'?'Udhaar saved':pendingIntent.action==='payment'?'Payment saved':'Sale saved';
    toast(`${verb} · ${Core.money(pendingIntent.amount)}`);
    setText('inputStatus','Entry confirmed. Your local record is saved; cloud sync runs when connected.');
    $('commandInput').value=''; hideReview(); renderAll();
  } catch(error) { toast(error.message || 'Could not save this entry.',true); }
}
function speakShopSummary() {
  const today=localDate();
  const voiceSales=(state.transactions||[]).filter(tx=>tx.type==='sale'&&tx.date===today).reduce((sum,tx)=>sum+Number(tx.amount||0),0);
  const posToday=(opsData.sales||[]).filter(sale=>String(sale.created_at||sale.createdAt||'').slice(0,10)===today).reduce((sum,sale)=>sum+Number(sale.total||0),0);
  const collections=(state.transactions||[]).filter(tx=>tx.type==='payment'&&tx.date===today).reduce((sum,tx)=>sum+Number(tx.amount||0),0);
  const outstanding=customersWithBalance().reduce((sum,customer)=>sum+Number(customer.balance||0),0);
  const expenses=(opsData.expenses||[]).filter(item=>String(item.created_at||'').slice(0,10)===today).reduce((sum,item)=>sum+Number(item.amount||0),0);
  const low=(opsData.products||[]).filter(product=>product.is_active!==false&&Number(product.stockQty)<=Number(product.reorderLevel));
  const text=`Shop summary for today. Recorded sales ${Core.money(voiceSales+posToday)}. Customer collections ${Core.money(collections)}. Outstanding customer udhaar ${Core.money(outstanding)}. Expenses recorded today ${Core.money(expenses)}. ${low.length?`${low.length} products need stock attention: ${low.slice(0,4).map(product=>product.name).join(', ')}.`:'No products are currently below their reorder level.'}`;
  speak(text);
}
function speak(text) {
  if (!('speechSynthesis' in window) || !text) { toast('Speak-back is unavailable in this browser.',true); return; }
  window.speechSynthesis.cancel();
  const utterance = new SpeechSynthesisUtterance(text);
  utterance.lang = browserSpeechLanguage(); utterance.rate=.96;
  window.speechSynthesis.speak(utterance);
}
function startBrowserFallback() {
  const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!Recognition) { toast('Browser speech recognition is unavailable. Type your command instead.',true); return; }
  fallbackStarted = true;
  if (recognition) { try { recognition.stop(); } catch {} }
  recognition = new Recognition();
  recognition.lang = browserSpeechLanguage();
  activeSpeechLanguage = recognition.lang;
  if ($('voiceLanguage').value === 'unknown') $('voiceLanguage').value = recognition.lang;
  recognition.continuous=false; recognition.interimResults=true; recognition.maxAlternatives=1;
  recognition.onstart=()=>{ $('micBtn').classList.add('listening'); setText('inputStatus',`Browser fallback is listening in ${activeSpeechLanguage}. Its speech service may process audio remotely; choose a language above if needed.`); };
  recognition.onresult=event=>{
    let text=''; for(let i=event.resultIndex;i<event.results.length;i++) text+=event.results[i][0].transcript;
    $('commandInput').value=text;
    if(event.results[event.results.length-1].isFinal) setText('inputStatus','Speech converted to text. Review the transcript, then choose Understand.');
  };
  recognition.onerror=event=>setText('inputStatus',`Browser speech recognition: ${event.error}. You can type instead.`);
  recognition.onend=()=>{ $('micBtn').classList.remove('listening'); };
  try { recognition.start(); } catch { toast('Could not start browser speech recognition. Check permission or type instead.',true); }
}
async function stopAndTranscribe() {
  if (!mediaRecorder || mediaRecorder.state === 'inactive') return;
  mediaRecorder.stop();
  setText('inputStatus','Uploading audio to the configured transcription provider…');
}
async function startVoice() {
  if (mediaRecorder?.state === 'recording') { await stopAndTranscribe(); return; }
  if (!isCloudReady() || !navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) {
    startBrowserFallback(); return;
  }
  try {
    mediaStream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation:true, noiseSuppression:true, autoGainControl:true } });
    const mimeType = ['audio/webm;codecs=opus','audio/webm','audio/mp4','audio/ogg;codecs=opus'].find(type=>MediaRecorder.isTypeSupported(type)) || '';
    mediaRecorder = new MediaRecorder(mediaStream, mimeType ? { mimeType } : undefined);
    audioChunks = [];
    mediaRecorder.ondataavailable = event => { if (event.data?.size) audioChunks.push(event.data); };
    mediaRecorder.onerror = () => { mediaStream?.getTracks().forEach(track=>track.stop()); startBrowserFallback(); };
    mediaRecorder.onstop = async () => {
      mediaStream?.getTracks().forEach(track=>track.stop()); mediaStream=null;
      const blob = new Blob(audioChunks,{type:mediaRecorder.mimeType || 'audio/webm'});
      audioChunks=[];
      if (!blob.size) { startBrowserFallback(); return; }
      const extension = blob.type.includes('mp4') ? 'm4a' : blob.type.includes('ogg') ? 'ogg' : 'webm';
      const form = new FormData();
      form.append('audio',blob,`dukaan-voice.${extension}`);
      form.append('languageCode',$('voiceLanguage').value || 'unknown');
      try {
        const result = await apiRequest('/api/v1/transcribe',{method:'POST',body:form});
        $('commandInput').value = result.transcript;
        if (result.languageCode && SUPPORTED_SPEECH_LANGUAGES.includes(result.languageCode)) { $('voiceLanguage').value=result.languageCode; activeSpeechLanguage=result.languageCode; }
        const confidence = Number.isFinite(result.languageProbability) ? ` · language confidence ${Math.round(result.languageProbability * 100)}%` : '';
        const caution = Number.isFinite(result.languageProbability) && result.languageProbability < 0.65 ? ' Check the detected language and transcript carefully.' : '';
        setText('inputStatus',`Transcribed by Sarvam (${result.languageCode || 'language not detected'})${confidence}. Review the words before parsing.${caution}`);
      } catch (error) {
        setText('inputStatus',`${error.message} Falling back to browser speech recognition.`);
        startBrowserFallback();
      }
    };
    mediaRecorder.start();
    $('micBtn').classList.add('listening');
    setText('inputStatus','Recording up to 25 seconds. Tap Speak again to stop and transcribe. Audio is sent to your configured provider.');
    window.setTimeout(()=>{ if(mediaRecorder?.state==='recording') stopAndTranscribe(); }, Number(runtimeConfig.audioMaxSeconds || 25) * 1000);
  } catch (error) {
    if (error?.name === 'NotAllowedError' || error?.name === 'PermissionDeniedError') {
      const msg = 'Microphone permission was denied. Enable mic access in your browser settings, or type your command / use manual buttons in Customers.';
      setText('inputStatus', msg);
      toast(msg, true);
      return;
    }
    setText('inputStatus',`Dedicated microphone capture unavailable (${error.message}). Using browser fallback.`);
    startBrowserFallback();
  }
}
function downloadBackup() {
  const blob = new Blob([JSON.stringify(state,null,2)],{type:'application/json'});
  const url=URL.createObjectURL(blob); const a=document.createElement('a'); a.href=url; a.download='dukaansaathi-ledger-backup.json'; document.body.appendChild(a); a.click(); a.remove(); URL.revokeObjectURL(url);
}
function emptyShopState(shopName) { return { version: 2, shopName, customers: [], transactions: [], updatedAt: Date.now() }; }
function cloudLedgerState(ledger) {
  return { version: 2, shopName: ledger.shopName || 'Shop', customers: ledger.customers || [],
    transactions: (ledger.transactions || []).map(tx=>({ ...tx, amount:Number(tx.amount) })), updatedAt: Date.now() };
}
async function mergeQueuedTransactions(baseState) {
  const pending = (await getOutbox().catch(()=>[])).filter(item=>item.shopId===activeShopId && !item.kind);
  const existing = new Set(baseState.transactions.map(tx=>tx.id));
  for (const item of pending) {
    if (existing.has(item.clientId)) continue;
    const tx = { id:item.clientId, type:item.action, amount:Number(item.amount), customerName:item.customerName || '',
      paymentMethod:item.paymentMethod || 'Cash', note:item.action==='credit'?'Udhaar given':item.action==='payment'?'Customer payment received':'Shop sale',
      sourceText:'Offline queued entry', date:item.clientCreatedAt ? new Date(item.clientCreatedAt).toLocaleDateString('en-CA') : localDate(),
      createdAt:item.clientCreatedAt || new Date(item.queuedAt || Date.now()).toISOString() };
    baseState.transactions.push(tx);
    if (tx.customerName && !baseState.customers.some(c=>Core.fold(c.name)===Core.fold(tx.customerName))) {
      baseState.customers.push({ id:makeId(), name:tx.customerName, phone:'', createdAt:tx.createdAt });
    }
  }
  baseState.transactions.sort((a,b)=>String(b.createdAt).localeCompare(String(a.createdAt)));
  return baseState;
}
async function refreshCloudLedger(showToast = false) {
  if (!isCloudReady() || !navigator.onLine) return;
  const response = await apiRequest('/api/v1/ledger');
  state = await mergeQueuedTransactions(cloudLedgerState(response.ledger));
  await writeLocalDB(state, activeShopId).catch(()=>{});
  renderAll();
  await refreshOperations().catch(error=>console.warn('Business operations refresh pending:',error.message));
  await renderSyncConflicts();
  if (showToast) toast('Shop ledger refreshed from the server.');
}
async function cacheWorkspace() {
  await putMeta('workspace',{ userId:session?.user?.id || '', shops, activeShopId }).catch(()=>{});
}
function renderShopOptions() {
  const select = $('shopSelect');
  select.replaceChildren();
  const placeholder = document.createElement('option'); placeholder.value=''; placeholder.textContent='Choose a shop'; select.appendChild(placeholder);
  shops.forEach(shop=>{ const option=document.createElement('option'); option.value=shop.id; option.textContent=`${shop.name} · ${shop.role}`; select.appendChild(option); });
}
async function restoreOfflineWorkspace() {
  const cached = await getMeta('workspace').catch(()=>null);
  if (!cached || cached.userId !== session?.user?.id || !Array.isArray(cached.shops) || !cached.shops.length) return false;
  shops = cached.shops;
  activeShopId = shops.some(shop=>shop.id===cached.activeShopId) ? cached.activeShopId : shops[0].id;
  renderShopOptions();
  $('shopSelect').value = activeShopId;
  $('workspacePane').classList.remove('hidden');
  $('authForm').classList.add('hidden');
  $('invitePane').classList.add('hidden');
  const selected = shops.find(shop=>shop.id===activeShopId);
  const local = await readLocalDB(activeShopId).catch(()=>null);
  state = validState(local) ? await mergeQueuedTransactions(local) : emptyShopState(selected?.name || 'Shop');
  renderAll();
  updateSyncStatus('Offline workspace · new entries are saved locally and queued');
  await loadOfflineOperations();
  shopProfile=await getMeta(`profile:${activeShopId}`).catch(()=>null);populateShopProfile();
  await renderSyncConflicts();
  return true;
}
async function selectShop(shopId) {
  const selected = shops.find(shop=>shop.id===shopId);
  if (!selected) return;
  activeShopId = selected.id;
  await putMeta('activeShopId',activeShopId).catch(()=>{});
  await cacheWorkspace();
  selectedCustomer = '';
  $('shopSelect').value = selected.id;
  await putMeta('session',{ accessToken:session?.access_token, expiresAt:(session?.expires_at || 0)*1000, shopId:activeShopId }).catch(()=>{});
  if (navigator.onLine) {
    try {
      await refreshCloudLedger(false);
      await loadShopProfile();
      populateShopProfile();
      updateSyncStatus(`Connected · ${selected.role}`);
      await syncOutbox();
      connectRealtime();
      await renderSyncConflicts();
    } catch (error) {
      const cached = await readLocalDB(activeShopId).catch(()=>null);
      state = validState(cached) ? await mergeQueuedTransactions(cached) : emptyShopState(selected.name);
      renderAll();
      await loadOfflineOperations().catch(()=>{});
      updateSyncStatus(`Offline cache · ${error.message}`,true);
      toast('Could not reach the server. Your local shop cache is still available.',true);
    }
  } else {
    const cached = await readLocalDB(activeShopId).catch(()=>null);
    state = validState(cached) ? await mergeQueuedTransactions(cached) : emptyShopState(selected.name);
    renderAll();
    await loadOfflineOperations().catch(()=>{});
    updateSyncStatus('Offline · new entries will queue');
    await renderSyncConflicts();
  }
}
async function refreshShops() {
  if (!session?.access_token) return;
  const result = await apiRequest('/api/v1/shops');
  shops = result.shops || [];
  renderShopOptions();
  await cacheWorkspace();
  $('workspacePane').classList.remove('hidden');
  $('authForm').classList.add('hidden');
  $('authMessage').textContent = shops.length ? 'Choose a workspace. Your records are isolated by shop membership.' : 'Create your first shop workspace. Only signed-in members can access its ledger.';
  if (!shops.length) {
    activeShopId=''; await cacheWorkspace(); $('invitePane').classList.add('hidden'); state=emptyShopState('New shop'); renderAll();
    updateSyncStatus('Account ready · create a shop');
    return;
  }
  const remembered = shops.find(shop=>shop.id===activeShopId) || shops[0];
  await selectShop(remembered.id);
  $('invitePane').classList.remove('hidden');
}
async function handleSession(nextSession) {
  session = nextSession;
  if (session?.access_token) {
    $('accountSummary').textContent = session.user?.email || 'Signed in';
    await putMeta('session',{ accessToken:session.access_token, expiresAt:(session.expires_at || 0)*1000, shopId:activeShopId }).catch(()=>{});
    try {
      const pendingToken=new URLSearchParams(location.search).get('invite');
      if(pendingToken) {
        await apiRequest('/api/v1/invites/accept',{method:'POST',body:JSON.stringify({token:pendingToken})});
        const url=new URL(location.href); url.searchParams.delete('invite'); history.replaceState({},'',url);
        toast('You joined the invited shop workspace.');
      }
      await refreshShops();
    } catch(error) {
      const restored = await restoreOfflineWorkspace().catch(()=>false);
      if (!restored) updateSyncStatus(`Account connection error · ${error.message}`,true);
    }
    $('invitePane').classList.toggle('hidden',!activeShopId);
  } else {
    activeShopId=''; shops=[];
    $('accountSummary').textContent = authConfigured ? 'Sign in' : 'Demo mode';
    $('authForm').classList.toggle('hidden',!authConfigured);
    $('workspacePane').classList.add('hidden'); $('invitePane').classList.add('hidden');
    realtimeAbort?.abort(); realtimeAbort=null;
    $('syncConflictPanel')?.classList.add('hidden');
    await deleteMeta('session').catch(()=>{});
    state=seedState(); selectedCustomer=''; renderAll();
    if (authConfigured) updateSyncStatus('Signed out · local demo only');
  }
}
async function scheduleBackgroundSync() {
  if (!isCloudReady() || !('serviceWorker' in navigator)) return;
  await putMeta('session',{ accessToken:session.access_token, expiresAt:(session.expires_at || 0)*1000, shopId:activeShopId }).catch(()=>{});
  try {
    const registration = await navigator.serviceWorker.ready;
    if (registration.sync?.register) await registration.sync.register('dukaan-ledger-outbox');
  } catch { /* Browsers without Background Sync use the foreground online/focus retry. */ }
}
async function renderSyncConflicts() {
  const panel = $('syncConflictPanel');
  if (!panel) return;
  if (!isCloudReady()) { panel.classList.add('hidden'); return; }
  const items = (await getOutbox().catch(()=>[]))
    .filter(item=>item.shopId===activeShopId && item.status==='conflict')
    .sort((a,b)=>(a.conflictAt||0)-(b.conflictAt||0));
  const list = $('syncConflictList');
  list.replaceChildren();
  if (!items.length) { panel.classList.add('hidden'); return; }
  panel.classList.remove('hidden');
  setText('syncConflictCount', `${items.length} item${items.length===1?'':'s'}`);
  for (const item of items) {
    const row = document.createElement('article'); row.className='sync-conflict-item';
    const title = item.kind ? `${({ 'pos-sale':'POS sale','expense':'Expense','purchase':'Stock purchase','stock-adjustment':'Stock adjustment','product-create':'New product','product-update':'Product update','customer-create':'New customer','customer-update':'Customer rename' }[item.kind] || 'Business operation')} · awaiting sync` : `${item.action==='credit'?'Udhaar':item.action==='payment'?'Collection':'Sale'} · ${Core.money(Number(item.amount))}`;
    addTextElement(row,'strong','',title);
    addTextElement(row,'p','',`${item.customerName ? `${item.customerName} · ` : ''}${item.clientCreatedAt ? new Date(item.clientCreatedAt).toLocaleString('en-IN') : 'Time not recorded'}`);
    addTextElement(row,'small','',`Reason: ${item.lastError || 'The server rejected this queued write.'}`);
    const actions=document.createElement('div'); actions.className='sync-conflict-actions';
    const exportButton=document.createElement('button'); exportButton.type='button'; exportButton.className='secondary-button'; exportButton.textContent='Export record';
    exportButton.addEventListener('click',()=>{
      const blob=new Blob([JSON.stringify({ exportedAt:new Date().toISOString(), shopId:item.shopId, entry:item },null,2)],{type:'application/json'});
      const url=URL.createObjectURL(blob); const link=document.createElement('a'); link.href=url; link.download=`dukaansaathi-conflict-${item.clientId}.json`; document.body.appendChild(link); link.click(); link.remove(); URL.revokeObjectURL(url);
    });
    const discardButton=document.createElement('button'); discardButton.type='button'; discardButton.className='secondary-button'; discardButton.textContent='Remove local copy';
    discardButton.addEventListener('click',async()=>{
      if (!window.confirm('Remove this pending local entry from this device? Check the cloud ledger first. The server record, if one exists, will not be changed.')) return;
      const key=`${item.shopId}:${item.clientId}`;
      await deleteOutbox(key);
      state.transactions=state.transactions.filter(tx=>tx.id!==item.clientId);
      persist(); renderAll(); await renderSyncConflicts();
      if (navigator.onLine) await refreshCloudLedger(false).catch(()=>{});
      toast('Local pending copy removed.');
    });
    actions.append(exportButton,discardButton); row.appendChild(actions); list.appendChild(row);
  }
}

async function syncOutbox() {
  if (!isCloudReady() || !navigator.onLine || syncBusy) return;
  syncBusy=true;
  try {
    const items = (await getOutbox()).filter(item=>item.shopId===activeShopId && item.status!=='conflict').sort((a,b)=>(a.queuedAt||0)-(b.queuedAt||0));
    if (!items.length) { updateSyncStatus('Synced · cloud ledger is current'); return; }
    let sent=0, conflicts=0;
    for (const item of items) {
      const key = `${item.shopId}:${item.clientId}`;
      try {
        const routes = { 'pos-sale':'/api/v1/pos/sales', 'expense':'/api/v1/expenses', 'purchase':'/api/v1/purchases', 'stock-adjustment':'/api/v1/inventory/adjustments', 'product-create':'/api/v1/products', 'product-update':`/api/v1/products/${item.payload.productId}`,'product-archive':`/api/v1/products/${item.payload.productId}/archive`,'customer-create':'/api/v1/customers','customer-update':`/api/v1/customers/${item.payload.customerId}`,'shop-profile-update':'/api/v1/shop-profile' };
        const route = item.kind ? routes[item.kind] : '/api/v1/transactions';
        const payload = item.kind ? item.payload : {
          clientId:item.clientId, action:item.action, amount:Number(item.amount), customerName:item.customerName || '',
          paymentMethod:item.paymentMethod || 'Cash', clientCreatedAt:item.clientCreatedAt
        };
        if (!route) throw new Error('Unknown queued operation type.');
        await apiRequest(route,{method:['product-update','customer-update','shop-profile-update'].includes(item.kind)?'PATCH':'POST',body:JSON.stringify(['product-update','customer-update'].includes(item.kind)?Object.fromEntries(Object.entries(payload).filter(([k])=>!['productId','customerId','clientId'].includes(k))):payload)});
        await deleteOutbox(key); sent++;
      } catch(error) {
        if (error.status===409 || (error.status>=400 && error.status<500 && ![401,408,429].includes(error.status))) {
          item.status='conflict'; item.lastError=error.message; item.conflictAt=Date.now();
          await putOutbox(item); conflicts++;
        } else {
          item.lastError=error.message; item.lastAttemptAt=Date.now();
          await putOutbox(item);
          break;
        }
      }
    }
    if (conflicts) updateSyncStatus(`${conflicts} sync conflict · local copy retained`,true);
    else {
      const remaining=(await getOutbox()).filter(item=>item.shopId===activeShopId);
      updateSyncStatus(remaining.length ? `${remaining.length} item(s) waiting to sync` : 'Synced · cloud ledger is current');
      if (!remaining.length) { await refreshCloudLedger(false).catch(()=>{}); await refreshOperations().catch(()=>{}); }
    }
    await renderSyncConflicts();
    if (sent) toast(`${sent} offline ledger entr${sent===1?'y':'ies'} synced.`);
  } catch(error) { updateSyncStatus(`Sync pending · ${error.message}`,true); }
  finally { syncBusy=false; }
}
function connectRealtime() {
  realtimeAbort?.abort();
  if (!isCloudReady() || !navigator.onLine) return;
  const controller = new AbortController(); realtimeAbort=controller;
  fetch('/api/v1/events',{headers:{authorization:`Bearer ${session.access_token}`,'x-shop-id':activeShopId},signal:controller.signal})
    .then(async response=>{
      if (!response.ok || !response.body) throw new Error(`Realtime connection returned ${response.status}`);
      const reader=response.body.getReader(); realtimeReader=reader;
      const decoder=new TextDecoder(); let buffer='';
      while(true) {
        const {value,done}=await reader.read(); if(done) break;
        buffer+=decoder.decode(value,{stream:true});
        if(buffer.includes('event: ledger')) { buffer=buffer.slice(buffer.lastIndexOf('event: ledger')+12); await refreshCloudLedger(false).catch(()=>{}); }
        if(buffer.length>8192) buffer=buffer.slice(-1024);
      }
    })
    .catch(error=>{ if(!controller.signal.aborted) console.warn('Realtime stream ended; scheduled refresh remains available.',error.message); });
}
async function saveCustomerContact(customer, phoneValue, optIn) {
  try {
    const phone=String(phoneValue||'').trim();
    await apiRequest(`/api/v1/customers/${customer.id}/contact`,{method:'PATCH',body:JSON.stringify({phone,whatsappOptIn:Boolean(optIn)})});
    customer.phone='••••'; customer.whatsappOptIn=Boolean(optIn); renderCustomers();
    toast('Encrypted contact details saved.');
  } catch(error) { toast(error.message,true); }
}
async function recordCustomerCredit(customer) {
  const raw=window.prompt(`Add udhaar (credit) for ${customer.name}. Amount (₹):`,'');
  if(raw===null)return;
  const amount=Number(raw);
  if(!Number.isFinite(amount)||amount<=0||amount>100000000){toast('Enter a valid amount greater than ₹0.',true);return;}
  const note=window.prompt('Description / items (optional):','Manual udhaar entry');
  if(note===null)return;
  try {
    const tx=Core.commitIntent({kind:'transaction',action:'credit',amount,customerName:customer.name,paymentMethod:'Cash',note:note.trim()||'Udhaar given'},state);
    persist();
    if(isCloudReady()){
      await putOutbox({shopId:activeShopId,clientId:tx.id,action:tx.type,amount:tx.amount,customerName:tx.customerName,paymentMethod:tx.paymentMethod,note:tx.note||'',clientCreatedAt:tx.createdAt,status:'queued',queuedAt:await nextOutboxSequence()});
      await scheduleBackgroundSync(); if(navigator.onLine)syncOutbox().catch(error=>console.warn('Customer credit sync pending:',error.message));
    }
    renderAll();toast(`Udhaar recorded · ${Core.money(amount)}`);
  } catch(error){toast(error.message,true);}
}
async function recordCustomerPayment(customer) {
  const raw=window.prompt(`Payment received from ${customer.name}. Outstanding: ${Core.money(customer.balance)}. Amount received (₹):`,String(customer.balance));
  if(raw===null)return;
  const amount=Number(raw);
  if(!Number.isFinite(amount)||amount<=0||amount>customer.balance){toast('Enter a payment no greater than the outstanding balance.',true);return;}
  const paymentMethod=window.prompt('Payment method: Cash, UPI, Card, Bank or Other','Cash');
  if(paymentMethod===null)return;
  const allowed=['Cash','UPI','Card','Bank','Other'];
  const method=allowed.find(x=>x.toLowerCase()===paymentMethod.trim().toLowerCase());
  if(!method){toast('Choose Cash, UPI, Card, Bank or Other.',true);return;}
  try {
    const tx=Core.commitIntent({kind:'transaction',action:'payment',amount,customerName:customer.name,paymentMethod:method,note:'Customer payment received'},state);
    persist();
    if(isCloudReady()){
      await putOutbox({shopId:activeShopId,clientId:tx.id,action:tx.type,amount:tx.amount,customerName:tx.customerName,paymentMethod:tx.paymentMethod,note:tx.note||'',clientCreatedAt:tx.createdAt,status:'queued',queuedAt:await nextOutboxSequence()});
      await scheduleBackgroundSync(); if(navigator.onLine)syncOutbox().catch(error=>console.warn('Customer payment sync pending:',error.message));
    }
    renderAll();toast(`Payment recorded · ${Core.money(amount)}`);
  } catch(error){toast(error.message,true);}
}
async function renameCustomer(customer) {
  const name=window.prompt('Customer name',customer.name);if(name===null)return;
  const cleanName=name.trim();if(!cleanName){toast('Customer name cannot be empty.',true);return;}
  if(state.customers.some(x=>x.id!==customer.id&&Core.fold(x.name)===Core.fold(cleanName))){toast('A customer with that name already exists.',true);return;}
  try{
    if(isCloudReady()&&!navigator.onLine)await queueBusinessOperation('customer-update',{clientId:makeId(),customerId:customer.id,name:cleanName});
    else if(isCloudReady())await apiRequest(`/api/v1/customers/${encodeURIComponent(customer.id)}`,{method:'PATCH',body:JSON.stringify({name:cleanName})});
    state.customers=state.customers.map(x=>x.id===customer.id?{...x,name:cleanName}:x);
    state.transactions=state.transactions.map(tx=>Core.fold(tx.customerName)===Core.fold(customer.name)?{...tx,customerName:cleanName}:tx);
    persist();if(isCloudReady()&&navigator.onLine)await refreshCloudLedger(false).catch(()=>{});renderAll();toast('Customer name updated or queued for sync.');
  }catch(error){toast(error.message,true);}
}

async function sendCustomerReminder(customer) {
  const confirmed=window.confirm(`Queue a WhatsApp udhaar reminder for ${customer.name}? This sends only to a number with recorded opt-in.`);
  if(!confirmed) return;
  try {
    await apiRequest(`/api/v1/customers/${customer.id}/reminders`,{method:'POST',body:JSON.stringify({})});
    toast('Reminder queued. Delivery status is available in the server reminder log.');
  } catch(error) { toast(error.message,true); }
}
async function createPaymentLink(customer) {
  if(!window.confirm(`Create a Razorpay payment link for ${customer.name}'s full outstanding balance?`)) return;
  try {
    const response=await apiRequest('/api/v1/payment-links',{method:'POST',body:JSON.stringify({customerId:customer.id})});
    const url=response.paymentLink.short_url;
    let copied=false;
    try { await navigator.clipboard.writeText(url); copied=true; } catch {}
    toast(copied ? 'Payment link created and copied. Paste it into your customer chat.' : 'Payment link created. Copy it from the prompt to share.');
    if(!copied) window.prompt('Copy this Razorpay payment link',url);
  } catch(error) { toast(error.message,true); }
}
function printLocalLedgerReceipt(transaction) {
  const receiptWindow=window.open('','_blank','width=420,height=620');if(!receiptWindow){toast('Allow pop-ups to print the receipt.',true);return;}
  const doc=receiptWindow.document;doc.title='DukaanSaathi ledger receipt';const style=doc.createElement('style');style.textContent='body{font:14px Arial,sans-serif;color:#17251f;padding:20px;max-width:340px;margin:auto}h1{font-size:20px}.muted{color:#66736b}.amount{font-size:26px;font-weight:bold;margin:22px 0}.rule{border-top:1px dashed #8c9990;margin:14px 0}@media print{body{padding:4px}}';doc.head.replaceChildren(style);doc.body.replaceChildren();
  const add=(tag,text,className='')=>{const el=doc.createElement(tag);el.textContent=String(text??'');if(className)el.className=className;doc.body.appendChild(el);return el;};
  add('h1',shopProfile?.name||state.shopName||'DukaanSaathi shop');add('div',`Receipt · ${transaction.type==='credit'?'Udhaar':transaction.type==='payment'?'Payment received':'Sale'}`,'muted');add('div',new Date(transaction.createdAt||Date.now()).toLocaleString('en-IN'),'muted');if(transaction.customerName)add('div',`Customer: ${transaction.customerName}`);add('div',Core.money(transaction.amount),'amount');add('div',transaction.paymentMethod||'Cash');if(transaction.note)add('div',transaction.note,'muted');add('div','');add('div','This is a local demo receipt, not a GST invoice.','muted');add('div','Thank you for your business.','rule');receiptWindow.focus();receiptWindow.print();
}

async function createReceipt(transaction) {
  const printWindow=window.open('about:blank','_blank');
  if(!printWindow) { toast('Allow pop-ups to print the receipt.',true); return; }
  try {
    const response=await apiRequest(`/api/v1/transactions/${transaction.id}/receipt`,{method:'POST',body:'{}'});
    const receipt=response.receipt;
    printWindow.document.open();
    printWindow.document.write('<!doctype html><html><head><title>DukaanSaathi Receipt</title><meta name="viewport" content="width=device-width,initial-scale=1"><style>body{font:16px system-ui,sans-serif;max-width:560px;margin:40px auto;padding:24px;color:#17231d}h1{margin-bottom:4px}.muted{color:#617068}.amount{font-size:28px;font-weight:700;margin:24px 0}.line{border-top:1px solid #ddd;margin:20px 0}button{padding:10px 18px}@media print{button{display:none}}</style></head><body><main id="receipt"></main><button id="printReceipt" type="button">Print receipt</button></body></html>');
    printWindow.document.close();
    const root=printWindow.document.getElementById('receipt');
    printWindow.document.getElementById('printReceipt').addEventListener('click',()=>printWindow.print());
    const add=(tag,text,cls='')=>{const node=printWindow.document.createElement(tag);node.textContent=String(text??'');if(cls)node.className=cls;root.appendChild(node);return node;};
    add('h1',receipt.shop_name); add('div',`Receipt ${receipt.receiptNo}`,'muted');
    add('div',new Date(receipt.receiptCreatedAt).toLocaleString('en-IN'),'muted'); add('div',receipt.customer_name || 'Walk-in sale');
    add('div',Core.money(Number(receipt.amount)),'amount');
    add('div',`${receipt.entry_type==='credit'?'Udhaar':receipt.entry_type==='payment'?'Payment received':'Sale'} · ${receipt.payment_method}`);
    add('div',receipt.note || 'Ledger receipt','muted'); add('div','Thank you for your business.','line');
    printWindow.focus();
  } catch(error) { printWindow.close(); toast(error.message,true); }
}


function money(value) { return `₹${Number(value || 0).toLocaleString('en-IN',{minimumFractionDigits:2,maximumFractionDigits:2})}`; }
function downloadFile(content, filename, mime) {
  const blob=new Blob([content],{type:mime}); const url=URL.createObjectURL(blob);
  const link=document.createElement('a');link.href=url;link.download=filename;document.body.appendChild(link);link.click();link.remove();URL.revokeObjectURL(url);
}
function fillSelect(selectId, products) {
  const select=$(selectId); if(!select)return;
  const prior=select.value; select.replaceChildren();
  const placeholder=document.createElement('option');placeholder.value='';placeholder.textContent=products.length?'Choose product':'No products yet';select.appendChild(placeholder);
  products.forEach(p=>{const option=document.createElement('option');option.value=p.id;option.textContent=`${p.name} · ${money(p.sellPrice)} · ${p.stockQty} ${p.unit}`;select.appendChild(option);});
  if(products.some(p=>p.id===prior))select.value=prior;
}
function renderOperations() {
  if(!$('posProductSelect'))return;
  const products=(opsData.products||[]).filter(p=>p.is_active!==false);
  fillSelect('posProductSelect',products);fillSelect('purchaseProduct',products);
  const productRows=$('inventoryRows');productRows.replaceChildren();
  if(!products.length){const tr=document.createElement('tr');const td=addTextElement(tr,'td','','No products yet. Add your first product above.');td.colSpan=7;productRows.appendChild(tr);}
  products.forEach(p=>{
    const tr=document.createElement('tr');
    addTextElement(tr,'td','',p.name);addTextElement(tr,'td','',p.sku||'—');
    addTextElement(tr,'td',p.stockQty<=p.reorderLevel?'status-low':'',`${p.stockQty} ${p.unit}`);
    addTextElement(tr,'td','',money(p.costPrice));addTextElement(tr,'td','',money(p.sellPrice));addTextElement(tr,'td','',`${p.reorderLevel} ${p.unit}`);
    const action=addTextElement(tr,'td','','');
    const edit=document.createElement('button');edit.type='button';edit.textContent='Edit';edit.dataset.editProduct=p.id;action.appendChild(edit);
    for(const [direction,label] of [['in','+1'],['out','−1']]){const button=document.createElement('button');button.type='button';button.dataset.stockProduct=p.id;button.dataset.stockDirection=direction;button.textContent=label;button.title=direction==='in'?'Add one unit':'Remove one unit';action.appendChild(button);}const archive=document.createElement('button');archive.type='button';archive.dataset.archiveProduct=p.id;archive.textContent='Archive';archive.title='Archive product from active catalogue';action.appendChild(archive);
    productRows.appendChild(tr);
  });
  const low=products.filter(p=>p.stockQty<=p.reorderLevel);
  setText('opsProductCount',products.length);setText('opsLowStockCount',low.length);setText('opsStockUnits',products.reduce((sum,p)=>sum+p.stockQty,0).toLocaleString('en-IN'));
  renderPosCart();renderSalesRows();renderReport();renderHistoryTables();renderDashboardOps();renderActivityEntries();
}
function renderHistoryTables() {
  const purchases=$('purchaseHistoryRows');if(purchases){purchases.replaceChildren();(opsData.purchases||[]).slice(0,100).forEach(item=>{const tr=document.createElement('tr');addTextElement(tr,'td','',new Date(item.created_at).toLocaleDateString('en-IN'));addTextElement(tr,'td','',item.supplier||'—');addTextElement(tr,'td','',(item.items||[]).map(line=>`${line.productName} × ${line.quantity}`).join(', '));addTextElement(tr,'td','',money(item.totalCost));purchases.appendChild(tr);});if(!purchases.children.length){const tr=document.createElement('tr');const td=addTextElement(tr,'td','','No purchases recorded.');td.colSpan=4;purchases.appendChild(tr);}}
  const expenses=$('expenseHistoryRows');if(expenses){expenses.replaceChildren();(opsData.expenses||[]).slice(0,100).forEach(item=>{const tr=document.createElement('tr');addTextElement(tr,'td','',new Date(item.created_at).toLocaleDateString('en-IN'));addTextElement(tr,'td','',item.category);addTextElement(tr,'td','',item.vendor||'—');addTextElement(tr,'td','',money(item.amount));expenses.appendChild(tr);});if(!expenses.children.length){const tr=document.createElement('tr');const td=addTextElement(tr,'td','','No expenses recorded.');td.colSpan=4;expenses.appendChild(tr);}}
}
function renderDashboardOps() {
  const followups=$('dashboardFollowups');if(followups){followups.replaceChildren();const owing=customersWithBalance().filter(c=>c.balance>0).slice(0,5);owing.forEach(c=>{const row=document.createElement('div');row.className='ops-list-row';addTextElement(row,'span','',c.name);addTextElement(row,'strong','',money(c.balance));followups.appendChild(row);});if(!owing.length)addTextElement(followups,'p','','No outstanding customer balances.');}
  const low=$('dashboardLowStock');if(low){low.replaceChildren();const items=(opsData.products||[]).filter(p=>p.is_active!==false&&p.stockQty<=p.reorderLevel).slice(0,5);items.forEach(p=>{const row=document.createElement('div');row.className='ops-list-row';addTextElement(row,'span','',p.name);addTextElement(row,'strong','status-low',`${p.stockQty} ${p.unit}`);low.appendChild(row);});if(!items.length)addTextElement(low,'p','','No products need restocking.');}
  setText('followupCount',customersWithBalance().filter(c=>c.balance>0).length);setText('lowStockBadge',(opsData.products||[]).filter(p=>p.stockQty<=p.reorderLevel).length);
}
async function loadShopProfile() {
  if(!isCloudReady()||!navigator.onLine)return;
  try{const response=await apiRequest('/api/v1/shop-profile');shopProfile=response.profile;await putMeta(`profile:${activeShopId}`,shopProfile).catch(()=>{});populateShopProfile();}catch(error){console.warn('Shop profile could not be loaded:',error.message);}
}
function populateShopProfile(){if(!shopProfile&&!isCloudReady()){try{shopProfile=JSON.parse(localStorage.getItem('dukaansaathi.profile.demo')||'null');}catch{}}if(!shopProfile)return;setText('profileShopName',shopProfile.name);$('profileShopName').value=shopProfile.name||'';$('profileOwnerName').value=shopProfile.ownerName||'';$('profilePhone').value=shopProfile.phone||'';$('profileAddress').value=shopProfile.address||'';$('profileGstin').value=shopProfile.gstin||'';setText('profileRoleNote',shops.find(x=>x.id===activeShopId)?.role==='owner'?'You are the shop owner and can edit the profile.':'Only the shop owner can edit the profile.');}
async function saveShopProfile(event){event.preventDefault();const payload={name:$('profileShopName').value.trim(),ownerName:$('profileOwnerName').value.trim(),phone:$('profilePhone').value.trim(),address:$('profileAddress').value.trim(),gstin:$('profileGstin').value.trim().toUpperCase()};try{if(!isCloudReady()){shopProfile={...payload,owner_name:payload.ownerName,business_phone:payload.phone};state.shopName=payload.name;persist();localStorage.setItem('dukaansaathi.profile.demo',JSON.stringify(shopProfile));}else if(!navigator.onLine){await queueBusinessOperation('shop-profile-update',{clientId:makeId(),...payload});persist();}else{const response=await apiRequest('/api/v1/shop-profile',{method:'PATCH',body:JSON.stringify(payload)});shopProfile=response.profile;state.shopName=response.profile.name;persist();}renderAll();populateShopProfile();toast(isCloudReady()&&!navigator.onLine?'Shop profile saved locally and queued for sync.':'Shop profile saved.');}catch(error){toast(error.message,true);}}
async function createCustomer(event){event.preventDefault();const payload={clientId:makeId(),name:$('newCustomerName').value.trim(),phone:$('newCustomerPhone').value.trim(),whatsappOptIn:$('newCustomerOptIn').checked};try{if(!isCloudReady()){if(payload.whatsappOptIn||payload.phone)throw new Error('Save phone numbers and WhatsApp consent only in a signed-in encrypted shop workspace.');if(state.customers.some(c=>Core.fold(c.name)===Core.fold(payload.name)))throw new Error('That customer already exists.');state.customers.push({id:payload.clientId,name:payload.name,phone:'',createdAt:new Date().toISOString()});persist();renderAll();}else if(!navigator.onLine){if(payload.whatsappOptIn||payload.phone)throw new Error('Phone numbers and WhatsApp consent need a secure online save. You can add the customer name offline.');await queueBusinessOperation('customer-create',{clientId:payload.clientId,name:payload.name});persist();}else{await apiRequest('/api/v1/customers',{method:'POST',body:JSON.stringify(payload)});await refreshCloudLedger(false);}event.target.reset();toast('Customer added to the shop ledger.');}catch(error){toast(error.message,true);}}
async function archiveProduct(productId){const product=opsData.products.find(p=>p.id===productId);if(!product)return;if(!window.confirm(`Archive ${product.name}? It will disappear from the active catalogue and POS but historical bills remain.`))return;try{if(!isCloudReady()){product.is_active=false;persistDemoOperations();}else if(navigator.onLine)await apiRequest(`/api/v1/products/${encodeURIComponent(productId)}/archive`,{method:'POST',body:'{}'});else await queueBusinessOperation('product-archive',{clientId:makeId(),productId});await refreshOperations();toast('Product archived; historical records are preserved.');}catch(error){toast(error.message,true);}}
async function renameProduct(productId){const product=opsData.products.find(p=>p.id===productId);if(!product)return;const name=window.prompt('Product name',product.name);if(name===null)return;const sku=window.prompt('SKU / barcode',product.sku||'');if(sku===null)return;const sellPrice=Number(window.prompt('Selling price (₹)',String(product.sellPrice)));const costPrice=Number(window.prompt('Purchase cost (₹)',String(product.costPrice)));const reorderLevel=Number(window.prompt('Low-stock alert quantity',String(product.reorderLevel)));if(!name.trim()||![sellPrice,costPrice,reorderLevel].every(Number.isFinite)||sellPrice<0||costPrice<0||reorderLevel<0){toast('Product changes were not valid.',true);return;}try{const patch={name:name.trim(),sku,sellPrice,costPrice,reorderLevel};if(!isCloudReady()){Object.assign(product,{name:patch.name,sku:patch.sku,sellPrice,costPrice:costPrice,reorderLevel});persistDemoOperations();}else if(navigator.onLine)await apiRequest(`/api/v1/products/${productId}`,{method:'PATCH',body:JSON.stringify(patch)});else await queueBusinessOperation('product-update',{...patch,productId,clientId:makeId()});await refreshOperations();toast('Product updated.');}catch(error){toast(error.message,true);}}

async function refreshOperations() {
  if(!isCloudReady()){opsData=loadDemoOperations();reportData=computeLocalReport();renderOperations();return;}
  if(!navigator.onLine)return loadOfflineOperations();
  const [opsResponse,reportResponse]=await Promise.all([
    apiRequest('/api/v1/operations'),apiRequest(`/api/v1/reports?period=${encodeURIComponent($('reportPeriod')?.value||'7d')}`)
  ]);
  opsData=opsResponse.operations||{products:[],expenses:[],purchases:[],sales:[],movements:[]};reportData=reportResponse.report||null;
  await putMeta(`ops:${activeShopId}`,opsData).catch(()=>{});await putMeta(`report:${activeShopId}`,reportData).catch(()=>{});
  renderOperations();
}
function applyQueuedBusinessOperation(item) {
  const p=item.payload||{}, id=item.clientId, created_at=new Date(item.queuedAt||Date.now()).toISOString();
  const addMovement=(product,type,quantity,unitCost,note,movementId=id)=>{if(!(opsData.movements||[]).some(x=>x.id===movementId))opsData.movements.unshift({id:movementId,movement_type:type,quantity,unitCost,productName:product.name,note,created_at});};
  if(item.kind==='shop-profile-update') {
    shopProfile={...p};state.shopName=p.name||state.shopName;
  } else if(item.kind==='customer-create') {
    if(!state.customers.some(x=>x.id===id||Core.fold(x.name)===Core.fold(p.name)))state.customers.push({id,name:p.name,phone:'',createdAt});
  } else if(item.kind==='customer-update') {
    const customer=state.customers.find(x=>x.id===p.customerId);if(customer){const oldName=customer.name;customer.name=p.name;state.transactions=state.transactions.map(tx=>Core.fold(tx.customerName)===Core.fold(oldName)?{...tx,customerName:p.name}:tx);}
  } else if(item.kind==='product-create') {
    if(!(opsData.products||[]).some(x=>x.id===id)){const product={id,...p,stockQty:Number(p.openingStock||0),created_at,is_active:true};opsData.products.push(product);if(product.stockQty>0)addMovement(product,'opening',product.stockQty,product.costPrice,'Opening stock');}
  } else if(item.kind==='product-update') {
    const product=opsData.products.find(x=>x.id===p.productId);if(product)Object.assign(product,{name:p.name,sku:p.sku,costPrice:p.costPrice,sellPrice:p.sellPrice,reorderLevel:p.reorderLevel});
  } else if(item.kind==='product-archive') {
    const product=opsData.products.find(x=>x.id===p.productId);if(product)product.is_active=false;
  } else if(item.kind==='stock-adjustment') {
    const product=opsData.products.find(x=>x.id===p.productId||Core.fold(x.name)===Core.fold(p.productName||''));if(!product)throw new Error('The queued stock adjustment references a product that is not in the cached catalogue.');
    if(!(opsData.movements||[]).some(x=>x.id===id)){const change=p.direction==='in'?Number(p.quantity):-Number(p.quantity);if(product.stockQty+change<0)throw new Error(`The queued adjustment would make ${product.name} stock negative.`);product.stockQty+=change;addMovement(product,p.direction==='in'?'adjustment-in':'adjustment-out',Number(p.quantity),product.costPrice,p.note||'Offline stock adjustment');}
  } else if(item.kind==='expense') {
    if(!(opsData.expenses||[]).some(x=>x.id===id))opsData.expenses.unshift({id,...p,paymentMethod:p.paymentMethod||'Cash',created_at});
  } else if(item.kind==='purchase') {
    if(!(opsData.purchases||[]).some(x=>x.id===id)){
      const lines=(p.items||[]).map(line=>{const product=opsData.products.find(x=>x.id===line.productId);if(!product)throw new Error('A queued purchase references a product not present in the offline catalogue.');const total=Number(line.quantity)*Number(line.unitCost);product.stockQty+=Number(line.quantity);product.costPrice=Number(line.unitCost);addMovement(product,'purchase',Number(line.quantity),Number(line.unitCost),p.note||'Offline supplier purchase');return {productName:product.name,quantity:Number(line.quantity),unitCost:Number(line.unitCost),lineTotal:total};});
      opsData.purchases.unshift({id,supplier:p.supplier||'',note:p.note||'',items:lines,totalCost:lines.reduce((n,x)=>n+x.lineTotal,0),created_at});
    }
  } else if(item.kind==='pos-sale') {
    if(!(opsData.sales||[]).some(x=>x.id===id)){
      const lines=(p.items||[]).map(line=>{const product=opsData.products.find(x=>x.id===line.productId);if(!product)throw new Error('A queued POS bill references a product not present in the offline catalogue.');if(Number(product.stockQty)<Number(line.quantity))throw new Error(`Not enough cached stock for ${product.name}.`);return {product,quantity:Number(line.quantity),unitPrice:Number(product.sellPrice),unitCost:Number(product.costPrice),lineTotal:Math.round(Number(product.sellPrice)*Number(line.quantity)*100)/100};});
      const subtotal=lines.reduce((n,x)=>n+x.lineTotal,0),discount=Number(p.discount||0),total=Math.round((subtotal-discount)*100)/100,paid=Number(p.amountPaid||0),due=Math.round((total-paid)*100)/100;
      if(discount>subtotal||total<=0||paid>total||due>0&&!p.customerName)throw new Error('The queued POS bill has invalid discount, payment or customer details.');
      lines.forEach(line=>{line.product.stockQty-=line.quantity;addMovement(line.product,'sale',line.quantity,line.unitCost,`Offline POS ${id.slice(0,8)}`,`${id}:${line.product.id}`);});
      const sale={id,billNo:`DS-OFFLINE-${id.slice(0,8).toUpperCase()}`,customerName:p.customerName||'Walk-in',subtotal,discount,total,amountPaid:paid,balanceDue:due,paymentMethod:p.paymentMethod||'Cash',status:due===0?'paid':paid===0?'credit':'partial',items:lines.map(x=>({name:x.product.name,productName:x.product.name,quantity:x.quantity,unitPrice:x.unitPrice,unitCost:x.unitCost,lineTotal:x.lineTotal})),created_at};
      opsData.sales.unshift(sale);
      const saleTx={id,type:'sale',amount:total,customerName:p.customerName||'',note:`POS bill ${sale.billNo}`,paymentMethod:sale.paymentMethod,date:localDate(),createdAt:created_at};
      if(!state.transactions.some(x=>x.id===saleTx.id))state.transactions.push(saleTx);
      if(p.customerName&&!state.customers.some(x=>Core.fold(x.name)===Core.fold(p.customerName)))state.customers.push({id:makeId(),name:p.customerName,phone:'',createdAt:created_at});
      if(due>0){const creditId=`${id}:credit`;if(!state.transactions.some(x=>x.id===creditId))state.transactions.push({id:creditId,type:'credit',amount:due,customerName:p.customerName,note:`POS balance due ${sale.billNo}`,paymentMethod:'Other',date:localDate(),createdAt:created_at});}
    }
  }
}
async function loadOfflineOperations() {
  if(!activeShopId){opsData=loadDemoOperations();reportData=computeLocalReport();renderOperations();return;}
  opsData=await getMeta(`ops:${activeShopId}`).catch(()=>null)||{products:[],expenses:[],purchases:[],sales:[],movements:[]};
  const pending=(await getOutbox().catch(()=>[])).filter(item=>item.shopId===activeShopId&&item.kind).sort((a,b)=>(a.queuedAt||0)-(b.queuedAt||0));
  for(const item of pending){try{applyQueuedBusinessOperation(item);}catch(error){console.warn('Could not preview queued business operation:',error.message);}}
  reportData=computeLocalReport();renderAll();
}
function renderPosCart() {
  const body=$('posCartRows');if(!body)return;body.replaceChildren();
  let subtotal=0;
  if(!posCart.length){const tr=document.createElement('tr');const td=addTextElement(tr,'td','','Your bill is empty.');td.colSpan=5;body.appendChild(tr);}
  posCart.forEach(line=>{
    const p=opsData.products.find(product=>product.id===line.productId);if(!p)return;
    const total=Math.round(p.sellPrice*line.quantity*100)/100;subtotal+=total;
    const tr=document.createElement('tr');addTextElement(tr,'td','',p.name);addTextElement(tr,'td','',line.quantity);addTextElement(tr,'td','',money(p.sellPrice));addTextElement(tr,'td','',money(total));
    const td=addTextElement(tr,'td','','');const remove=document.createElement('button');remove.type='button';remove.textContent='Remove';remove.dataset.posRemove=p.id;td.appendChild(remove);body.appendChild(tr);
  });
  const discount=Math.max(0,Number($('posDiscount')?.value||0));const total=Math.max(0,subtotal-discount);
  if(!posPaidManuallyEdited && $('posPaid')) $('posPaid').value=String(total.toFixed(2));
  const paid=Math.max(0,Number($('posPaid')?.value||0));
  setText('posSubtotal',money(subtotal));setText('posTotal',money(total));setText('posDue',money(Math.max(0,total-paid)));
  $('posCheckout').disabled=!posCart.length||total<=0||discount>subtotal||paid>total;
}
function renderSalesRows() {
  const body=$('posSalesRows');if(!body)return;body.replaceChildren();const sales=opsData.sales||[];setText('posSalesCount',`${sales.length} bills`);
  if(!sales.length){const tr=document.createElement('tr');const td=addTextElement(tr,'td','','No POS bills yet.');td.colSpan=7;body.appendChild(tr);return;}
  sales.slice(0,100).forEach(sale=>{const tr=document.createElement('tr');addTextElement(tr,'td','',sale.billNo||sale.bill_no);addTextElement(tr,'td','',new Date(sale.created_at).toLocaleDateString('en-IN'));addTextElement(tr,'td','',sale.customerName||'Walk-in');addTextElement(tr,'td','',sale.status);addTextElement(tr,'td','',money(sale.amountPaid));addTextElement(tr,'td','',money(sale.balanceDue));addTextElement(tr,'td','',money(sale.total));const td=addTextElement(tr,'td','','');const button=addTextElement(td,'button','receipt-mini','Print');button.type='button';button.dataset.printSale=sale.id;body.appendChild(tr);});
}
function renderReport() {
  if(!$('reportSales'))return;const r=reportData;
  setText('reportSales',money(r?.summary?.sales));setText('reportBills',`${r?.summary?.bills||0} bills · ${money(r?.summary?.collected)} collected`);
  setText('reportGrossProfit',money(r?.summary?.estimatedGrossProfit));setText('reportExpenses',money(r?.summary?.expenses));setText('reportNetProfit',`Estimated after expenses: ${money(r?.summary?.estimatedNetAfterExpenses)}`);
  const daily=$('reportDailyRows');daily.replaceChildren();(r?.daily||[]).forEach(row=>{const tr=document.createElement('tr');addTextElement(tr,'td','',new Date(`${row.day}T00:00:00`).toLocaleDateString('en-IN'));addTextElement(tr,'td','',row.bills);addTextElement(tr,'td','',money(row.sales));daily.appendChild(tr);});if(!daily.children.length){const tr=document.createElement('tr');const td=addTextElement(tr,'td','','No sales in this period.');td.colSpan=3;daily.appendChild(tr);}
  const top=$('reportTopRows');top.replaceChildren();(r?.topProducts||[]).forEach(row=>{const tr=document.createElement('tr');addTextElement(tr,'td','',row.name);addTextElement(tr,'td','',row.quantity);addTextElement(tr,'td','',money(row.revenue));top.appendChild(tr);});if(!top.children.length){const tr=document.createElement('tr');const td=addTextElement(tr,'td','','No product sales yet.');td.colSpan=3;top.appendChild(tr);}
  const low=$('reportLowStock');low.replaceChildren();(r?.lowStock||[]).forEach(item=>{const div=document.createElement('div');div.className='ops-list-row';addTextElement(div,'span','',item.name);addTextElement(div,'strong','status-low',`${item.stockQty} / ${item.reorderLevel}`);low.appendChild(div);});if(!low.children.length)addTextElement(low,'p','','No low-stock alerts.');
  const expenses=$('reportExpenseBreakdown');expenses.replaceChildren();(r?.expenseBreakdown||[]).forEach(item=>{const div=document.createElement('div');div.className='ops-list-row';addTextElement(div,'span','',item.category);addTextElement(div,'strong','',money(item.amount));expenses.appendChild(div);});if(!expenses.children.length)addTextElement(expenses,'p','','No expenses recorded.');
  const payments=$('reportPaymentMix');if(payments){payments.replaceChildren();(r?.paymentMix||[]).forEach(item=>{const div=document.createElement('div');div.className='ops-list-row';addTextElement(div,'span','',item.payment_method);addTextElement(div,'strong','',money(item.amount));payments.appendChild(div);});if(!payments.children.length)addTextElement(payments,'p','','No payment data recorded.');}
}
async function printPosReceipt(saleId) {
  if(!isCloudReady()||!navigator.onLine){toast('Connect to the shop to create and print a saved receipt.',true);return;}
  let receiptWindow=null;
  try {
    receiptWindow=window.open('','_blank','width=420,height=720');
    const response=await apiRequest(`/api/v1/pos/sales/${encodeURIComponent(saleId)}/receipt`,{method:'POST',body:'{}'});
    const r=response.receipt;
    if(!receiptWindow){toast('Receipt created. Allow pop-ups to print it.',true);return;}
    const doc=receiptWindow.document;doc.title=`Receipt ${r.receiptNo}`;
    const style=doc.createElement('style');style.textContent='body{font:13px Arial,sans-serif;color:#17251f;padding:18px;max-width:340px;margin:auto}h1{font-size:20px;margin:0 0 5px}p{margin:5px 0;line-height:1.35}.center{text-align:center}.rule{border-top:1px dashed #8c9990;margin:12px 0}table{width:100%;border-collapse:collapse}td{padding:6px 0;vertical-align:top}td:last-child{text-align:right;white-space:nowrap}.total{font-size:16px;font-weight:bold}@media print{body{padding:4px}}';
    doc.head.replaceChildren(style);doc.body.replaceChildren();
    const add=(tag,text,parent=doc.body,className='')=>{const el=doc.createElement(tag);el.textContent=String(text??'');if(className)el.className=className;parent.appendChild(el);return el;};
    const profile=r.shop_name||shopProfile?.name||state.shopName||'DukaanSaathi shop';add('h1',profile,doc.body,'center');
    if(r.owner_name)add('p',r.owner_name,doc.body,'center');if(r.address)add('p',r.address,doc.body,'center');if(r.business_phone)add('p',r.business_phone,doc.body,'center');if(r.gstin)add('p',`GSTIN: ${r.gstin}`,doc.body,'center');
    add('div','',doc.body,'rule');add('p',`Receipt: ${r.receiptNo}`);add('p',`Bill: ${r.bill_no}`);add('p',`Date: ${new Date(r.created_at).toLocaleString('en-IN')}`);if(r.customer_name)add('p',`Customer: ${r.customer_name}`);
    add('div','',doc.body,'rule');const table=doc.createElement('table');doc.body.appendChild(table);
    (r.items||[]).forEach(item=>{const row=doc.createElement('tr');add('td',`${item.name} × ${item.quantity}`,row);add('td',money(item.lineTotal),row);table.appendChild(row);});
    add('div','',doc.body,'rule');add('p',`Subtotal: ${money(r.subtotal)}`);if(Number(r.discount)>0)add('p',`Discount: − ${money(r.discount)}`);add('p',`Total: ${money(r.total)}`,doc.body,'total');add('p',`Received: ${money(r.amount_paid)}`);add('p',`Balance due: ${money(r.balance_due)}`);add('div','',doc.body,'rule');add('p','Thank you for shopping with us.',doc.body,'center');
    receiptWindow.focus();receiptWindow.print();toast(`Receipt ${r.receiptNo} prepared.`);
  } catch(error){receiptWindow?.close();toast(error.message,true);}
}

function printLocalPosReceipt(sale) {
  const receiptWindow=window.open('','_blank','width=420,height=720');
  if(!receiptWindow){toast('Allow pop-ups to print the receipt.',true);return;}
  const doc=receiptWindow.document;doc.title=`Receipt ${sale.billNo||'DukaanSaathi'}`;
  const style=doc.createElement('style');style.textContent='body{font:13px Arial,sans-serif;color:#17251f;padding:18px;max-width:340px;margin:auto}h1{font-size:20px;margin:0 0 5px}p{margin:5px 0;line-height:1.35}.center{text-align:center}.rule{border-top:1px dashed #8c9990;margin:12px 0}table{width:100%;border-collapse:collapse}td{padding:6px 0;vertical-align:top}td:last-child{text-align:right;white-space:nowrap}.total{font-size:16px;font-weight:bold}@media print{body{padding:4px}}';
  doc.head.replaceChildren(style);doc.body.replaceChildren();
  const add=(tag,text,parent=doc.body,className='')=>{const el=doc.createElement(tag);el.textContent=String(text??'');if(className)el.className=className;parent.appendChild(el);return el;};
  add('h1',shopProfile?.name||state.shopName||'DukaanSaathi shop',doc.body,'center');
  if(shopProfile?.ownerName)add('p',shopProfile.ownerName,doc.body,'center');if(shopProfile?.address)add('p',shopProfile.address,doc.body,'center');if(shopProfile?.phone)add('p',shopProfile.phone,doc.body,'center');if(shopProfile?.gstin)add('p',`GSTIN: ${shopProfile.gstin}`,doc.body,'center');
  add('div','',doc.body,'rule');add('p',`Bill: ${sale.billNo||sale.bill_no||'—'}`);add('p',`Date: ${new Date(sale.created_at||Date.now()).toLocaleString('en-IN')}`);add('p',`Customer: ${sale.customerName||'Walk-in'}`);add('div','',doc.body,'rule');
  const table=doc.createElement('table');doc.body.appendChild(table);(sale.items||[]).forEach(item=>{const row=doc.createElement('tr');add('td',`${item.productName||item.name} × ${item.quantity}`,row);add('td',money(item.lineTotal),row);table.appendChild(row);});
  add('div','',doc.body,'rule');add('p',`Subtotal: ${money(sale.subtotal)}`);if(Number(sale.discount)>0)add('p',`Discount: − ${money(sale.discount)}`);add('p',`Total: ${money(sale.total)}`,doc.body,'total');add('p',`Received: ${money(sale.amountPaid)}`);add('p',`Balance due: ${money(sale.balanceDue)}`);add('div','',doc.body,'rule');add('p','Thank you for shopping with us.',doc.body,'center');receiptWindow.focus();receiptWindow.print();
}

let barcodeStream=null;let barcodeScanActive=false;
async function stopBarcodeCamera(){barcodeScanActive=false;if(barcodeStream){barcodeStream.getTracks().forEach(track=>track.stop());barcodeStream=null;}const video=$('barcodeVideo');if(video){video.pause();video.srcObject=null;video.classList.add('hidden');}}
async function scanBarcodeCamera(){
  if(!('BarcodeDetector' in window)){toast('Camera barcode scanning is not supported in this browser. Use a USB/Bluetooth scanner in the SKU field; it works like a keyboard.');$('posSearch').focus();return;}
  if(!navigator.mediaDevices?.getUserMedia){toast('Camera access requires HTTPS and browser permission.',true);return;}
  try{
    const detector=new BarcodeDetector({formats:['ean_13','ean_8','upc_a','upc_e','code_128','code_39','qr_code']});
    barcodeStream=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:'environment'}},audio:false});
    const video=$('barcodeVideo');video.srcObject=barcodeStream;video.classList.remove('hidden');await video.play();barcodeScanActive=true;toast('Point the camera at the product barcode.');
    const detect=async()=>{if(!barcodeScanActive||!video.srcObject)return;try{const codes=await detector.detect(video);if(codes.length&&codes[0].rawValue){const value=codes[0].rawValue;await stopBarcodeCamera();$('posSearch').value=value;$('posSearch').dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true}));return;}}catch(error){console.debug('Barcode frame was not readable:',error.message);}if(barcodeScanActive)requestAnimationFrame(detect);};
    requestAnimationFrame(detect);
  }catch(error){await stopBarcodeCamera();toast(`Could not start barcode camera: ${error.message}. You can still use a keyboard-wedge scanner.`,true);}
}

async function queueBusinessOperation(kind,payload) {
  if(!isCloudReady())throw new Error('Sign in and select a shop workspace before saving business operations.');
  const item={kind,shopId:activeShopId,clientId:payload.clientId,payload,status:'queued',queuedAt:await nextOutboxSequence()};
  applyQueuedBusinessOperation(item);
  try{await putOutbox(item);}catch(error){await loadOfflineOperations().catch(()=>{});throw error;}
  reportData=computeLocalReport();renderAll();await scheduleBackgroundSync();
  if(navigator.onLine)syncOutbox().catch(error=>console.warn('Business operation sync pending:',error.message));
  updateSyncStatus(`Saved on this device · ${kind.replaceAll('-',' ')} queued for sync`);
}
async function checkoutPos() {
  if(!posCart.length)return;
  const payload={clientId:makeId(),customerName:$('posCustomer').value.trim(),discount:Number($('posDiscount').value||0),amountPaid:Number($('posPaid').value||0),paymentMethod:$('posPaymentMethod').value,items:posCart.map(line=>({productId:line.productId,quantity:line.quantity}))};
  try {
    if(!isCloudReady()){
      const lines=payload.items.map(line=>{const product=opsData.products.find(p=>p.id===line.productId);if(!product)throw new Error('A product was removed from the catalogue.');if(Number(product.stockQty)<line.quantity)throw new Error(`Not enough stock for ${product.name}.`);return {product,quantity:line.quantity,unitPrice:Number(product.sellPrice),unitCost:Number(product.costPrice),lineTotal:Math.round(Number(product.sellPrice)*line.quantity*100)/100};});
      const subtotal=Math.round(lines.reduce((n,x)=>n+x.lineTotal,0)*100)/100,total=Math.round((subtotal-payload.discount)*100)/100;if(payload.discount>subtotal||total<=0||payload.amountPaid>total)throw new Error('Check the bill discount and payment amount.');
      const due=Math.round((total-payload.amountPaid)*100)/100;if(due>0&&!payload.customerName)throw new Error('Add a customer name when the bill has an unpaid balance.');
      const id=makeId(),billNo=`DS-DEMO-${String(opsData.sales.length+1).padStart(4,'0')}`,createdAt=new Date().toISOString();
      lines.forEach(line=>{line.product.stockQty-=line.quantity;opsData.movements.unshift({id:makeId(),movement_type:'sale',quantity:line.quantity,unitCost:line.unitCost,productName:line.product.name,note:`POS ${billNo}`,created_at:createdAt});});
      const sale={id,billNo,customerName:payload.customerName||'Walk-in',subtotal,discount:payload.discount,total,amountPaid:payload.amountPaid,balanceDue:due,paymentMethod:payload.paymentMethod,status:due===0?'paid':payload.amountPaid===0?'credit':'partial',created_at:createdAt,items:lines.map(l=>({name:l.product.name,productName:l.product.name,quantity:l.quantity,unitPrice:l.unitPrice,unitCost:l.unitCost,lineTotal:l.lineTotal}))};
      opsData.sales.unshift(sale);
      if(payload.customerName){if(!state.customers.some(c=>Core.fold(c.name)===Core.fold(payload.customerName)))state.customers.push({id:makeId(),name:payload.customerName,phone:'',createdAt});state.transactions.push({id:makeId(),type:'sale',amount:total,customerName:payload.customerName,note:`POS bill ${billNo}`,paymentMethod:payload.paymentMethod,date:localDate(),createdAt});if(due>0)state.transactions.push({id:makeId(),type:'credit',amount:due,customerName:payload.customerName,note:`POS balance due ${billNo}`,paymentMethod:'Other',date:localDate(),createdAt});}
      else state.transactions.push({id:makeId(),type:'sale',amount:total,customerName:'',note:`POS bill ${billNo}`,paymentMethod:payload.paymentMethod,date:localDate(),createdAt});
      persist();persistDemoOperations();toast(`Bill ${billNo} saved. Print it from Sales history.`);
    } else if(navigator.onLine){const result=await apiRequest('/api/v1/pos/sales',{method:'POST',body:JSON.stringify(payload)});toast(`Bill ${result.sale.bill_no||result.sale.billNo} saved · ${money(result.sale.total)}`);await refreshCloudLedger(false);await refreshOperations();}
    else {await queueBusinessOperation('pos-sale',payload);toast('POS sale saved on this device and queued for sync.');}
    posCart=[];posPaidManuallyEdited=false;$('posCustomer').value='';$('posDiscount').value='0';$('posPaid').value='0';renderPosCart();await refreshOperations();
  }catch(error){toast(error.message,true);}
}

async function saveProduct(event) {
  event.preventDefault();
  const payload={clientId:makeId(),name:$('productName').value.trim(),sku:$('productSku').value.trim(),category:$('productCategory').value.trim()||'General',unit:$('productUnit').value,costPrice:Number($('productCost').value),sellPrice:Number($('productPrice').value),openingStock:Number($('productStock').value),reorderLevel:Number($('productReorder').value)};
  try{if(!isCloudReady()){const product={id:makeId(),...payload,stockQty:payload.openingStock,created_at:new Date().toISOString(),is_active:true};opsData.products.push(product);if(payload.openingStock>0)opsData.movements.push({id:makeId(),movement_type:'opening',quantity:payload.openingStock,unitCost:payload.costPrice,productName:product.name,note:'Opening stock',created_at:product.created_at});persistDemoOperations();}else if(navigator.onLine)await apiRequest('/api/v1/products',{method:'POST',body:JSON.stringify(payload)});else await queueBusinessOperation('product-create',payload);event.target.reset();$('productCategory').value='General';$('productStock').value='0';$('productReorder').value='0';await refreshOperations();toast('Product saved to the catalogue.');}catch(error){toast(error.message,true);}
}
async function savePurchase(event) {
  event.preventDefault();const productId=$('purchaseProduct').value;const payload={clientId:makeId(),supplier:$('purchaseSupplier').value.trim(),note:$('purchaseNote').value.trim(),items:[{productId,quantity:Number($('purchaseQuantity').value),unitCost:Number($('purchaseCost').value)}]};
  try{if(!productId)throw new Error('Choose a product first.');if(!isCloudReady()){const product=opsData.products.find(p=>p.id===productId);if(!product)throw new Error('Product not found.');const total=payload.items.reduce((n,x)=>n+x.quantity*x.unitCost,0);product.stockQty=Number(product.stockQty)+payload.items[0].quantity;product.costPrice=payload.items[0].unitCost;opsData.purchases.unshift({id:makeId(),supplier:payload.supplier,totalCost:total,note:payload.note,created_at:new Date().toISOString(),items:[{productName:product.name,quantity:payload.items[0].quantity,unitCost:payload.items[0].unitCost,lineTotal:total}]});opsData.movements.unshift({id:makeId(),movement_type:'purchase',quantity:payload.items[0].quantity,unitCost:payload.items[0].unitCost,productName:product.name,note:payload.note||'Supplier purchase',created_at:new Date().toISOString()});persistDemoOperations();}else if(navigator.onLine)await apiRequest('/api/v1/purchases',{method:'POST',body:JSON.stringify(payload)});else await queueBusinessOperation('purchase',payload);event.target.reset();await refreshOperations().catch(()=>{});toast('Purchase recorded; stock updated or queued for sync.');}catch(error){toast(error.message,true);}
}
async function saveExpense(event) {
  event.preventDefault();const payload={clientId:makeId(),category:$('expenseCategory').value.trim(),amount:Number($('expenseAmount').value),vendor:$('expenseVendor').value.trim(),note:$('expenseNote').value.trim(),paymentMethod:$('expenseMethod').value};
  try{if(!isCloudReady()){opsData.expenses.unshift({id:makeId(),...payload,created_at:new Date().toISOString()});persistDemoOperations();}else if(navigator.onLine)await apiRequest('/api/v1/expenses',{method:'POST',body:JSON.stringify(payload)});else await queueBusinessOperation('expense',payload);event.target.reset();await refreshOperations().catch(()=>{});toast('Expense recorded or queued for sync.');}catch(error){toast(error.message,true);}
}
async function adjustInventory(productId,direction) {
  const product=opsData.products.find(p=>p.id===productId);if(!product)return;
  const raw=window.prompt(`How many ${product.unit} to ${direction==='in'?'add':'remove'} for ${product.name}?`,'1');if(raw===null)return;
  const quantity=Number(raw);if(!Number.isFinite(quantity)||quantity<=0){toast('Enter a quantity greater than zero.',true);return;}
  const payload={clientId:makeId(),productId,direction,quantity,note:'Manual stock adjustment'};
  try{if(!isCloudReady()){const change=direction==='in'?quantity:-quantity;if(product.stockQty+change<0)throw new Error('Stock cannot fall below zero.');product.stockQty+=change;opsData.movements.unshift({id:makeId(),movement_type:direction==='in'?'adjustment-in':'adjustment-out',quantity,unitCost:product.costPrice,productName:product.name,note:'Manual stock adjustment',created_at:new Date().toISOString()});persistDemoOperations();}else if(!navigator.onLine)await queueBusinessOperation('stock-adjustment',payload);else await apiRequest('/api/v1/inventory/adjustments',{method:'POST',body:JSON.stringify(payload)});await refreshOperations().catch(()=>{});toast('Stock adjustment saved or queued.');}catch(error){toast(error.message,true);}
}
function exportBusinessJson() {
  const exportData={format:'dukaansaathi-business-backup',version:1,exportedAt:new Date().toISOString(),shopId:activeShopId,shopName:state.shopName,profile:shopProfile,ledger:state,operations:opsData,report:reportData};
  downloadFile(JSON.stringify(exportData,null,2),`dukaansaathi-backup-${localDate()}.json`,'application/json');
}
function exportBusinessCsv() {
  const columns=['recordType','date','reference','nameOrCategory','quantity','amount','paid','balance','paymentMethod','note'];
  const escape=value=>`"${String(value??'').replaceAll('"','""')}"`;
  const rows=[columns.join(',')];
  (state.transactions||[]).forEach(t=>rows.push(['ledger',t.createdAt||t.date,t.id,t.customerName,t.amount,t.amount,'','',t.paymentMethod,t.note].map(escape).join(',')));
  (opsData.sales||[]).forEach(s=>rows.push(['pos-sale',s.created_at,s.billNo||s.bill_no,s.customerName,s.items?.length,s.total,s.amountPaid,s.balanceDue,s.paymentMethod,s.status].map(escape).join(',')));
  (opsData.expenses||[]).forEach(e=>rows.push(['expense',e.created_at,e.id,e.category,'',e.amount,'','',e.paymentMethod,e.vendor+' '+e.note].map(escape).join(',')));
  (opsData.purchases||[]).forEach(p=>rows.push(['purchase',p.created_at,p.id,p.supplier,(p.items||[]).reduce((n,x)=>n+Number(x.quantity),0),p.totalCost,'','','',p.note].map(escape).join(',')));
  (opsData.movements||[]).forEach(m=>rows.push(['stock-'+m.movement_type,m.created_at,m.id,m.productName,m.quantity,m.unitCost,'','','',m.note].map(escape).join(',')));
  (opsData.products||[]).forEach(p=>rows.push(['product',p.created_at,p.sku,p.name,p.stockQty,p.sellPrice,'','','',p.category].map(escape).join(',')));
  downloadFile(rows.join('\r\n'),`dukaansaathi-full-export-${localDate()}.csv`,'text/csv;charset=utf-8');
}
async function importBusinessJson(event) {
  const file=event.target.files?.[0];if(!file)return;
  try{const backup=JSON.parse(await file.text());if(backup?.format!=='dukaansaathi-business-backup'||backup.version!==1||!validState(backup.ledger))throw new Error('This is not a supported DukaanSaathi backup.');
    if(isCloudReady())throw new Error('Cloud restore is intentionally disabled in this release. Restore into a new staging shop only through a reviewed migration; importing over a live ledger could duplicate financial entries.');
    if(!window.confirm(`Restore ${backup.ledger.transactions.length} ledger entries and ${backup.ledger.customers.length} customers into this browser? This replaces the local demo data.`))return;
    state=backup.ledger;state.shopName=String(backup.shopName||state.shopName||'Restored shop').slice(0,100);persist();opsData=backup.operations||{products:[],expenses:[],purchases:[],sales:[],movements:[]};shopProfile=backup.profile||null;persistDemoOperations();if(shopProfile)localStorage.setItem('dukaansaathi.profile.demo',JSON.stringify(shopProfile));reportData=computeLocalReport();renderAll();toast('Local backup restored.');
  }catch(error){toast(error.message||'Backup file could not be restored.',true);}finally{event.target.value='';}
}


function resetDemo() { if (isCloudReady()) { toast('Cloud ledger data cannot be reset from this demo control.',true); return; } state=seedState(); opsData=seedOperationsData(); shopProfile=null; localStorage.removeItem('dukaansaathi.profile.demo'); persistDemoOperations();selectedCustomer=''; persist(); pendingIntent=null; currentAnswer=''; $('reviewPanel').classList.add('hidden'); $('answerPanel').classList.add('hidden'); $('commandInput').value=''; renderAll(); showView('voice'); toast('Sample ledger restored.'); }

$('understandBtn').addEventListener('click',()=>processCommand());
$('commandInput').addEventListener('keydown',event=>{if(event.key==='Enter')processCommand();});
$('micBtn').addEventListener('click',startVoice);
$('confirmEntry').addEventListener('click',confirmEntry);
$('cancelReview').addEventListener('click',hideReview);
$('editEntry').addEventListener('click',()=>{hideReview();$('commandInput').focus();});
$('speakAnswer').addEventListener('click',()=>speak(currentAnswer));$('speakShopSummary').addEventListener('click',speakShopSummary);
$('exportBtn').addEventListener('click',downloadBackup);
$('resetDemoBtn').addEventListener('click',()=>$('resetModal').classList.remove('hidden'));
$('keepData').addEventListener('click',()=>$('resetModal').classList.add('hidden'));
$('confirmReset').addEventListener('click',()=>{$('resetModal').classList.add('hidden');resetDemo();});
$('menuBtn').addEventListener('click',()=>$('sidebar').classList.toggle('open'));
document.querySelectorAll('[data-view]').forEach(button=>button.addEventListener('click',()=>showView(button.dataset.view)));
document.querySelectorAll('[data-open]').forEach(button=>button.addEventListener('click',()=>showView(button.dataset.open)));
document.querySelectorAll('[data-command]').forEach(button=>button.addEventListener('click',()=>{if(button.dataset.lang)$('voiceLanguage').value=button.dataset.lang;$('commandInput').value=button.dataset.command;processCommand(button.dataset.command);}));

$('posAddItem').addEventListener('click',()=>{const id=$('posProductSelect').value;const quantity=Number($('posQuantity').value);const product=opsData.products.find(p=>p.id===id);if(!product||!Number.isFinite(quantity)||quantity<=0){toast('Choose a product and enter a valid quantity.',true);return;}const existing=posCart.find(line=>line.productId===id);const next=(existing?.quantity||0)+quantity;if(next>product.stockQty){toast(`Only ${product.stockQty} ${product.unit} currently available.`,true);return;}if(existing)existing.quantity=next;else posCart.push({productId:id,quantity});renderPosCart();});
$('posCartRows').addEventListener('click',event=>{const button=event.target.closest('[data-pos-remove]');if(!button)return;posCart=posCart.filter(line=>line.productId!==button.dataset.posRemove);renderPosCart();});
$('posDiscount').addEventListener('input',()=>{if(!posPaidManuallyEdited)renderPosCart();else renderPosCart();});$('posPaid').addEventListener('input',()=>{posPaidManuallyEdited=true;renderPosCart();});$('posCheckout').addEventListener('click',checkoutPos);
$('posSalesRows').addEventListener('click',event=>{const button=event.target.closest('[data-print-sale]');if(!button)return;const sale=(opsData.sales||[]).find(x=>x.id===button.dataset.printSale);if(!sale)return;if(isCloudReady())printPosReceipt(sale.id);else printLocalPosReceipt(sale);});
$('posCameraScan').addEventListener('click',scanBarcodeCamera);window.addEventListener('pagehide',stopBarcodeCamera);
$('posSearch').addEventListener('keydown',event=>{if(event.key!=='Enter')return;event.preventDefault();const query=$('posSearch').value.trim().toLocaleLowerCase();const match=opsData.products.find(p=>p.sku&&p.sku.toLocaleLowerCase()===query)||opsData.products.find(p=>p.name.toLocaleLowerCase()===query)||opsData.products.filter(p=>p.name.toLocaleLowerCase().includes(query)||String(p.sku||'').toLowerCase().includes(query))[0];if(!match){toast('No product matched that name or barcode.',true);return;}$('posProductSelect').value=match.id;$('posAddItem').click();$('posSearch').value='';});
$('productForm').addEventListener('submit',saveProduct);$('purchaseForm').addEventListener('submit',savePurchase);$('expenseForm').addEventListener('submit',saveExpense);
$('inventoryRows').addEventListener('click',event=>{const edit=event.target.closest('[data-edit-product]');if(edit){renameProduct(edit.dataset.editProduct);return;}const archive=event.target.closest('[data-archive-product]');if(archive){archiveProduct(archive.dataset.archiveProduct);return;}const button=event.target.closest('[data-stock-product]');if(button)adjustInventory(button.dataset.stockProduct,button.dataset.stockDirection);});
$('inventorySearch').addEventListener('input',()=>{const query=$('inventorySearch').value.trim().toLocaleLowerCase();const rows=[...$('inventoryRows').children];rows.forEach(row=>row.hidden=query&&!row.textContent.toLocaleLowerCase().includes(query));});
$('reportPeriod').addEventListener('change',()=>refreshOperations().catch(error=>toast(error.message,true)));
$('exportBusinessJson').addEventListener('click',exportBusinessJson);$('exportBusinessCsv').addEventListener('click',exportBusinessCsv);$('importBusinessJson').addEventListener('change',importBusinessJson);
$('activitySearch').addEventListener('input',renderActivityEntries);$('activityFilter').addEventListener('change',renderActivityEntries);$('customerSearch').addEventListener('input',renderCustomers);$('customerForm').addEventListener('submit',createCustomer);$('shopProfileForm').addEventListener('submit',saveShopProfile);$('openAccountSettings').addEventListener('click',()=>$('accountMenu').open=true);

$('shopSelect').addEventListener('change',event=>{ if(event.target.value) selectShop(event.target.value); });
$('authForm').addEventListener('submit',async event=>{
  event.preventDefault();
  if(!supabase) return;
  $('signInBtn').disabled=true;
  try {
    const {error}=await supabase.auth.signInWithPassword({email:$('authEmail').value.trim(),password:$('authPassword').value});
    if(error) throw error;
    $('authMessage').textContent='Signed in. Loading your shop workspaces…';
  } catch(error) { toast(error.message || 'Sign-in failed.',true); }
  finally { $('signInBtn').disabled=false; }
});
$('signUpBtn').addEventListener('click',async()=>{
  if(!supabase) return;
  const email=$('authEmail').value.trim(), password=$('authPassword').value;
  if(!email || password.length<8) { toast('Enter an email and a password with at least 8 characters.',true); return; }
  try {
    const {data,error}=await supabase.auth.signUp({email,password});
    if(error) throw error;
    $('authMessage').textContent=data.session ? 'Account created. Loading your workspaces…' : 'Account created. Check your email to verify the account, then sign in.';
    toast('Account creation request submitted.');
  } catch(error) { toast(error.message || 'Account creation failed.',true); }
});
$('createShopForm').addEventListener('submit',async event=>{
  event.preventDefault();
  try {
    const response=await apiRequest('/api/v1/shops',{method:'POST',body:JSON.stringify({name:$('newShopName').value.trim()})});
    shops.push(response.shop); $('newShopName').value='';
    await refreshShops();
    await selectShop(response.shop.id);
    toast('Shop workspace created.');
  } catch(error) { toast(error.message,true); }
});
$('inviteForm').addEventListener('submit',async event=>{
  event.preventDefault();
  try {
    const response=await apiRequest('/api/v1/invites',{method:'POST',body:JSON.stringify({email:$('inviteEmail').value.trim(),role:$('inviteRole').value})});
    $('inviteResult').replaceChildren();
    const message=document.createElement('span'); message.textContent=`Invite expires ${new Date(response.invite.expires_at).toLocaleString('en-IN')}. `; $('inviteResult').appendChild(message);
    const link=document.createElement('a'); link.href=response.invite.url; link.textContent='Copy invite link'; link.target='_blank'; link.rel='noopener noreferrer'; $('inviteResult').appendChild(link);
    await navigator.clipboard?.writeText(response.invite.url).catch(()=>{});
    toast('Secure invite link created. Share it only with the invited email address.');
    $('inviteEmail').value='';
  } catch(error) { toast(error.message,true); }
});
$('signOutBtn').addEventListener('click',async()=>{
  if(supabase) { const {error}=await supabase.auth.signOut(); if(error) toast(error.message,true); }
});
window.addEventListener('online',()=>{ if(isCloudReady()) { syncOutbox(); refreshCloudLedger(false).catch(()=>{}); connectRealtime(); } });
navigator.serviceWorker?.addEventListener('message',event=>{ if(event.data?.type==='DUKAAN_OUTBOX_SYNCED' && event.data.shopId===activeShopId) refreshCloudLedger(false).catch(()=>{}); });
window.addEventListener('focus',()=>{ if(isCloudReady()) syncOutbox(); });
window.setInterval(()=>{ if(isCloudReady() && navigator.onLine) { syncOutbox(); refreshCloudLedger(false).catch(()=>{}); } },45_000);
renderAll();
hydrateFromIndexedDB();
if (!authConfigured) {
  $('authForm').classList.add('hidden'); $('workspacePane').classList.add('hidden');
  $('accountSummary').textContent='Demo mode';
  $('authMessage').textContent='Supabase Auth is not configured yet. This browser-only demo remains available.';
  updateSyncStatus('Local demo · not cloud-synced');
} else {
  supabase.auth.onAuthStateChange((_event,nextSession)=>{ queueMicrotask(()=>handleSession(nextSession)); });
  supabase.auth.getSession().then(({data})=>handleSession(data.session)).catch(error=>updateSyncStatus(`Authentication error · ${error.message}`,true));
}
if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
  window.addEventListener('load', () => navigator.serviceWorker.register('/service-worker.js').then(()=>scheduleBackgroundSync()).catch(error => console.warn('Offline app cache could not be enabled.', error)));
}

document.addEventListener('click', e => { const m = document.getElementById('accountMenu'); if (m && m.open && !m.contains(e.target)) m.open = false; });

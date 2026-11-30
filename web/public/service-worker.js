'use strict';
const CACHE_NAME = 'dukaansaathi-server-shell-v8';
const APP_SHELL = ['/', '/index.html', '/voice-core.js', '/manifest.webmanifest', '/icon.svg'];
const DB_NAME = 'dukaansaathi-vault';

self.addEventListener('install', event => {
  event.waitUntil(caches.open(CACHE_NAME).then(cache => cache.addAll(APP_SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', event => {
  event.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(key => key.startsWith('dukaansaathi-') && key !== CACHE_NAME).map(key => caches.delete(key)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', event => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin) return;
  // Never cache authenticated API responses, audio, or user data. Runtime config contains
  // only the public Supabase URL and anon key, so cache it network-first for offline boot.
  if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/healthz')) return;
  if (url.pathname === '/config.js') {
    event.respondWith(fetch(request).then(async response => {
      if (response.ok) await caches.open(CACHE_NAME).then(cache => cache.put(request, response.clone())).catch(() => {});
      return response;
    }).catch(() => caches.match(request)));
    return;
  }
  if (request.mode === 'navigate') {
    event.respondWith(fetch(request).then(async response => {
      if (response.ok) await caches.open(CACHE_NAME).then(cache => cache.put('./index.html', response.clone())).catch(() => {});
      return response;
    }).catch(() => caches.match('/index.html')));
    return;
  }
  event.respondWith(caches.match(request).then(cached => cached || fetch(request).then(async response => {
    if (response.ok && ['script','style','image','font','manifest','video'].includes(request.destination)) {
      await caches.open(CACHE_NAME).then(cache => cache.put(request, response.clone())).catch(() => {});
    }
    return response;
  })));
});

function openDb() {
  return new Promise((resolve,reject) => {
    const request=indexedDB.open(DB_NAME,2);
    request.onsuccess=()=>resolve(request.result);
    request.onerror=()=>reject(request.error || new Error('IndexedDB unavailable'));
  });
}
async function readStore(storeName, all=false, key) {
  const db=await openDb();
  return new Promise((resolve,reject)=>{
    const tx=db.transaction(storeName,'readonly');
    const request=all ? tx.objectStore(storeName).getAll() : tx.objectStore(storeName).get(key);
    request.onsuccess=()=>resolve(request.result);
    request.onerror=()=>reject(request.error);
    tx.oncomplete=()=>db.close();
  });
}
async function writeStore(storeName,key,value,remove=false) {
  const db=await openDb();
  return new Promise((resolve,reject)=>{
    const tx=db.transaction(storeName,'readwrite');
    if(remove) tx.objectStore(storeName).delete(key); else tx.objectStore(storeName).put(value,key);
    tx.oncomplete=()=>{db.close();resolve(true);};
    tx.onerror=()=>{db.close();reject(tx.error);};
  });
}
async function flushOutbox() {
  const session=await readStore('meta',false,'session');
  if(!session?.accessToken || !session?.shopId) return;
  if(session.expiresAt && session.expiresAt < Date.now()+30_000) throw new Error('Session expired; reopen the app to refresh authentication.');
  const items=(await readStore('outbox',true)).filter(item=>item.shopId===session.shopId && item.status!=='conflict').sort((a,b)=>(a.queuedAt||0)-(b.queuedAt||0));
  for(const item of items) {
    const key=`${item.shopId}:${item.clientId}`;
    const routes={'pos-sale':'/api/v1/pos/sales','expense':'/api/v1/expenses','purchase':'/api/v1/purchases','stock-adjustment':'/api/v1/inventory/adjustments','product-create':'/api/v1/products','product-update':`/api/v1/products/${item.payload.productId}`,'product-archive':`/api/v1/products/${item.payload.productId}/archive`,'customer-create':'/api/v1/customers','customer-update':`/api/v1/customers/${item.payload.customerId}`,'shop-profile-update':'/api/v1/shop-profile'};
    const route=item.kind?routes[item.kind]:'/api/v1/transactions';
    if(!route) { item.status='conflict'; item.lastError='Unknown queued operation type.'; await writeStore('outbox',key,item); continue; }
    const payload=item.kind?item.payload:{clientId:item.clientId,action:item.action,amount:Number(item.amount),customerName:item.customerName||'',paymentMethod:item.paymentMethod||'Cash',note:item.note||'',clientCreatedAt:item.clientCreatedAt};
    const response=await fetch(route,{
      method:['product-update','customer-update','shop-profile-update'].includes(item.kind)?'PATCH':'POST',
      headers:{'content-type':'application/json','authorization':`Bearer ${session.accessToken}`,'x-shop-id':session.shopId},
      body:JSON.stringify(['product-update','customer-update'].includes(item.kind)?Object.fromEntries(Object.entries(payload).filter(([k])=>!['productId','customerId','clientId'].includes(k))):payload)
    });
    if(response.ok) await writeStore('outbox',key,null,true);
    else if(response.status===409 || (response.status>=400 && response.status<500 && ![401,408,429].includes(response.status))) {
      item.status='conflict'; item.lastError=`Server rejected this queued entry (HTTP ${response.status}); review it in the app.`;
      await writeStore('outbox',key,item);
    } else throw new Error(`Outbox sync failed with HTTP ${response.status}.`);
  }
  const clients=await self.clients.matchAll({type:'window',includeUncontrolled:true});
  for(const client of clients) client.postMessage({type:'DUKAAN_OUTBOX_SYNCED',shopId:session.shopId});
}
self.addEventListener('sync', event => {
  if(event.tag==='dukaan-ledger-outbox') event.waitUntil(flushOutbox());
});

/* Reusable voice -> structured intent -> validate -> commit core. No UI or shop-specific DOM. */
(function (root) {
  'use strict';

  const DIGIT_MAP = {
    '०':'0','१':'1','२':'2','३':'3','४':'4','५':'5','६':'6','७':'7','८':'8','९':'9',
    '০':'0','১':'1','২':'2','৩':'3','৪':'4','৫':'5','৬':'6','৭':'7','৮':'8','৯':'9',
    '૦':'0','૧':'1','૨':'2','૩':'3','૪':'4','૫':'5','૬':'6','૭':'7','૮':'8','૯':'9',
    '௦':'0','௧':'1','௨':'2','௩':'3','௪':'4','௫':'5','௬':'6','௭':'7','௮':'8','௯':'9'
  };
  const normalizeDigits = value => String(value ?? '').replace(/[०-९০-৯૦-૯௦-௯]/g, ch => DIGIT_MAP[ch] || ch);
  const clean = value => String(value ?? '').normalize('NFKC').replace(/[\u200B-\u200D\uFEFF]/g, '').trim();
  const fold = value => normalizeDigits(clean(value)).toLocaleLowerCase('en-IN').replace(/[₹,]/g, ' ').replace(/\s+/g, ' ').trim();
  const round2 = value => Math.round((Number(value) + Number.EPSILON) * 100) / 100;
  const money = value => new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 2 }).format(Number(value || 0));
  const isoToday = () => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
  };
  const id = () => (globalThis.crypto?.randomUUID ? crypto.randomUUID() : `tx-${Date.now()}-${Math.random().toString(36).slice(2,8)}`);

  const SPOKEN_AMOUNTS = [
    [/(?:five\s+hundred|paanch\s+sau|panch\s+sau|पाँच\s*सौ|पांच\s*सौ|पाचशे|পাঁচশো|পাঁচশ|ஐநூறு|પાંચસો)/iu, 500],
    [/(?:one\s+thousand\s+two\s+hundred|ek\s+hazaar\s+do\s+sau|एक\s*हजार\s*दो\s*सौ|एक\s*हजार\s*दोनशे|এক\s*হাজার\s*দুইশো)/iu, 1200],
    [/(?:one\s+thousand|ek\s+hazaar|ek\s+hajar|एक\s*हजार|এক\s*হাজার|ஆயிரம்|એક\s*હજાર)/iu, 1000],
    [/(?:four\s+hundred|char\s+sau|चार\s*सौ|चारशे|চারশো|நானூறு|ચારસો)/iu, 400],
    [/(?:three\s+hundred|teen\s+sau|तीन\s*सौ|तीनशे|তিনশো|முந்நூறு|ત્રણસો)/iu, 300],
    [/(?:two\s+hundred|do\s+sau|दो\s*सौ|दोनशे|দুইশো|இருநூறு|બસો)/iu, 200],
    [/(?:one\s+hundred|ek\s+sau|एक\s*सौ|शंभर|একশো|நூறு|સો)/iu, 100],
    [/(?:one\s+hundred\s+fifty|dedh\s+sau|डेढ़\s*सौ|दीडशे)/iu, 150],
    [/(?:two\s+hundred\s+fifty|dhai\s+sau|ढाई\s*सौ|अडीचशे)/iu, 250],
    [/(?:fifty|pachaas|पचास|पन्नास|পঞ্চাশ|ஐம்பது|પચાસ)/iu, 50]
  ];

  function amountFrom(text) {
    const match = normalizeDigits(text).match(/(?:₹\s*)?(\d{1,3}(?:,\d{3})+|\d+(?:\.\d{1,2})?)(?:\s*(?:rupees?|rs\.?|रुप(?:ये|ए|या)?|টাকা|টাকায়|ரூபாய்|રૂપિયા))?/i);
    if (match) {
      const value = Number(match[1].replace(/,/g, ''));
      if (Number.isFinite(value) && value > 0) return round2(value);
    }
    for (const [pattern, val] of SPOKEN_AMOUNTS) {
      if (pattern.test(text)) return val;
    }
    return null;
  }

  function stripLead(text) {
    return clean(text)
      .replace(/^(?:aaj|today|आज|आजच|आजच्या|आजचा|आजची)\s*/i, '')
      .replace(/^(?:please|kindly)\s+/i, '')
      .trim();
  }

  function matchCustomer(command, mode) {
    const text = stripLead(command);
    const patterns = mode === 'credit'
      ? [
          /^(.+?)\s+(?:ko|ke naam|ke liye)\s+/i,
          /^(.+?)\s+को\s+/u,
          /^(.+?)\s+la\s+/i,
          /^(.+?)ला\s+/u,
          /^(.+?)\s+ला\s+/u,
          /^(.+?)কে\s+/u,
          /^(.+?)\s+কে\s+/u,
          /^(.+?)(?:ுக்கு|க்கு)\s+/u,
          /^(.+?)ને\s+/u,
          /^(.+?)\s+ને\s+/u,
          /\b(?:credit|udhaar|udhar)\s+to\s+([^.,;!?]+?)(?:\s+(?:today|for|of)\b|[.,;!?]*$)/i,
          /^(?:gave|give|added|add)\s+([A-Za-z][A-Za-z\s]{0,30}?)\s+(?:\d|₹|one|two|three|four|five|ten|twenty|fifty|hundred)/i
        ]
      : [
          /^(.+?)\s+(?:se|ne|ke paas se|ki taraf se)\s+/i,
          /^(.+?)\s+(?:से|ने)\s+/u,
          /^(.+?)\s+kadun\s+/i,
          /^(.+?)कडून\s+/u,
          /^(.+?)\s+कडून\s+/u,
          /^(.+?)\s+(?:paid|returned|gave\s+back)\s+/i,
          /\bfrom\s+([^.,;!?]+?)(?:\s+(?:today|via|by)\b|[.,;!?]*$)/i
        ];
    for (const pattern of patterns) {
      const match = text.match(pattern);
      if (match?.[1]) {
        let candidate = clean(match[1]).replace(/[,:;.!?]+$/g, '').trim();
        if (mode === 'credit' && /ுக்கு\s+/u.test(text) && /[\u0B95-\u0BB9]$/u.test(candidate)) candidate += '\u0BCD';
        if (candidate && !/^(?:aaj|today|आज|add|gave|give|record)$/i.test(candidate)) return candidate;
      }
    }
    return '';
  }

  function knownCustomer(command, customers) {
    const normalized = fold(command);
    return (customers || [])
      .map(c => clean(c.name))
      .filter(Boolean)
      .sort((a,b) => b.length - a.length)
      .find(name => normalized.includes(fold(name))) || '';
  }

  function parseProductSale(original, context) {
    const products = (context.inventory || []).filter(product => product && product.is_active !== false && product.name);
    const saleVerb = /\b(?:sold|sell|becha|beche|bikri|sale)\b|विक्री|बिक्री|விற்ற|விற்பனை|વેચ્યું|বিক্রি/iu;
    if (!saleVerb.test(original)) return null;
    for (const product of products.sort((a, b) => String(b.name).length - String(a.name).length)) {
      const escaped = String(product.name).replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+');
      const match = new RegExp(escaped, 'iu').exec(original);
      if (!match) continue;
      const prefix = original.slice(0, match.index);
      const quantityMatch = normalizeDigits(prefix).match(/(\d+(?:\.\d{1,3})?)\s*(?:kg|kgs|g|gram|grams|l|litre|litres|ml|pack|packs|box|boxes|piece|pieces|pcs|dozen)?\s*$/iu);
      if (!quantityMatch) continue;
      const quantity = Number(quantityMatch[1]);
      if (!Number.isFinite(quantity) || quantity <= 0 || quantity > 1000000) continue;
      const text = fold(original);
      const credit = /(?:udhaar|udhar|credit|on account|उधार|উধার|கடன்|ઉધાર|বাকিতে)/iu.test(text);
      const afterProduct=original.slice(match.index+match[0].length).trim();
      const afterPatterns=[
        /^(.+?)\s+(?:ko|ke liye)\s+(?:udhaar|udhar|credit|on account)/iu,
        /^(.+?)\s+को\s+(?:उधार|क्रेडिट)/u,
        /^(.+?)\s+কে\s+(?:বাকিতে|ধারে)/u,
        /^(.+?)\s+க்கு\s+கடன்/u,
        /^(.+?)\s+ને\s+ઉધાર/u,
        /\bto\s+(.+?)(?:\s+on\s+(?:credit|account))?$/iu
      ];
      let extracted='';
      if(credit)for(const pattern of afterPatterns){const found=afterProduct.match(pattern);if(found?.[1]){extracted=clean(found[1]).replace(/[,:;.!?]+$/g,'').trim();break;}}
      const customer = knownCustomer(original, context.customers || []) || extracted || (credit ? matchCustomer(original, 'credit') : '');
      if (credit && !customer) return { kind: 'invalid', reason: 'For a product sale on credit, include the customer name.', source: original };
      return { kind: 'product-sale', action: credit ? 'credit' : 'sale', productName: String(product.name), quantity, customerName: customer, paymentMethod: /(?:upi|gpay|phonepe|paytm|online)/iu.test(text) ? 'UPI' : 'Cash', source: original };
    }
    return null;
  }

  function parseInventoryCommand(original, context) {
    const text=fold(original);
    const stockIn=/(?:stock\s*(?:mein|in)|add\s+(?:to\s+)?stock|restock|stock\s+add|जमा\s+करो|स्टॉक\s+में\s+डाल|साठा\s+वाढवा)/iu.test(text);
    const stockOut=/(?:remove\s+(?:from\s+)?stock|stock\s*out|take\s*out|nikal(?:o)?|stock\s+kam|स्टॉक\s+से\s+निकाल|साठा\s+कमी)/iu.test(text);
    if(!stockIn&&!stockOut)return null;
    if(stockIn&&stockOut)return {kind:'invalid',reason:'Please say whether to add or remove stock, not both.',source:original};
    const products=(context.inventory||[]).filter(product=>product&&product.is_active!==false&&product.name).sort((a,b)=>String(b.name).length-String(a.name).length);
    for(const product of products){
      const escaped=String(product.name).replace(/[.*+?^${}()|[\]\\]/g,'\\$&').replace(/\s+/g,'\\s+');
      const match=new RegExp(escaped,'iu').exec(original);if(!match)continue;
      const prefix=normalizeDigits(original.slice(0,match.index));
      const quantityMatch=prefix.match(/(\d+(?:\.\d{1,3})?)\s*(?:kg|kgs|g|gram|grams|l|litre|litres|ml|pack|packs|box|boxes|piece|pieces|pcs|dozen)?\s*$/iu);
      if(!quantityMatch)return {kind:'invalid',reason:`Include the quantity for ${product.name}, for example “10 kg ${product.name} stock mein add karo”.`,source:original};
      const quantity=Number(quantityMatch[1]);
      if(!Number.isFinite(quantity)||quantity<=0||quantity>1000000)return {kind:'invalid',reason:'Please include a valid stock quantity.',source:original};
      return {kind:'inventory',action:stockIn?'stock-in':'stock-out',productName:String(product.name),quantity,source:original};
    }
    return {kind:'invalid',reason:'I could not match that stock update to an active product in your catalogue.',source:original};
  }

  function parseExpenseCommand(original) {
    const text=fold(original);
    const categories=[
      ['Electricity',/(?:bijli|electricity|power bill|बिजली|वीज बिल)/iu],
      ['Rent',/(?:rent|kiraya|किराया|भाडे)/iu],
      ['Transport',/(?:transport|fuel|diesel|petrol|delivery|यातायात)/iu],
      ['Salary',/(?:salary|wages|staff payment|वेतन|पगार)/iu],
      ['Internet / phone',/(?:internet|broadband|mobile recharge|phone bill|इंटरनेट)/iu],
      ['Maintenance',/(?:maintenance|repair|मरम्मत|दुरुस्ती)/iu]
    ];
    const matched=categories.find(([,pattern])=>pattern.test(text));
    const explicit=/(?:expense|kharcha|खर्च|खर्चा|paid the bill|bill paid)/iu.test(text);
    if(!matched&&!explicit)return null;
    const amount=amountFrom(original);
    if(!amount)return {kind:'invalid',reason:'For an expense, include an amount in digits and a category such as rent, electricity or transport.',source:original};
    return {kind:'transaction',action:'expense',amount,category:matched?.[0]||'Other',customerName:'',paymentMethod:/(?:upi|gpay|phonepe|paytm|online)/iu.test(text)?'UPI':'Cash',note:'Business expense',source:original};
  }

  function parseCommand(raw, context = {}) {
    const original = clean(raw);
    if (!original) return { kind: 'invalid', reason: 'Say or type a shop update first.', source: original };
    const text = fold(original);
    const amount = amountFrom(original);
    const customer = knownCustomer(original, context.customers || []);

    const productSale = parseProductSale(original, context);
    if (productSale) return productSale;
    const inventoryIntent=parseInventoryCommand(original,context);
    if(inventoryIntent)return inventoryIntent;
    const expenseIntent=parseExpenseCommand(original);
    if(expenseIntent)return expenseIntent;

    if (/(?:top selling|top products|best selling|most sold|जास्त विकले|सर्वाधिक विक्री|সবচেয়ে বেশি বিক্রি|அதிகம் விற்பனை|વધુ વેચાતા)/iu.test(text)) {
      return { kind: 'query', query: 'top-products', source: original };
    }
    if (/(?:low stock|reorder|what should i order|what to order|कमी स्टॉक|पुन्हा मागवा|কম স্টক|மீண்டும் வாங்க|ફરી મંગાવો)/iu.test(text)) {
      return { kind: 'query', query: 'reorder-advice', source: original };
    }
    if (/(?:last 7 days|last week|पिछले सात दिन|मागील सात दिवस|গত সাত দিন|கடந்த ஏழு நாட்கள்|છેલ્લા સાત દિવસ)/iu.test(text) && /(?:sales|विक्री|বিক্রি|விற்பனை|વેચાણ)/iu.test(text)) {
      return { kind: 'query', query: 'period-sales', source: original };
    }

    // Queries are checked before transaction verbs so a balance question is never saved as a new credit.
    if (/(?:kitna|kitni|how much|balance|outstanding|बाकी|किती|कितना|कितनी)/iu.test(text)
      && (/(?:udhaar|udhar|credit|बकाया|उधार|बाकी)/iu.test(text) || /(?:ka|ki|cha|chi)\s+(?:balance|kitna|kitni)/i.test(text))) {
      const name = customer || extractQuestionCustomer(original);
      if (!name) return { kind: 'query', query: 'total-outstanding', source: original };
      return { kind: 'query', query: 'customer-balance', customerName: name, source: original };
    }
    if (/(?:today|aaj|आज)/iu.test(text) && /(?:sale|sales|vikri|विक्री|बिक्री|विक्रीचा)/iu.test(text)
      && /(?:kitna|kitni|how much|total|कितना|कितनी|एकूण)/iu.test(text)) {
      return { kind: 'query', query: 'today-sales', source: original };
    }
    if (/(?:total outstanding|total udhaar|kitna udhaar|एकूण बाकी|एकूण उधार)/iu.test(text)) {
      return { kind: 'query', query: 'total-outstanding', source: original };
    }

    const paymentVerb = /(?:vasool|wapas|waapas|returned|paid|mil(?:e|a|i)|received|collected|payment\s+(?:of\s+)?|jama\s+hu(?:a|e)|bhar(?:a|e)|मिळाले|मिळाली|वापस|जमा|वसूल)/iu.test(text);
    if (paymentVerb) {
      const name = customer || matchCustomer(original, 'payment');
      if (!name || !amount) return { kind: 'invalid', reason: 'For a collection, include the customer name and amount.', source: original };
      return { kind: 'transaction', action: 'payment', customerName: name, amount, note: 'Customer payment received', source: original };
    }

    const creditVerb = /(?:udhaar|udhar|credit|samaan\s+diya|सामान\s+दिया|उधार|उधारी|बकाया|বাকিতে|বাকি|ধার|கடன்|கடனாக|ઉધાર)/iu.test(text);
    if (creditVerb) {
      const name = customer || matchCustomer(original, 'credit');
      if (!name || !amount) return { kind: 'invalid', reason: 'For udhaar, include the customer name and amount.', source: original };
      const note = /(?:samaan|सामान)/iu.test(text) ? 'Goods given on credit' : 'Udhaar given';
      return { kind: 'transaction', action: 'credit', customerName: name, amount, note, source: original };
    }

    const saleVerb = /(?:cash\s+sale|sale|sales|vikri|विक्री|बिक्री)/iu.test(text);
    if (saleVerb && amount) {
      return { kind: 'transaction', action: 'sale', customerName: '', amount, paymentMethod: /(?:upi|gpay|phonepe|paytm|online)/i.test(text) ? 'UPI' : 'Cash', note: 'Shop sale', source: original };
    }

    if (/(?:total sales|sales today|aaj ki sale|आजची विक्री|आजची बिक्री)/iu.test(text)) {
      return { kind: 'query', query: 'today-sales', source: original };
    }

    return { kind: 'invalid', reason: 'I could not safely identify this as a sale, udhaar, collection or question. Try one of the examples below.', source: original };
  }

  function extractQuestionCustomer(text) {
    const cleaned = stripLead(text).replace(/[?？!।]+$/g, '');
    const patterns = [
      /^(.+?)\s+(?:ka|ki)\s+(?:udhaar|udhar|credit|balance)/i,
      /^(.+?)\s+(?:cha|chi)\s+(?:udhaar|udhar|balance|baaki)/i,
      /^(.+?)चा\s+(?:उधार|उधारी|बाकी)/u,
      /^(.+?)ची\s+(?:उधार|उधारी|बाकी)/u,
      /^(.+?)\s+(?:का|की)\s+(?:उधार|उधारी|बाकी)/u
    ];
    for (const pattern of patterns) {
      const match = cleaned.match(pattern);
      if (match?.[1]) return clean(match[1]);
    }
    return '';
  }

  function customerBalance(transactions, customerName) {
    const key = fold(customerName);
    let result = 0;
    for (const tx of transactions || []) {
      if (fold(tx.customerName) !== key) continue;
      if (tx.type === 'credit') result += Number(tx.amount || 0);
      if (tx.type === 'payment') result -= Number(tx.amount || 0);
    }
    return Math.max(0, round2(result));
  }

  function todaySales(transactions, today = isoToday()) {
    return round2((transactions || []).filter(tx => tx.type === 'sale' && tx.date === today).reduce((sum, tx) => sum + Number(tx.amount || 0), 0));
  }

  function totalOutstanding(transactions) {
    const customerNames = [...new Set((transactions || []).filter(tx => tx.customerName).map(tx => tx.customerName))];
    return round2(customerNames.reduce((sum, name) => sum + customerBalance(transactions, name), 0));
  }

  function answerQuery(intent, state) {
    if (intent.query === 'customer-balance') {
      const balance = customerBalance(state.transactions, intent.customerName);
      return { text: `${intent.customerName} ka baki udhaar ${money(balance)} hai.`, amount: balance, label: `${intent.customerName} · outstanding` };
    }
    if (intent.query === 'total-outstanding') {
      const balance = totalOutstanding(state.transactions);
      return { text: `Total customer udhaar ${money(balance)} hai.`, amount: balance, label: 'Total outstanding' };
    }
    if (intent.query === 'today-sales') {
      const sales = todaySales(state.transactions);
      return { text: `Aaj ki recorded voice-ledger sales ${money(sales)} hain. POS bills are shown separately in Reports.`, amount: sales, label: "Today's voice-ledger sales" };
    }
    const operations = state.operations || {};
    if (intent.query === 'top-products') {
      const since = Date.now() - 30 * 86400000;
      const totals = new Map();
      for (const sale of operations.sales || []) {
        if (new Date(sale.created_at || sale.createdAt || 0).getTime() < since) continue;
        for (const line of sale.items || []) {
          const name = line.productName || line.name || 'Item';
          const item = totals.get(name) || { name, quantity: 0, revenue: 0 };
          item.quantity += Number(line.quantity || 0); item.revenue += Number(line.lineTotal || 0); totals.set(name, item);
        }
      }
      const rows = [...totals.values()].sort((a,b) => b.quantity-a.quantity).slice(0,5);
      return rows.length
        ? { label: 'Top products · last 30 days', text: rows.map((item,index) => `${index+1}. ${item.name}: ${item.quantity} units · ${money(item.revenue)}`).join('. '), amount: null }
        : { label: 'Top products', text: 'No itemised POS product sales have been recorded in the last 30 days.', amount: null };
    }
    if (intent.query === 'low-stock' || intent.query === 'reorder-advice') {
      const since = Date.now() - 30 * 86400000;
      const sold = new Map();
      for (const sale of operations.sales || []) {
        if (new Date(sale.created_at || sale.createdAt || 0).getTime() < since) continue;
        for (const line of sale.items || []) {
          const key = fold(line.productName || line.name || '');
          sold.set(key, (sold.get(key) || 0) + Number(line.quantity || 0));
        }
      }
      const products = (operations.products || []).filter(p => p.is_active !== false);
      const rows = products.map(product => {
        const daily = (sold.get(fold(product.name)) || 0) / 30;
        const target = Math.max(Number(product.reorderLevel || 0), Math.ceil(daily * 7));
        return { name: product.name, stock: Number(product.stockQty || 0), level: Number(product.reorderLevel || 0), target, order: Math.max(0, Math.ceil(target - Number(product.stockQty || 0))), daily };
      }).filter(p => intent.query === 'low-stock' ? p.stock <= p.level : p.order > 0)
        .sort((a,b) => a.stock-b.stock).slice(0,8);
      if (!rows.length) return { label: intent.query === 'low-stock' ? 'Low stock' : 'Reorder advice', text: intent.query === 'low-stock' ? 'No products are currently at or below their reorder level.' : 'No reorder quantity is indicated by current stock and recent 30-day POS movement.', amount: null };
      const text = rows.map(p => intent.query === 'low-stock' ? `${p.name}: ${p.stock} left; alert at ${p.level}` : `${p.name}: ${p.stock} in stock; recent average ${p.daily.toFixed(2)} per day; consider ordering ${p.order}`).join('. ');
      return { label: intent.query === 'low-stock' ? 'Low-stock items' : 'Reorder advice · 7-day cover', text, amount: null };
    }
    if (intent.query === 'period-sales') {
      const since = Date.now() - 7 * 86400000;
      const pos = (operations.sales || []).filter(sale => new Date(sale.created_at || sale.createdAt || 0).getTime() >= since).reduce((sum,sale) => sum + Number(sale.total || 0), 0);
      const voice = (state.transactions || []).filter(tx => tx.type === 'sale' && new Date(tx.createdAt || `${tx.date}T00:00:00`).getTime() >= since).reduce((sum,tx) => sum + Number(tx.amount || 0), 0);
      const total = round2(pos + voice);
      return { label: 'Sales · last 7 days', text: `Recorded sales in the last 7 days are ${money(total)} (POS plus voice-ledger entries).`, amount: total };
    }
    return { text: 'I could not answer that from the saved ledger.', amount: null, label: 'No answer' };
  }

  function commitIntent(intent, state, now = new Date()) {
    if (!intent || intent.kind !== 'transaction') throw new Error('Only a reviewed transaction can be committed.');
    if (!['sale', 'credit', 'payment'].includes(intent.action)) throw new Error('Unsupported ledger action.');
    const amount = Number(intent.amount);
    if (!Number.isFinite(amount) || amount <= 0 || amount > 100000000) throw new Error('Enter an amount greater than ₹0 and below ₹10 crore.');
    if (intent.action !== 'sale' && !clean(intent.customerName)) throw new Error('A customer name is required for this entry.');
    const tx = {
      id: id(), type: intent.action, amount: round2(amount), customerName: clean(intent.customerName),
      paymentMethod: clean(intent.paymentMethod || (intent.action === 'payment' ? 'Cash' : 'Cash')),
      note: clean(intent.note || ''), sourceText: clean(intent.source || ''),
      date: `${now.getFullYear()}-${String(now.getMonth()+1).padStart(2,'0')}-${String(now.getDate()).padStart(2,'0')}`,
      createdAt: now.toISOString()
    };
    state.transactions.push(tx);
    if (tx.customerName && !state.customers.some(c => fold(c.name) === fold(tx.customerName))) {
      state.customers.push({ id: id(), name: tx.customerName, phone: '', createdAt: now.toISOString() });
    }
    return tx;
  }

  const api = { normalizeDigits, clean, fold, money, amountFrom, parseCommand, customerBalance, todaySales, totalOutstanding, answerQuery, commitIntent, isoToday };
  root.DukaanVoiceCore = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : window);

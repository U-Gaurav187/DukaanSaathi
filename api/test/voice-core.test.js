import test from 'node:test';
import assert from 'node:assert/strict';
import '../../web/public/voice-core.js';

const Core = globalThis.DukaanVoiceCore;
const inventory = [
  { id:'rice-1', name:'Basmati rice', sku:'8901001000011', unit:'kg', stockQty:12, reorderLevel:5, sellPrice:90, costPrice:70, is_active:true },
  { id:'oil-1', name:'Sunflower oil', sku:'8901001000028', unit:'litre', stockQty:2, reorderLevel:5, sellPrice:140, costPrice:110, is_active:true }
];

test('offline parser recognises a known product sale and exact quantity', () => {
  const intent = Core.parseCommand('2 kg Basmati rice becha', { inventory });
  assert.equal(intent.kind, 'product-sale');
  assert.equal(intent.action, 'sale');
  assert.equal(intent.productName, 'Basmati rice');
  assert.equal(intent.quantity, 2);
});

test('offline parser requires a named customer for product sales on credit', () => {
  const invalid = Core.parseCommand('2 kg Basmati rice udhaar becha', { inventory });
  assert.equal(invalid.kind, 'invalid');
  const valid = Core.parseCommand('2 kg Basmati rice Ramesh ko udhaar becha', { inventory, customers:[{name:'Ramesh'}] });
  assert.equal(valid.kind, 'product-sale');
  assert.equal(valid.action, 'credit');
  assert.equal(valid.customerName, 'Ramesh');
});

test('offline voice queries answer top products and velocity-aware reorder advice', () => {
  const state = {
    transactions: [],
    operations: {
      products: inventory,
      sales: [{ created_at:new Date().toISOString(), items:[{productName:'Basmati rice',quantity:10,lineTotal:900},{productName:'Sunflower oil',quantity:2,lineTotal:280}] }]
    }
  };
  const top = Core.answerQuery({query:'top-products'}, state);
  assert.match(top.text,/Basmati rice/);
  const reorder = Core.answerQuery({query:'reorder-advice'}, state);
  assert.match(reorder.text,/Sunflower oil/);
  assert.match(reorder.text,/consider ordering/);
});

test('offline parser recognises top-product and reorder questions', () => {
  assert.equal(Core.parseCommand('What are my top selling products?').query, 'top-products');
  assert.equal(Core.parseCommand('What should I reorder?').query, 'reorder-advice');
  assert.equal(Core.parseCommand('Low stock items batao').query, 'reorder-advice');
});


test('offline parser recognises stock-in and stock-out commands against the active catalogue', () => {
  const add=Core.parseCommand('10 kg Basmati rice stock mein add karo',{inventory});
  assert.equal(add.kind,'inventory');
  assert.equal(add.action,'stock-in');
  assert.equal(add.quantity,10);
  const remove=Core.parseCommand('2 kg Basmati rice remove from stock',{inventory});
  assert.equal(remove.kind,'inventory');
  assert.equal(remove.action,'stock-out');
  assert.equal(remove.quantity,2);
});

test('offline parser recognises categorised expenses but requires an explicit amount', () => {
  const expense=Core.parseCommand('Dukaan ka 450 rupaye bijli bill diya');
  assert.equal(expense.kind,'transaction');
  assert.equal(expense.action,'expense');
  assert.equal(expense.category,'Electricity');
  assert.equal(expense.amount,450);
  assert.equal(Core.parseCommand('bijli bill diya').kind,'invalid');
});


test('offline product-sale parsing extracts a new customer name after the product phrase', () => {
  const intent=Core.parseCommand('2 kg Basmati rice Ramesh ko udhaar becha',{inventory,customers:[]});
  assert.equal(intent.kind,'product-sale');
  assert.equal(intent.action,'credit');
  assert.equal(intent.customerName,'Ramesh');
});

test('offline parser handles all Master Prompt examples and 6-language homepage chips', () => {
  const cases = [
    ['Ramesh ko 500 rupaye udhaar diya.', 'credit', 'Ramesh', 500],
    ['Add 200 rupees credit to Suresh.', 'credit', 'Suresh', 200],
    ['Priya ne 300 rupaye wapas diye.', 'payment', 'Priya', 300],
    ['Amit ko 150 ka samaan diya.', 'credit', 'Amit', 150],
    ['Mohammed paid 500 rupees today.', 'payment', 'Mohammed', 500],
    ['रमेश को पाँच सौ रुपये उधार दिए', 'credit', 'रमेश', 500],
    ['रमेशला पाचशे रुपये उधार दिले', 'credit', 'रमेश', 500],
    ['রহিমকে পাঁচশো টাকা বাকিতে দিলাম', 'credit', 'রহিম', 500],
    ['ரமேஷுக்கு ஐநூறு ரூபாய் கடனாக கொடுத்தேன்', 'credit', 'ரமேஷ்', 500],
    ['રમેશને પાંચસો રૂપિયા ઉધાર આપ્યા', 'credit', 'રમેશ', 500],
    ['Gave Ramesh five hundred rupees on credit', 'credit', 'Ramesh', 500]
  ];
  for (const [text, action, customerName, amount] of cases) {
    const res = Core.parseCommand(text, { customers: [], inventory: [] });
    assert.equal(res.kind, 'transaction', text);
    assert.equal(res.action, action, text);
    assert.equal(res.customerName, customerName, text);
    assert.equal(res.amount, amount, text);
  }
});

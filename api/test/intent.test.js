import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { normalizeDigits, validateStructuredIntent } from '../src/intent.js';

const credit = (customerName, amount=500) => ({
  kind:'transaction', action:'credit', query:null, customerName, amount, paymentMethod:'Cash'
});

test('normalizes Indian-script decimal digits used in ledger amounts', () => {
  assert.equal(normalizeDigits('५००'), '500');
  assert.equal(normalizeDigits('৫০০'), '500');
  assert.equal(normalizeDigits('૫૦૦'), '500');
  assert.equal(normalizeDigits('௫௦௦'), '500');
});

test('accepts explicit amount extraction for the six launch languages/scripts', () => {
  const fixtures = [
    ['Gave Ramesh 500 rupees on credit','Ramesh'],
    ['रमेश को ५०० रुपये उधार दिया','रमेश'],
    ['रमेशला ५०० रुपये उधार दिले','रमेश'],
    ['রহিমকে ৫০০ টাকা ধার দিলাম','রহিম'],
    ['ரமேஷுக்கு 500 ரூபாய் கடன் கொடுத்தேன்','ரமேஷ்'],
    ['રમેશને ૫૦૦ રૂપિયા ઉધાર આપ્યા','રમેશ']
  ];
  for (const [transcript,name] of fixtures) {
    const result=validateStructuredIntent(credit(name),transcript);
    assert.equal(result.kind,'transaction',transcript);
    assert.equal(result.action,'credit');
    assert.equal(result.amount,500);
    assert.equal(result.customerName,name);
  }
});

test('rejects hallucinated amounts not present in normalized transcript', () => {
  const result=validateStructuredIntent(credit('Ramesh',500),'Ramesh ko udhaar diya');
  assert.equal(result.kind,'invalid');
  assert.match(result.reason,/verify the amount/i);
});

test('rejects credit entries without a customer name', () => {
  const result=validateStructuredIntent({...credit(null),customerName:null},'500 rupees udhaar diya');
  assert.equal(result.kind,'invalid');
});

test('allows a customer balance query but never fabricates its answer', () => {
  const result=validateStructuredIntent({kind:'query',action:null,query:'customer-balance',customerName:'Ramesh',amount:null,paymentMethod:null},'Ramesh ka udhaar kitna hai?');
  assert.deepEqual({kind:result.kind,query:result.query,customerName:result.customerName},{kind:'query',query:'customer-balance',customerName:'Ramesh'});
});

test('strips control characters from model-extracted customer names', () => {
  const result=validateStructuredIntent(credit('Ra\u0000mesh'),'Ramesh ko 500 rupaye udhaar diya');
  assert.equal(result.customerName,'Ramesh');
});


test('LLM intent extraction uses Responses structured output with a bounded low-reasoning budget', async () => {
  const fs = await import('node:fs');
  const path = await import('node:path');
  const source = fs.readFileSync(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../src/intent.js'), 'utf8');
  assert.match(source, /const model = process\.env\.OPENAI_MODEL \|\| 'gpt-6\.1-sol'/);
  assert.match(source, /reasoning: \{ effort: 'low' \}/);
  assert.match(source, /strict: true, schema: intentSchema/);
});

test('validates representative sale, credit, payment and query utterances in all six launch languages', async () => {
  const fs = await import('node:fs');
  const path = await import('node:path');
  const cases = JSON.parse(fs.readFileSync(path.resolve(path.dirname(fileURLToPath(import.meta.url)), 'fixtures/multilingual-commands.json'), 'utf8'));
  assert.equal(cases.length, 30);
  const counts = new Map();
  for (const item of cases) {
    counts.set(item.language, (counts.get(item.language) || 0) + 1);
    const expected = item.expected;
    const raw = expected.kind === 'query'
      ? { kind: 'query', action: null, query: expected.query, customerName: expected.customerName, amount: null, paymentMethod: null }
      : { kind: 'transaction', action: expected.action, query: null, customerName: expected.customerName, amount: expected.amount, paymentMethod: expected.paymentMethod };
    const result = validateStructuredIntent(raw, item.text);
    assert.equal(result.kind, expected.kind, `${item.language}: ${item.text}`);
    if (expected.kind === 'query') {
      assert.equal(result.query, expected.query, `${item.language}: ${item.text}`);
      assert.equal(result.customerName, expected.customerName ?? '', `${item.language}: ${item.text}`);
    } else {
      assert.equal(result.action, expected.action, `${item.language}: ${item.text}`);
      assert.equal(result.amount, expected.amount, `${item.language}: ${item.text}`);
      assert.equal(result.customerName, expected.customerName, `${item.language}: ${item.text}`);
      assert.equal(result.paymentMethod, expected.paymentMethod, `${item.language}: ${item.text}`);
    }
  }
  assert.deepEqual([...counts.entries()].sort(), [['bn-IN',5],['en-IN',5],['gu-IN',5],['hi-IN',5],['mr-IN',5],['ta-IN',5]]);
});

test('recognizes spoken amount words but does not infer amounts from ordinary customer text', async () => {
  const cases = [
    ['Ramesh ko paanch sau rupaye udhaar diya', 500],
    ['रमेश को पाँच सौ रुपये उधार दिए', 500],
    ['रमेशला पाचशे रुपये उधार दिले', 500],
    ['রহিমকে পাঁচশো টাকা বাকিতে দিলাম', 500],
    ['ரமேஷுக்கு ஐநூறு ரூபாய் கடனாக கொடுத்தேன்', 500],
    ['રમેશને પાંચસો રૂપિયા ઉધાર આપ્યા', 500],
    ['আজ এক হাজার দুইশো টাকার নগদ বিক্রি হলো', 1200],
    ['இன்று ஆயிரத்து இருநூறு ரூபாய் விற்பனை செய்தேன்', 1200],
    ['Gave Ramesh five hundred rupees on credit', 500],
    ['Record a sale of one hundred and fifty rupees', 150],
    ['Ramesh ko ek hazaar do sau rupaye udhaar diya', 1200]
  ];
  for (const [transcript, amount] of cases) {
    assert.equal(validateStructuredIntent(credit('Ramesh', amount), transcript).kind, 'transaction', transcript);
  }
  assert.equal(validateStructuredIntent(credit('Ramesh', 500), 'Ramesh ko udhaar diya').kind, 'invalid');
  assert.equal(validateStructuredIntent(credit('Ramesh', 500), 'Ramesh naam se customer hai').kind, 'invalid');
});

test('rejects a model amount that differs from the number words actually spoken', () => {
  const result = validateStructuredIntent(credit('Ramesh', 500), 'Ramesh ko teen sau rupaye udhaar diya');
  assert.equal(result.kind, 'invalid');
  assert.match(result.reason, /verify the amount/i);
});

test('multilingual evaluation metrics calculate grapheme CER and word WER by language', async () => {
  const { transcriptErrorCounts, evaluateLanguageRecords } = await import('../src/language-eval.js');
  const errors = transcriptErrorCounts('রহিমকে পাঁচশো টাকা', 'রহিমকে পাঁচ টাকা');
  assert.equal(errors.exact, false);
  assert.ok(errors.wordErrors > 0);
  assert.ok(errors.characterErrors > 0);
  const report = evaluateLanguageRecords([
    { language:'hi-IN', referenceTranscript:'रमेश को 500 रुपये', transcript:'रमेश को 500 रुपये', expected:{kind:'transaction',action:'credit',amount:500,customerName:'रमेश',paymentMethod:'Cash'}, actual:{kind:'transaction',action:'credit',amount:500,customerName:'रमेश',paymentMethod:'Cash'} },
    { language:'hi-IN', referenceTranscript:'सीता से 300 रुपये', transcript:'सीता से 300', expected:{kind:'transaction',action:'payment',amount:300,customerName:'सीता',paymentMethod:'UPI'}, actual:{kind:'transaction',action:'payment',amount:250,customerName:'सीता',paymentMethod:'Cash'} }
  ]);
  assert.equal(report.length, 1);
  assert.equal(report[0].samples, 2);
  assert.equal(report[0].intentExactRate, 1);
  assert.equal(report[0].amountExactRate, 0.5);
  assert.equal(report[0].customerExactRate, 1);
  assert.equal(report[0].paymentMethodExactRate, 0.5);
});

test('LLM parser consumes the Responses API structured JSON contract and validates a word amount', async () => {
  const originalFetch = globalThis.fetch;
  const originalKey = process.env.OPENAI_API_KEY;
  const originalModel = process.env.OPENAI_MODEL;
  process.env.OPENAI_API_KEY = 'test-key';
  process.env.OPENAI_MODEL = 'gpt-6.1-sol';
  let requestBody;
  globalThis.fetch = async (url, options) => {
    assert.equal(url, 'https://api.openai.com/v1/responses');
    requestBody = JSON.parse(options.body);
    return new Response(JSON.stringify({ output_text: JSON.stringify({
      kind:'transaction', action:'credit', query:null, customerName:'रमेश', amount:500, paymentMethod:'Cash'
    }) }), { status:200, headers:{'content-type':'application/json'} });
  };
  try {
    const { parseWithLlm } = await import('../src/intent.js');
    const result = await parseWithLlm('रमेश को पाँच सौ रुपये उधार दिए');
    assert.equal(result.kind, 'transaction');
    assert.equal(result.amount, 500);
    assert.equal(requestBody.model, 'gpt-6.1-sol');
    assert.equal(requestBody.text.format.strict, true);
    assert.equal(requestBody.text.format.type, 'json_schema');
  } finally {
    globalThis.fetch = originalFetch;
    if (originalKey === undefined) delete process.env.OPENAI_API_KEY; else process.env.OPENAI_API_KEY = originalKey;
    if (originalModel === undefined) delete process.env.OPENAI_MODEL; else process.env.OPENAI_MODEL = originalModel;
  }
});


test('validates itemised product sale quantity and refuses credit without a customer', () => {
  const productSale = {kind:'product-sale',action:'sale',query:null,customerName:null,amount:null,paymentMethod:'Cash',productName:'Basmati rice',quantity:2,category:null};
  const result=validateStructuredIntent(productSale,'2 kg Basmati rice becha');
  assert.equal(result.kind,'product-sale');
  assert.equal(result.productName,'Basmati rice');
  assert.equal(result.quantity,2);
  const credit=validateStructuredIntent({...productSale,action:'credit'},'2 kg Basmati rice udhaar becha');
  assert.equal(credit.kind,'invalid');
  assert.match(credit.reason,/customer name/i);
});

test('rejects a voice product sale quantity that was not actually spoken', () => {
  const result=validateStructuredIntent({kind:'product-sale',action:'sale',query:null,customerName:null,amount:null,paymentMethod:'Cash',productName:'Basmati rice',quantity:3,category:null},'2 kg Basmati rice becha');
  assert.equal(result.kind,'invalid');
  assert.match(result.reason,/verify the product quantity/i);
});


test('validates product quantities spoken as number words before the product name', async () => {
  const productSale={kind:'product-sale',action:'sale',query:null,customerName:null,amount:null,paymentMethod:'Cash',productName:'Basmati rice',quantity:2,category:null};
  for(const transcript of ['two kg Basmati rice sold','दो किलो Basmati rice बेचा','दोन किलो Basmati rice विकला','দুই কেজি Basmati rice বিক্রি','இரண்டு கிலோ Basmati rice விற்றேன்','બે કિલો Basmati rice વેચ્યું']) {
    const result=validateStructuredIntent(productSale,transcript);
    assert.equal(result.kind,'product-sale',transcript);
    assert.equal(result.quantity,2);
  }
});

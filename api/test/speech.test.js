import test from 'node:test';
import assert from 'node:assert/strict';
import { SUPPORTED_LANGUAGES, transcribeWithSarvam } from '../src/speech.js';

function withSarvamEnv(fn) {
  return async () => {
    const originalFetch = globalThis.fetch;
    const originalKey = process.env.SARVAM_API_KEY;
    const originalModel = process.env.SARVAM_STT_MODEL;
    process.env.SARVAM_API_KEY = 'test-sarvam-key';
    process.env.SARVAM_STT_MODEL = 'saaras:v4';
    try {
      await fn();
    } finally {
      globalThis.fetch = originalFetch;
      if (originalKey === undefined) delete process.env.SARVAM_API_KEY; else process.env.SARVAM_API_KEY = originalKey;
      if (originalModel === undefined) delete process.env.SARVAM_STT_MODEL; else process.env.SARVAM_STT_MODEL = originalModel;
    }
  };
}

test('Sarvam adapter submits Saaras v4 audio with auto-detection and reports detected language confidence', withSarvamEnv(async () => {
  let formValues;
  globalThis.fetch = async (url, options) => {
    assert.equal(url, 'https://api.sarvam.ai/speech-to-text');
    assert.equal(options.headers['api-subscription-key'], 'test-sarvam-key');
    formValues = options.body;
    return new Response(JSON.stringify({ request_id: 'test-request', transcript: 'रमेश को 500 रुपये उधार दिए', language_code: 'hi-IN', language_probability: 0.97 }), { status: 200, headers: { 'content-type': 'application/json' } });
  };
  const file = { buffer: Buffer.from('test-audio'), mimetype: 'audio/webm', originalname: 'sample.webm' };
  const result = await transcribeWithSarvam(file, 'unknown');
  assert.equal(formValues.get('model'), 'saaras:v4');
  assert.equal(formValues.get('language_code'), 'unknown');
  assert.equal(formValues.get('mode'), 'transcribe');
  assert.equal(result.languageCode, 'hi-IN');
  assert.equal(result.languageProbability, 0.97);
  assert.equal(result.languageFallback, false);
  assert.equal(result.provider, 'sarvam-saaras');
  assert.equal(result.requestId, 'test-request');
}));

test('Sarvam adapter refuses to run when the dedicated speech provider is not configured', async () => {
  const originalKey = process.env.SARVAM_API_KEY;
  delete process.env.SARVAM_API_KEY;
  try {
    await assert.rejects(() => transcribeWithSarvam({ buffer: Buffer.from('x'), mimetype: 'audio/webm' }), error => error.status === 503);
  } finally {
    if (originalKey !== undefined) process.env.SARVAM_API_KEY = originalKey;
  }
});

test('Sarvam adapter rejects empty audio buffers with HTTP 400', withSarvamEnv(async () => {
  await assert.rejects(() => transcribeWithSarvam({ buffer: Buffer.alloc(0), mimetype: 'audio/webm' }), error => error.status === 400);
  await assert.rejects(() => transcribeWithSarvam(null), error => error.status === 400);
}));

test('Sarvam adapter falls back to auto-detect and flags unsupported language codes', withSarvamEnv(async () => {
  assert.equal(SUPPORTED_LANGUAGES.has('hi-IN'), true);
  assert.equal(SUPPORTED_LANGUAGES.has('fr-FR'), false);
  let submittedLanguage;
  globalThis.fetch = async (_url, options) => {
    submittedLanguage = options.body.get('language_code');
    return new Response(JSON.stringify({ transcript: 'Add 200 rupees credit to Suresh', language_code: 'en-IN', language_probability: 0.91 }), { status: 200 });
  };
  const result = await transcribeWithSarvam({ buffer: Buffer.from('audio'), mimetype: 'audio/webm' }, 'fr-FR');
  assert.equal(submittedLanguage, 'unknown');
  assert.equal(result.languageFallback, true);
  assert.equal(result.languageCode, 'en-IN');
}));

test('Sarvam adapter maps HTTP 429 to 503 and HTTP 500 to 502', withSarvamEnv(async () => {
  globalThis.fetch = async () => new Response('rate limited', { status: 429 });
  await assert.rejects(() => transcribeWithSarvam({ buffer: Buffer.from('audio'), mimetype: 'audio/webm' }), error => error.status === 503);

  globalThis.fetch = async () => new Response('server error', { status: 500 });
  await assert.rejects(() => transcribeWithSarvam({ buffer: Buffer.from('audio'), mimetype: 'audio/webm' }), error => error.status === 502);
}));

test('Sarvam adapter maps timeouts to HTTP 504 and network errors to HTTP 502', withSarvamEnv(async () => {
  globalThis.fetch = async () => {
    const err = new Error('The operation timed out');
    err.name = 'TimeoutError';
    throw err;
  };
  await assert.rejects(() => transcribeWithSarvam({ buffer: Buffer.from('audio'), mimetype: 'audio/webm' }), error => error.status === 504);

  globalThis.fetch = async () => { throw new TypeError('fetch failed'); };
  await assert.rejects(() => transcribeWithSarvam({ buffer: Buffer.from('audio'), mimetype: 'audio/webm' }), error => error.status === 502);
}));

test('Sarvam adapter rejects malformed JSON and empty or oversized transcripts', withSarvamEnv(async () => {
  globalThis.fetch = async () => new Response('not-json', { status: 200 });
  await assert.rejects(() => transcribeWithSarvam({ buffer: Buffer.from('audio'), mimetype: 'audio/webm' }), error => error.status === 502);

  globalThis.fetch = async () => new Response(JSON.stringify({ transcript: '   ' }), { status: 200 });
  await assert.rejects(() => transcribeWithSarvam({ buffer: Buffer.from('audio'), mimetype: 'audio/webm' }), error => error.status === 422);

  globalThis.fetch = async () => new Response(JSON.stringify({ transcript: 'a'.repeat(1001) }), { status: 200 });
  await assert.rejects(() => transcribeWithSarvam({ buffer: Buffer.from('audio'), mimetype: 'audio/webm' }), error => error.status === 422);
}));

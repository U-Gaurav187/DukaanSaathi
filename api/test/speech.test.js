import test from 'node:test';
import assert from 'node:assert/strict';
import { transcribeWithSarvam } from '../src/speech.js';

test('Sarvam adapter submits Saaras v4 audio with auto-detection and reports detected language confidence', async () => {
  const originalFetch = globalThis.fetch;
  const originalKey = process.env.SARVAM_API_KEY;
  const originalModel = process.env.SARVAM_STT_MODEL;
  process.env.SARVAM_API_KEY = 'test-sarvam-key';
  process.env.SARVAM_STT_MODEL = 'saaras:v4';
  let formValues;
  globalThis.fetch = async (url, options) => {
    assert.equal(url, 'https://api.sarvam.ai/speech-to-text');
    assert.equal(options.headers['api-subscription-key'], 'test-sarvam-key');
    formValues = options.body;
    return new Response(JSON.stringify({ request_id:'test-request', transcript:'रमेश को 500 रुपये उधार दिए', language_code:'hi-IN', language_probability:0.97 }), { status:200, headers:{'content-type':'application/json'} });
  };
  try {
    const file = { buffer:Buffer.from('test-audio'), mimetype:'audio/webm', originalname:'sample.webm' };
    const result = await transcribeWithSarvam(file, 'unknown');
    assert.equal(formValues.get('model'), 'saaras:v4');
    assert.equal(formValues.get('language_code'), 'unknown');
    assert.equal(formValues.get('mode'), 'transcribe');
    assert.equal(result.languageCode, 'hi-IN');
    assert.equal(result.languageProbability, 0.97);
    assert.equal(result.provider, 'sarvam-saaras');
    assert.equal(result.requestId, 'test-request');
  } finally {
    globalThis.fetch = originalFetch;
    if (originalKey === undefined) delete process.env.SARVAM_API_KEY; else process.env.SARVAM_API_KEY = originalKey;
    if (originalModel === undefined) delete process.env.SARVAM_STT_MODEL; else process.env.SARVAM_STT_MODEL = originalModel;
  }
});

test('Sarvam adapter refuses to run when the dedicated speech provider is not configured', async () => {
  const originalKey = process.env.SARVAM_API_KEY;
  delete process.env.SARVAM_API_KEY;
  try {
    await assert.rejects(() => transcribeWithSarvam({ buffer:Buffer.from('x'), mimetype:'audio/webm' }), error => error.status === 503);
  } finally {
    if (originalKey !== undefined) process.env.SARVAM_API_KEY = originalKey;
  }
});

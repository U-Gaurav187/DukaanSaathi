import test from 'node:test';
import assert from 'node:assert/strict';
import { encryptPii, decryptPii } from '../src/crypto.js';

process.env.DATA_ENCRYPTION_KEY=Buffer.alloc(32,7).toString('base64');

test('encrypts customer contact details with authenticated encryption', () => {
  const encrypted=encryptPii('+919876543210');
  assert.notEqual(encrypted,'+919876543210');
  assert.equal(decryptPii(encrypted),'+919876543210');
});

test('detects modified encrypted contact data', () => {
  const encrypted=encryptPii('+919876543210');
  const parts=encrypted.split('.');
  parts[3]=Buffer.from('attacker').toString('base64url');
  assert.throws(()=>decryptPii(parts.join('.')));
});

import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

function keyBytes() {
  const raw = process.env.DATA_ENCRYPTION_KEY || '';
  const key = Buffer.from(raw, 'base64');
  if (key.length !== 32) throw new Error('DATA_ENCRYPTION_KEY must decode to exactly 32 bytes.');
  return key;
}

export function encryptPii(value) {
  if (!value) return null;
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', keyBytes(), iv);
  const encrypted = Buffer.concat([cipher.update(String(value), 'utf8'), cipher.final()]);
  return `v1.${iv.toString('base64url')}.${cipher.getAuthTag().toString('base64url')}.${encrypted.toString('base64url')}`;
}

export function decryptPii(value) {
  if (!value) return null;
  const [version, ivText, tagText, dataText] = String(value).split('.');
  if (version !== 'v1' || !ivText || !tagText || !dataText) throw new Error('Unsupported encrypted field format.');
  const decipher = createDecipheriv('aes-256-gcm', keyBytes(), Buffer.from(ivText, 'base64url'));
  decipher.setAuthTag(Buffer.from(tagText, 'base64url'));
  return Buffer.concat([decipher.update(Buffer.from(dataText, 'base64url')), decipher.final()]).toString('utf8');
}

export function hasEncryptionKey() {
  try { keyBytes(); return true; } catch { return false; }
}

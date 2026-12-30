/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Server-side AES-256-GCM encryption & masking for member bank account numbers and PAN.
 * - Encryption key MUST come from `process.env.BANK_ENCRYPTION_KEY` (32 bytes hex or base64).
 * - Never logs or returns plaintext account numbers / PAN in default API views.
 * - Never hardcodes encryption keys or falls back to weak static keys in production.
 */

import crypto from 'node:crypto';

const IFSC_REGEX = /^[A-Z]{4}0[A-Z0-9]{6}$/;
const PAN_REGEX = /^[A-Z]{5}[0-9]{4}[A-Z]$/;
const ACCOUNT_NUMBER_REGEX = /^\d{9,18}$/;

export function isValidIfsc(ifsc: string): boolean {
  return IFSC_REGEX.test(String(ifsc || '').trim().toUpperCase());
}

export function isValidPan(pan: string): boolean {
  return PAN_REGEX.test(String(pan || '').trim().toUpperCase());
}

export function isValidBankAccountNumber(acct: string): boolean {
  return ACCOUNT_NUMBER_REGEX.test(String(acct || '').trim());
}

export function maskAccountNumber(acct: string): string {
  const digits = String(acct || '').replace(/\D/g, '');
  if (digits.length <= 4) return 'XXXX';
  return `${'X'.repeat(digits.length - 4)}${digits.slice(-4)}`;
}

export function maskPan(pan: string | null | undefined): string | null {
  const clean = String(pan || '').trim().toUpperCase();
  if (clean.length !== 10) return null;
  return `${clean.slice(0, 2)}XXXX${clean.slice(6)}`;
}

function resolveEncryptionKey(): Buffer {
  const raw = (process.env.BANK_ENCRYPTION_KEY || '').trim();
  if (!raw) {
    throw new Error('BANK_ENCRYPTION_KEY_MISSING: Server environment variable BANK_ENCRYPTION_KEY (32-byte hex or base64) is required to encrypt or decrypt sensitive bank/KYC records.');
  }
  if (/^[0-9a-fA-F]{64}$/.test(raw)) {
    return Buffer.from(raw, 'hex');
  }
  const b64 = Buffer.from(raw, 'base64');
  if (b64.length === 32) {
    return b64;
  }
  throw new Error('BANK_ENCRYPTION_KEY_INVALID: BANK_ENCRYPTION_KEY must decode to exactly 32 bytes (64 hex chars or 32-byte base64).');
}

export function encryptSensitiveField(plaintext: string, keyOverride?: Buffer): string {
  const value = String(plaintext || '').trim();
  if (!value) {
    throw new Error('Cannot encrypt empty sensitive field.');
  }
  const key = keyOverride ?? resolveEncryptionKey();
  if (key.length !== 32) {
    throw new Error('Encryption key must be exactly 32 bytes.');
  }
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const ciphertext = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return `v1:${iv.toString('base64')}:${authTag.toString('base64')}:${ciphertext.toString('base64')}`;
}

export function decryptSensitiveField(encoded: string, keyOverride?: Buffer): string {
  const parts = String(encoded || '').split(':');
  if (parts.length !== 4 || parts[0] !== 'v1') {
    throw new Error('Malformed encrypted payload.');
  }
  const key = keyOverride ?? resolveEncryptionKey();
  if (key.length !== 32) {
    throw new Error('Encryption key must be exactly 32 bytes.');
  }
  const iv = Buffer.from(parts[1], 'base64');
  const authTag = Buffer.from(parts[2], 'base64');
  const ciphertext = Buffer.from(parts[3], 'base64');
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(authTag);
  const plain = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  return plain.toString('utf8');
}

export function hashSensitiveIdentifier(value: string): string {
  return crypto.createHash('sha256').update(String(value || '').trim().toUpperCase(), 'utf8').digest('hex');
}

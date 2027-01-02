/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Server-side cryptographic helpers (zero native deps, Node built-in crypto).
 * Uses memory-hard scrypt (N=16384, r=8, p=1, 64-byte key) with random per-password salt
 * and constant-time comparison. Never accepts legacy browser SHA-256 hashes.
 */

import crypto from 'node:crypto';

const SCRYPT_N = 16384;
const SCRYPT_R = 8;
const SCRYPT_P = 1;
const SCRYPT_KEYLEN = 64;
const SCRYPT_MAXMEM = 64 * 1024 * 1024;

export function roundMoney(value: number): number {
  const num = Number(value);
  if (!Number.isFinite(num)) return 0;
  return Math.round((num + Number.EPSILON) * 100) / 100;
}

export function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(value, 'utf8').digest('hex');
}

export function generateOpaqueToken(byteLength = 32): string {
  return crypto.randomBytes(byteLength).toString('base64url');
}

export function generateId(prefix: string): string {
  return `${prefix}-${Date.now()}-${crypto.randomBytes(8).toString('hex')}`;
}

export function timingSafeEqualHex(a: string, b: string): boolean {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export async function hashPasswordScrypt(password: string): Promise<string> {
  if (typeof password !== 'string' || password.length < 8) {
    throw new Error('Password must be at least 8 characters long.');
  }
  const salt = crypto.randomBytes(16);
  const derived = await new Promise<Buffer>((resolve, reject) => {
    crypto.scrypt(
      password,
      salt,
      SCRYPT_KEYLEN,
      { N: SCRYPT_N, r: SCRYPT_R, p: SCRYPT_P, maxmem: SCRYPT_MAXMEM },
      (err, key) => (err ? reject(err) : resolve(key))
    );
  });
  return `$scrypt$n=${SCRYPT_N},r=${SCRYPT_R},p=${SCRYPT_P}$${salt.toString('hex')}$${derived.toString('hex')}`;
}

export async function verifyPasswordScrypt(
  password: string,
  storedHash: string | null | undefined
): Promise<boolean> {
  if (!password || !storedHash || typeof storedHash !== 'string') return false;
  // Explicitly reject legacy browser-stored SHA-256 hashes or malformed strings
  if (!storedHash.startsWith('$scrypt$')) return false;

  const parts = storedHash.split('$');
  // ["", "scrypt", "n=...,r=...,p=...", "<saltHex>", "<hashHex>"]
  if (parts.length !== 5) return false;
  const paramStr = parts[2];
  const saltHex = parts[3];
  const expectedHex = parts[4];
  if (!/^[0-9a-f]+$/i.test(saltHex) || !/^[0-9a-f]+$/i.test(expectedHex)) return false;

  const params = new Map<string, number>();
  for (const seg of paramStr.split(',')) {
    const [k, v] = seg.split('=');
    const num = Number(v);
    if (!k || !Number.isInteger(num) || num <= 0) return false;
    params.set(k, num);
  }
  const n = params.get('n') ?? 0;
  const r = params.get('r') ?? 0;
  const p = params.get('p') ?? 0;
  if (n < 1024 || r < 1 || p < 1 || n > 131072) return false;

  const salt = Buffer.from(saltHex, 'hex');
  const expected = Buffer.from(expectedHex, 'hex');
  if (expected.length < 32) return false;

  const derived = await new Promise<Buffer>((resolve, reject) => {
    crypto.scrypt(
      password,
      salt,
      expected.length,
      { N: n, r, p, maxmem: SCRYPT_MAXMEM },
      (err, key) => (err ? reject(err) : resolve(key))
    );
  });
  return crypto.timingSafeEqual(derived, expected);
}

export async function hashActivationCode(code: string): Promise<string> {
  return hashPasswordScrypt(`act:${code.trim().toUpperCase()}`);
}

export async function verifyActivationCode(
  code: string,
  storedHash: string | null | undefined
): Promise<boolean> {
  if (!code || !storedHash) return false;
  return verifyPasswordScrypt(`act:${code.trim().toUpperCase()}`, storedHash);
}

/**
 * Generates a high-entropy (120-bit) single-use owner recovery challenge code
 * formatted in 4-character groups with visually ambiguous characters excluded.
 */
export function generateAdminRecoveryCode(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const totalLen = 24;
  const max = Math.floor(256 / alphabet.length) * alphabet.length;
  const chars: string[] = [];
  while (chars.length < totalLen) {
    const byte = crypto.randomBytes(1)[0];
    if (byte >= max) continue;
    chars.push(alphabet[byte % alphabet.length]);
  }
  return chars.join('').match(/.{1,4}/g)!.join('-');
}

export function normalizeAdminRecoveryCode(code: string): string {
  return String(code || '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '');
}

/**
 * Domain-separated scrypt hash for one-time Admin recovery challenges.
 * Cannot be replayed as customer activation code or login password hash.
 */
export async function hashAdminRecoveryCode(code: string): Promise<string> {
  const normalized = normalizeAdminRecoveryCode(code);
  if (normalized.length < 16) {
    throw new Error('Admin recovery code must be at least 16 alphanumeric characters.');
  }
  return hashPasswordScrypt(`admin-recovery:${normalized}`);
}

export async function verifyAdminRecoveryCode(
  code: string,
  storedHash: string | null | undefined
): Promise<boolean> {
  const normalized = normalizeAdminRecoveryCode(code);
  if (normalized.length < 16 || !storedHash) return false;
  return verifyPasswordScrypt(`admin-recovery:${normalized}`, storedHash);
}

/**
 * Generates a cryptographically strong temporary password containing uppercase,
 * lowercase, digits, and a symbol, omitting visually ambiguous characters (0/O, 1/l/I).
 */
export function generateTemporaryPassword(length = 12): string {
  const safeLen = Math.max(10, Math.min(32, Math.floor(length)));
  const upper = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const lower = 'abcdefghijkmnopqrstuvwxyz';
  const digits = '23456789';
  const symbols = '@#$%&*!?';
  const all = upper + lower + digits + symbols;

  const pick = (charset: string): string => {
    const buf = crypto.randomBytes(1);
    // Rejection-sample to avoid modulo bias
    const max = Math.floor(256 / charset.length) * charset.length;
    let byte = buf[0];
    while (byte >= max) {
      byte = crypto.randomBytes(1)[0];
    }
    return charset[byte % charset.length];
  };

  const chars: string[] = [pick(upper), pick(lower), pick(digits), pick(symbols)];
  while (chars.length < safeLen) {
    chars.push(pick(all));
  }

  // Fisher-Yates shuffle using crypto.randomBytes
  for (let i = chars.length - 1; i > 0; i--) {
    const max = Math.floor(256 / (i + 1)) * (i + 1);
    let byte = crypto.randomBytes(1)[0];
    while (byte >= max) {
      byte = crypto.randomBytes(1)[0];
    }
    const j = byte % (i + 1);
    const tmp = chars[i];
    chars[i] = chars[j];
    chars[j] = tmp;
  }

  return chars.join('');
}


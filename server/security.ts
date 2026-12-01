import { createHash, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';

const SCRYPT = { N: 16384, r: 8, p: 1, keylen: 64, maxmem: 64 * 1024 * 1024 } as const;

const BASE32 = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

export function hashPassword(password: string): { hash: string; salt: string } {
  const salt = randomBytes(16);
  const hash = scryptSync(password, salt, SCRYPT.keylen, SCRYPT);
  return { hash: hash.toString('hex'), salt: salt.toString('hex') };
}

export function verifyPassword(password: string, saltHex: string, hashHex: string): boolean {
  let salt: Buffer;
  let expected: Buffer;
  try {
    salt = Buffer.from(saltHex, 'hex');
    expected = Buffer.from(hashHex, 'hex');
  } catch {
    return false;
  }
  if (salt.length === 0 || expected.length === 0) return false;
  const actual = scryptSync(password, salt, expected.length, SCRYPT);
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

export function sha256Hex(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('hex');
}

export function randomToken(bytes = 32): string {
  return randomBytes(bytes).toString('base64url');
}

/** Человекочитаемый код без неоднозначных символов (Crockford base32). */
export function randomCode(length: number): string {
  const bytes = randomBytes(length);
  let out = '';
  for (let i = 0; i < length; i += 1) {
    out += BASE32[(bytes[i] ?? 0) & 31];
  }
  return out;
}

export function randomBoxToken(): string {
  return randomCode(10);
}

export function randomPassword(): string {
  return randomCode(12);
}

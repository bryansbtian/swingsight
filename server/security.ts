import {
  createHash,
  createHmac,
  randomBytes,
  scrypt as scryptCallback,
  timingSafeEqual,
} from 'node:crypto';
import { promisify } from 'node:util';

const scrypt = promisify(scryptCallback);
export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}
export function newToken(): string {
  return randomBytes(32).toString('hex');
}
export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16).toString('hex');
  const derived = (await scrypt(password, salt, 64)) as Buffer;
  return `${salt}:${derived.toString('hex')}`;
}
export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [salt, key] = stored.split(':');
  if (!salt || !key || !/^[a-f0-9]{128}$/.test(key)) {
    return false;
  }
  const derived = (await scrypt(password, salt, 64)) as Buffer;
  return timingSafeEqual(derived, Buffer.from(key, 'hex'));
}
export function signMedia(
  secret: string,
  userId: string,
  shotId: string,
  kind: string,
  expires: number,
): string {
  return createHmac('sha256', secret)
    .update(`${userId}:${shotId}:${kind}:${expires}`)
    .digest('hex');
}
export function verifyMedia(
  secret: string,
  userId: string,
  shotId: string,
  kind: string,
  expires: number,
  signature: string,
  now = Date.now(),
): boolean {
  if (
    !Number.isSafeInteger(expires) ||
    expires < now ||
    expires > now + 301000 ||
    !/^[a-f0-9]{64}$/.test(signature)
  ) {
    return false;
  }
  return timingSafeEqual(
    Buffer.from(signature, 'hex'),
    Buffer.from(signMedia(secret, userId, shotId, kind, expires), 'hex'),
  );
}
export function parseRange(
  header: string | undefined,
  size: number,
): { start: number; end: number } | null {
  if (!header) {
    return null;
  }
  const match = /^bytes=(\d*)-(\d*)$/.exec(header);
  if (!match || (!match[1] && !match[2])) {
    throw new Error('Invalid range');
  }
  let start = 0;
  let end = size - 1;
  if (match[1]) {
    start = Number(match[1]);
    if (match[2]) {
      end = Math.min(Number(match[2]), size - 1);
    }
  } else {
    start = Math.max(0, size - Number(match[2]));
  }
  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start > end || start >= size) {
    throw new Error('Invalid range');
  }
  return { start, end };
}

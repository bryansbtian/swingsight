import { describe, expect, it } from 'vitest';
import {
  hashPassword,
  hashToken,
  newToken,
  parseRange,
  signMedia,
  verifyMedia,
  verifyPassword,
} from '../server/security';
import {
  credentialsSchema,
  registrationSchema,
  roiSchema,
  shotQuerySchema,
  uploadSchema,
  predictionSchema,
} from '../shared/contracts';
import { cn } from '../src/lib/utils';

describe('Credential And Media Security', () => {
  it('salts password hashes and rejects incorrect passwords and malformed hashes', async () => {
    const password = 'testing-only-long-passphrase';
    const a = await hashPassword(password);
    const b = await hashPassword(password);
    expect(a).not.toBe(b);
    expect(a).not.toContain(password);
    expect(await verifyPassword(password, a)).toBe(true);
    expect(await verifyPassword('incorrect-password', a)).toBe(false);
    expect(await verifyPassword(password, '')).toBe(false);
    expect(await verifyPassword(password, 'salt:bad')).toBe(false);
    expect(await verifyPassword(password, ':')).toBe(false);
  });
  it('creates independent session tokens and stores only deterministic digests', () => {
    const token = newToken();
    expect(token).toMatch(/^[a-f0-9]{64}$/);
    expect(newToken()).not.toBe(token);
    expect(hashToken(token)).not.toBe(token);
    expect(hashToken(token)).toBe(hashToken(token));
  });
  it('binds media signatures to owner, shot, purpose and a short expiry', () => {
    const now = Date.now();
    const expiry = now + 300000;
    const signature = signMedia('test-only-key', 'user-a', 'shot-a', 'source', expiry);
    expect(verifyMedia('test-only-key', 'user-a', 'shot-a', 'source', expiry, signature, now)).toBe(
      true,
    );
    for (const [user, shot, kind] of [
      ['user-b', 'shot-a', 'source'],
      ['user-a', 'shot-b', 'source'],
      ['user-a', 'shot-a', 'annotated'],
    ]) {
      expect(verifyMedia('test-only-key', user!, shot!, kind!, expiry, signature, now)).toBe(false);
    }
    expect(
      verifyMedia('test-only-key', 'user-a', 'shot-a', 'source', now - 1, signature, now),
    ).toBe(false);
    expect(
      verifyMedia('test-only-key', 'user-a', 'shot-a', 'source', now + 302000, signature, now),
    ).toBe(false);
    expect(verifyMedia('test-only-key', 'user-a', 'shot-a', 'source', expiry, 'bad', now)).toBe(
      false,
    );
    expect(
      verifyMedia('test-only-key', 'user-a', 'shot-a', 'source', expiry + 0.5, signature, now),
    ).toBe(false);
    expect(verifyMedia('wrong-key', 'user-a', 'shot-a', 'source', expiry, signature, now)).toBe(
      false,
    );
  });
  it('supports browser byte ranges and rejects malformed and unsatisfiable requests', () => {
    expect(parseRange(undefined, 100)).toBeNull();
    expect(parseRange('bytes=10-20', 100)).toEqual({ start: 10, end: 20 });
    expect(parseRange('bytes=80-', 100)).toEqual({ start: 80, end: 99 });
    expect(parseRange('bytes=-10', 100)).toEqual({ start: 90, end: 99 });
    expect(parseRange('bytes=-200', 100)).toEqual({ start: 0, end: 99 });
    expect(parseRange('bytes=80-200', 100)).toEqual({ start: 80, end: 99 });
    for (const value of [
      'bytes=100-',
      'bytes=30-20',
      'bytes=-0',
      'bytes=-',
      'bytes=1-2,3-4',
      'bad',
      'bytes=999999999999999999-',
      'bytes=0-',
    ]) {
      let size = 100;
      if (value === 'bytes=0-') {
        size = 0;
      }
      expect(() => parseRange(value, size)).toThrow('Invalid range');
    }
  });
});
describe('Request Contracts', () => {
  it('normalizes emails and enforces strict registration input', () => {
    expect(
      credentialsSchema.parse({ email: 'Golf@Example.com', password: 'long-enough-password' })
        .email,
    ).toBe('golf@example.com');
    expect(
      registrationSchema.safeParse({ email: 'a@example.com', password: 'short', name: 'A' })
        .success,
    ).toBe(false);
    expect(
      registrationSchema.safeParse({
        email: 'a@example.com',
        password: 'long-enough-password',
        name: ' ',
        admin: true,
      }).success,
    ).toBe(false);
  });
  it('limits normalized ROI and prevents unrecognized upload fields', () => {
    expect(uploadSchema.parse({ clubId: '7-iron' }).roi).toBeNull();
    expect(roiSchema.safeParse({ x: 1.1, y: 0.5, radius: 0.04 }).success).toBe(false);
    expect(uploadSchema.safeParse({ clubId: '../file', owner: 'someone-else' }).success).toBe(
      false,
    );
  });
  it('validates date ordering, calendar dates and bounded pagination', () => {
    expect(shotQuerySchema.parse({}).page).toBe(1);
    expect(shotQuerySchema.safeParse({ from: '2026-02-31' }).success).toBe(false);
    expect(shotQuerySchema.safeParse({ from: '2026-02-02', to: '2026-01-01' }).success).toBe(false);
    expect(shotQuerySchema.safeParse({ from: '2026-01-01', to: '2026-02-02' }).success).toBe(true);
    expect(shotQuerySchema.safeParse({ to: '2026-02-02' }).success).toBe(true);
    expect(shotQuerySchema.safeParse({ page: '0' }).success).toBe(false);
  });
});
describe('Typography Tokens', () => {
  it.each(['title', 'label', 'body', 'caption'])(
    'preserves the %s type token alongside ink colors',
    (token) => {
      expect(cn(`text-${token}`, 'text-ink')).toBe(`text-${token} text-ink`);
      expect(cn('text-ink-subtle', `text-${token}`)).toBe(`text-ink-subtle text-${token}`);
    },
  );
  it('resolves competing type tokens without dropping color', () => {
    expect(cn('text-title text-ink', 'text-label')).toBe('text-ink text-label');
    expect(cn('control-lg h-20', { hidden: false, flex: true })).toBe('control-lg h-20 flex');
  });
});

describe('Honest Prediction Contracts', () => {
  const unavailable = {
    status: 'model_unavailable',
    carryYards: null,
    modelVersion: null,
    interval: null,
    reason: 'Test fixture only.',
  };
  const available = {
    status: 'available',
    carryYards: 100,
    modelVersion: 'synthetic-test-only',
    interval: null,
    reason: 'Test fixture only.',
  };
  it('accepts abstention and versioned estimates with optional valid intervals', () => {
    expect(predictionSchema.safeParse(unavailable).success).toBe(true);
    expect(predictionSchema.safeParse(available).success).toBe(true);
    expect(
      predictionSchema.safeParse({
        ...available,
        interval: { lower: 90, upper: 110, coverage: 0.9 },
      }).success,
    ).toBe(true);
  });
  it('rejects estimates without a model and numbers on unavailable predictions', () => {
    expect(predictionSchema.safeParse({ ...available, modelVersion: null }).success).toBe(false);
    expect(predictionSchema.safeParse({ ...available, carryYards: null }).success).toBe(false);
    expect(predictionSchema.safeParse({ ...unavailable, carryYards: 100 }).success).toBe(false);
    expect(
      predictionSchema.safeParse({
        ...unavailable,
        interval: { lower: 90, upper: 110, coverage: 0.9 },
      }).success,
    ).toBe(false);
  });
  it('rejects reversed intervals and intervals that exclude the estimate', () => {
    expect(
      predictionSchema.safeParse({
        ...available,
        interval: { lower: 110, upper: 90, coverage: 0.9 },
      }).success,
    ).toBe(false);
    expect(
      predictionSchema.safeParse({
        ...available,
        interval: { lower: 80, upper: 90, coverage: 0.9 },
      }).success,
    ).toBe(false);
  });
});

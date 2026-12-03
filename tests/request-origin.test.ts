import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../server/app';
import { loadConfig } from '../server/config';
import { createPool } from '../server/db';

describe.each(['development', 'production'] as const)('%s Request Origins', (environment) => {
  const pool = createPool('postgresql://unused:unused@127.0.0.1:1/unused');
  let app: FastifyInstance;
  let directory: string;
  let appOrigin = 'http://localhost:3001';
  if (environment === 'production') {
    appOrigin = 'https://localhost:3001';
  }

  beforeAll(async () => {
    directory = await mkdtemp(path.join(tmpdir(), 'swingsight-origin-'));
    app = await buildApp(
      loadConfig({
        NODE_ENV: environment,
        APP_ORIGIN: appOrigin,
        DEV_APP_ORIGIN: 'http://localhost:5173',
        DATABASE_URL: 'postgresql://unused:unused@127.0.0.1:1/unused',
        STORAGE_DIR: directory,
        MEDIA_SIGNING_SECRET: 'test-only-signing-secret-at-least-32-chars',
      }),
      pool,
    );
    await app.ready();
    app.log.level = 'silent';
  });

  afterAll(async () => {
    await app.close();
    await pool.end();
    await rm(directory, { recursive: true, force: true });
  });

  it.each(['localhost', '127.0.0.1', '[::1]'])(
    'permits the configured host and development loopback alias %s',
    async (hostname) => {
      const origin = new URL(appOrigin);
      origin.hostname = hostname;
      const response = await app.inject({
        method: 'POST',
        url: '/api/auth/register',
        headers: { origin: origin.origin, 'x-swingsight-request': '1' },
        payload: {},
        remoteAddress: hostname,
      });
      let expectedStatus = 403;
      if (environment === 'development' || hostname === 'localhost') {
        expectedStatus = 400;
      }
      expect(response.statusCode).toBe(expectedStatus);
      if (expectedStatus === 400) {
        expect(response.json()).toMatchObject({ error: 'Please check your input.' });
      } else {
        expect(response.json()).toEqual({ error: 'Request origin could not be verified.' });
      }
    },
  );

  it.each(['localhost', '127.0.0.1', '[::1]'])(
    'permits the explicit development frontend through %s only in development',
    async (hostname) => {
      const response = await app.inject({
        method: 'POST',
        url: '/api/auth/register',
        headers: {
          origin: `http://${hostname}:5173`,
          'x-swingsight-request': '1',
        },
        payload: {},
        remoteAddress: hostname,
      });
      let expectedStatus = 403;
      if (environment === 'development') {
        expectedStatus = 400;
      }
      expect(response.statusCode).toBe(expectedStatus);
      if (environment === 'development') {
        expect(response.json()).toMatchObject({ error: 'Please check your input.' });
      } else {
        expect(response.json()).toEqual({ error: 'Request origin could not be verified.' });
      }
    },
  );

  it.each([
    undefined,
    'null',
    'http://localhost:5174',
    'http://127.0.0.1:3002',
    'https://attacker.invalid',
    'http://localhost.attacker.invalid:3001',
    'http://192.168.1.2:3001',
  ])('rejects an unapproved origin %s', async (origin) => {
    const headers: Record<string, string> = { 'x-swingsight-request': '1' };
    if (origin !== undefined) {
      headers.origin = origin;
    }
    const response = await app.inject({
      method: 'POST',
      url: '/api/auth/register',
      headers,
      payload: {},
    });
    expect(response.statusCode).toBe(403);
    expect(response.json()).toEqual({ error: 'Request origin could not be verified.' });
  });

  it('requires the custom request header even from the configured origin', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/api/auth/register',
      headers: { origin: appOrigin },
      payload: {},
    });
    expect(response.statusCode).toBe(403);
  });
});

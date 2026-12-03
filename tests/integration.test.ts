import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdtemp, readFile, rm, writeFile, utimes } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../server/app';
import { createPool } from '../server/db';
import { loadConfig } from '../server/config';
import { resultSchema } from '../shared/contracts';
import { runRetention } from '../server/retention-service';

const databaseUrl = process.env.TEST_DATABASE_URL;
describe.skipIf(!databaseUrl)('PostgreSQL API Integration', () => {
  const pool = createPool(databaseUrl ?? '');
  let app: FastifyInstance;
  let directory: string;
  const ids: string[] = [];
  const origin = 'http://localhost:5173';
  const headers = { origin, 'x-swingsight-request': '1' };
  const suffix = randomUUID();
  const password = 'test-only-long-password';
  let ownerCookie = '';
  let otherCookie = '';
  let shotId = '';
  beforeAll(async () => {
    if (!new URL(databaseUrl ?? '').pathname.endsWith('_test')) {
      throw new Error('Use a dedicated database name ending in _test.');
    }
    directory = await mkdtemp(path.join(tmpdir(), 'swingsight-test-'));
    app = await buildApp(
      loadConfig({
        NODE_ENV: 'test',
        DATABASE_URL: databaseUrl,
        STORAGE_DIR: directory,
        MEDIA_SIGNING_SECRET: 'test-only-signing-secret-at-least-32-chars',
        APP_ORIGIN: origin,
        MAX_UPLOAD_BYTES: '1024',
      }),
      pool,
    );
    await app.ready();
  });
  afterAll(async () => {
    for (const id of ids) {
      await pool.query('DELETE FROM users WHERE id=$1', [id]);
    }
    if (app) {
      await app.close();
    }
    await pool.end();
    if (directory) {
      await rm(directory, { recursive: true, force: true });
    }
  });
  async function register(name: string) {
    const response = await app.inject({
      method: 'POST',
      url: '/api/auth/register',
      headers,
      payload: { email: `${name}-${suffix}@example.com`, name, password },
    });
    expect(response.statusCode).toBe(201);
    ids.push(response.json<{ user: { id: string } }>().user.id);
    return String(response.headers['set-cookie']).split(';')[0] ?? '';
  }
  function multipart(file: Buffer, name = 'test.mp4', metadata = '{"clubId":"7-iron","roi":null}') {
    const boundary = `test-${randomUUID()}`;
    const payload = Buffer.concat([
      Buffer.from(
        `--${boundary}\r\nContent-Disposition: form-data; name="metadata"\r\n\r\n${metadata}\r\n--${boundary}\r\nContent-Disposition: form-data; name="video"; filename="${name}"\r\nContent-Type: video/mp4\r\n\r\n`,
      ),
      file,
      Buffer.from(`\r\n--${boundary}--\r\n`),
    ]);
    return {
      payload,
      headers: {
        ...headers,
        cookie: ownerCookie,
        'content-type': `multipart/form-data; boundary=${boundary}`,
      },
    };
  }
  const containerHeader = Buffer.from([
    0, 0, 0, 24, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d, 0, 0, 2, 0, 0x69, 0x73, 0x6f, 0x6d,
    0x6d, 0x70, 0x34, 0x31,
  ]);
  it('rejects unauthenticated access and cross-origin mutations', async () => {
    expect((await app.inject('/api/shots')).statusCode).toBe(401);
    expect(
      (await app.inject({ method: 'POST', url: '/api/auth/register', payload: {} })).statusCode,
    ).toBe(403);
    expect(
      (
        await app.inject({
          method: 'POST',
          url: '/api/auth/register',
          headers: { ...headers, origin: 'https://attacker.invalid' },
          payload: {},
        })
      ).statusCode,
    ).toBe(403);
    expect(
      (
        await app.inject({
          method: 'POST',
          url: '/api/auth/register',
          headers,
          payload: { email: 'invalid' },
        })
      ).statusCode,
    ).toBe(400);
  });
  it('registers isolated accounts, hashes sessions and validates login', async () => {
    ownerCookie = await register('owner');
    otherCookie = await register('other');
    const me = await app.inject({ url: '/api/auth/me', headers: { cookie: ownerCookie } });
    expect(me.json<{ user: { name: string } }>().user.name).toBe('owner');
    const session = await pool.query('SELECT token_hash FROM auth_sessions WHERE user_id=$1', [
      ids[0],
    ]);
    expect(session.rows[0].token_hash).not.toBe(ownerCookie.split('=')[1]);
    expect(
      (
        await app.inject({
          method: 'POST',
          url: '/api/auth/login',
          headers,
          payload: { email: `owner-${suffix}@example.com`, password: 'incorrect-long-passphrase' },
        })
      ).statusCode,
    ).toBe(401);
    expect(
      (
        await app.inject({
          method: 'POST',
          url: '/api/auth/login',
          headers,
          payload: { email: `owner-${suffix}@example.com`, password },
        })
      ).statusCode,
    ).toBe(200);
  });
  it('rejects disguised uploads, invalid metadata, and oversized files', async () => {
    expect(
      (
        await app.inject({
          method: 'POST',
          url: '/api/shots',
          ...multipart(Buffer.from('this is not a video')),
        })
      ).statusCode,
    ).toBe(415);
    expect(
      (
        await app.inject({
          method: 'POST',
          url: '/api/shots',
          ...multipart(containerHeader, 'payload.html'),
        })
      ).statusCode,
    ).toBe(400);
    expect(
      (
        await app.inject({
          method: 'POST',
          url: '/api/shots',
          ...multipart(containerHeader, 'test.mp4', '{"clubId":"../no"}'),
        })
      ).statusCode,
    ).toBe(400);
    expect(
      (
        await app.inject({
          method: 'POST',
          url: '/api/shots',
          ...multipart(Buffer.concat([containerHeader, Buffer.alloc(2048)])),
        })
      ).statusCode,
    ).toBe(413);
  });
  it('saves a private video and queues work without blocking the upload request', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/api/shots',
      ...multipart(containerHeader),
    });
    expect(response.statusCode).toBe(202);
    shotId = response.json<{ id: string }>().id;
    const jobs = await pool.query('SELECT state FROM analysis_jobs WHERE shot_id=$1', [shotId]);
    expect(jobs.rows[0].state).toBe('queued');
    expect(
      (await app.inject({ url: `/api/shots/${shotId}`, headers: { cookie: otherCookie } }))
        .statusCode,
    ).toBe(404);
    const history = (
      await app.inject({ url: '/api/shots?club=7-iron', headers: { cookie: ownerCookie } })
    ).json<{ total: number }>();
    expect(history.total).toBe(1);
    expect(history).toMatchObject({ shots: [{ id: shotId, carryYards: null }] });
    expect(history).not.toHaveProperty('shots.0.result');
  });
  it('enforces media ownership, signature integrity, expiry and range requests', async () => {
    expect(
      (await app.inject({ url: `/api/shots/${shotId}/media`, headers: { cookie: otherCookie } }))
        .statusCode,
    ).toBe(404);
    const media = await app.inject({
      url: `/api/shots/${shotId}/media`,
      headers: { cookie: ownerCookie },
    });
    const url = media.json<{ url: string }>().url;
    const full = await app.inject({ url, headers: { cookie: ownerCookie } });
    expect(full.rawPayload).toEqual(containerHeader);
    expect((await app.inject({ url, headers: { cookie: otherCookie } })).statusCode).toBe(403);
    expect(
      (await app.inject({ url: `${url}x`, headers: { cookie: ownerCookie } })).statusCode,
    ).toBe(403);
    const partial = await app.inject({ url, headers: { cookie: ownerCookie, range: 'bytes=0-7' } });
    expect(partial.statusCode).toBe(206);
    expect(partial.rawPayload).toHaveLength(8);
    expect(
      (await app.inject({ url, headers: { cookie: ownerCookie, range: 'bytes=999-' } })).statusCode,
    ).toBe(416);
    expect(
      (
        await app.inject({
          url: `/api/shots/${shotId}/media?kind=annotated`,
          headers: { cookie: ownerCookie },
        })
      ).statusCode,
    ).toBe(404);
  });
  it('keeps unavailable predictions out of analytics and supports failed-job retry', async () => {
    const analytics = (
      await app.inject({ url: '/api/analytics', headers: { cookie: ownerCookie } })
    ).json<{ averageCarry: number | null; predictedShots: number }>();
    expect(analytics.averageCarry).toBeNull();
    expect(analytics.predictedShots).toBe(0);
    await pool.query("UPDATE shots SET status='failed' WHERE id=$1", [shotId]);
    await pool.query("UPDATE analysis_jobs SET state='failed',attempts=3 WHERE shot_id=$1", [
      shotId,
    ]);
    expect(
      (
        await app.inject({
          method: 'POST',
          url: `/api/shots/${shotId}/retry`,
          headers: { ...headers, cookie: otherCookie },
          payload: {},
        })
      ).statusCode,
    ).toBe(409);
    expect(
      (
        await app.inject({
          method: 'POST',
          url: `/api/shots/${shotId}/retry`,
          headers: { ...headers, cookie: ownerCookie },
          payload: {},
        })
      ).statusCode,
    ).toBe(200);
    expect(
      (await pool.query('SELECT attempts FROM analysis_jobs WHERE shot_id=$1', [shotId])).rows[0]
        .attempts,
    ).toBe(0);
  });
  it('rejects unsupported result payloads instead of showing fabricated estimates', () => {
    expect(
      resultSchema.safeParse({ prediction: { status: 'available', carryYards: 250 } }).success,
    ).toBe(false);
  });
  it('enforces the active-job quota and bounds manual retries', async () => {
    const sessionId = (await pool.query('SELECT session_id FROM shots WHERE id=$1', [shotId]))
      .rows[0].session_id as string;
    const extraIds: string[] = [];
    try {
      for (let index = 0; index < 4; index++) {
        const id = randomUUID();
        extraIds.push(id);
        await pool.query(
          "INSERT INTO shots(id,user_id,session_id,club_id) VALUES($1,$2,$3,'7-iron')",
          [id, ids[0], sessionId],
        );
      }
      const limited = await app.inject({
        method: 'POST',
        url: '/api/shots',
        ...multipart(containerHeader),
      });
      expect(limited.statusCode).toBe(429);
    } finally {
      for (const id of extraIds) {
        await pool.query('DELETE FROM shots WHERE id=$1 AND user_id=$2', [id, ids[0]]);
      }
    }
    await pool.query("UPDATE shots SET status='failed' WHERE id=$1", [shotId]);
    await pool.query("UPDATE analysis_jobs SET state='failed',manual_retries=3 WHERE shot_id=$1", [
      shotId,
    ]);
    expect(
      (
        await app.inject({
          method: 'POST',
          url: `/api/shots/${shotId}/retry`,
          headers: { ...headers, cookie: ownerCookie },
          payload: {},
        })
      ).statusCode,
    ).toBe(409);
  });
  it('deletes owned data and files and rejects unauthorized deletion', async () => {
    const key = (await pool.query('SELECT storage_key FROM videos WHERE shot_id=$1', [shotId]))
      .rows[0].storage_key as string;
    expect((await readFile(path.join(directory, key))).length).toBeGreaterThan(0);
    expect(
      (
        await app.inject({
          method: 'DELETE',
          url: `/api/shots/${shotId}`,
          headers: { ...headers, cookie: otherCookie },
        })
      ).statusCode,
    ).toBe(404);
    expect(
      (
        await app.inject({
          method: 'DELETE',
          url: `/api/shots/${shotId}`,
          headers: { ...headers, cookie: ownerCookie },
        })
      ).statusCode,
    ).toBe(200);
    await expect(readFile(path.join(directory, key))).rejects.toThrow();
    expect(
      (await pool.query('SELECT 1 FROM analysis_jobs WHERE shot_id=$1', [shotId])).rowCount,
    ).toBe(0);
    expect(
      (
        await app.inject({
          method: 'DELETE',
          url: '/api/account',
          headers: { ...headers, cookie: otherCookie },
          payload: { password: 'incorrect' },
        })
      ).statusCode,
    ).toBe(401);
    expect(
      (
        await app.inject({
          method: 'DELETE',
          url: '/api/account',
          headers: { ...headers, cookie: otherCookie },
          payload: { password },
        })
      ).statusCode,
    ).toBe(200);
    expect(
      (await app.inject({ url: '/api/auth/me', headers: { cookie: otherCookie } })).statusCode,
    ).toBe(401);
  });
  it('sets protective headers and serves real database health', async () => {
    const response = await app.inject('/api/health');
    expect(response.statusCode).toBe(200);
    expect(response.headers['x-content-type-options']).toBe('nosniff');
    expect(response.headers['cache-control']).toBe('no-store');
    expect(response.headers['content-security-policy']).toContain("object-src 'none'");
    await writeFile(path.join(directory, 'cleanup-test'), 'no customer data');
  });
  it('revokes expired playback, ends expired jobs and sweeps old orphans without deleting new files', async () => {
    const id = randomUUID();
    const sessionId = (
      await pool.query('SELECT id FROM practice_sessions WHERE user_id=$1 LIMIT 1', [ids[0]])
    ).rows[0].id as string;
    const key = `${id}.source`;
    await pool.query("INSERT INTO shots(id,user_id,session_id,club_id) VALUES($1,$2,$3,'7-iron')", [
      id,
      ids[0],
      sessionId,
    ]);
    await pool.query(
      "INSERT INTO videos(shot_id,storage_key,bytes,mime_type,expires_at) VALUES($1,$2,24,'video/mp4',now()-interval '1 day')",
      [id, key],
    );
    await pool.query('INSERT INTO analysis_jobs(id,shot_id) VALUES($1,$2)', [randomUUID(), id]);
    await writeFile(path.join(directory, key), containerHeader);
    const orphan = path.join(directory, 'old-orphan.source');
    const recent = path.join(directory, 'recent-upload.source');
    await writeFile(orphan, 'test-only-old-orphan');
    await writeFile(recent, 'test-only-in-flight-upload');
    const oldTime = new Date(Date.now() - 172800000);
    await utimes(orphan, oldTime, oldTime);
    expect(
      (await app.inject({ url: `/api/shots/${id}/media`, headers: { cookie: ownerCookie } }))
        .statusCode,
    ).toBe(404);
    await runRetention(
      pool,
      loadConfig({
        NODE_ENV: 'test',
        DATABASE_URL: databaseUrl,
        STORAGE_DIR: directory,
        MEDIA_SIGNING_SECRET: 'test-only-signing-secret-at-least-32-chars',
      }),
    );
    await expect(readFile(path.join(directory, key))).rejects.toThrow();
    await expect(readFile(orphan)).rejects.toThrow();
    expect(await readFile(recent, 'utf8')).toBe('test-only-in-flight-upload');
    expect((await pool.query('SELECT status FROM shots WHERE id=$1', [id])).rows[0].status).toBe(
      'failed',
    );
    expect(
      (await pool.query('SELECT deleted_at FROM videos WHERE shot_id=$1', [id])).rows[0].deleted_at,
    ).not.toBeNull();
  });
});

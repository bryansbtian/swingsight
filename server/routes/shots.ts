import type { FastifyInstance } from 'fastify';
import type { Pool, QueryResultRow } from 'pg';
import type { Config } from '../config.js';
import { HttpError, requireUser } from '../http.js';
import { randomUUID } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import { unlink, stat } from 'node:fs/promises';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import { fileTypeFromFile } from 'file-type';
import { z } from 'zod';
import {
  uploadSchema,
  shotQuerySchema,
  resultSchema,
  type ShotSummary,
} from '../../shared/contracts.js';
import { transaction } from '../db.js';
import { deleteOwned } from '../storage.js';

interface ShotRow extends QueryResultRow {
  id: string;
  clubId: string;
  clubName: string;
  sessionId: string;
  createdAt: Date;
  status: string;
  stage: string;
  error: string | null;
  result: unknown;
  videoAvailable: boolean;
}
interface ShotSummaryRow extends Omit<ShotSummary, 'createdAt'>, QueryResultRow {
  createdAt: Date;
}
const shotListSelect = `SELECT s.id,s.club_id AS "clubId",c.name AS "clubName",s.session_id AS "sessionId",
  s.created_at AS "createdAt",s.status,s.stage,s.error,p.carry_yards AS "carryYards",
  (v.deleted_at IS NULL AND v.expires_at > now()) AS "videoAvailable"
  FROM shots s JOIN golf_clubs c ON c.id=s.club_id
  JOIN videos v ON v.shot_id=s.id LEFT JOIN predictions p ON p.shot_id=s.id`;
const shotSelect = `SELECT s.id,s.club_id AS "clubId",c.name AS "clubName",s.session_id AS "sessionId",
  s.created_at AS "createdAt",s.status,s.stage,s.error,r.result,
  (v.deleted_at IS NULL AND v.expires_at > now()) AS "videoAvailable"
  FROM shots s JOIN golf_clubs c ON c.id=s.club_id
  JOIN videos v ON v.shot_id=s.id LEFT JOIN shot_results r ON r.shot_id=s.id`;
function serializeShot(row: ShotRow) {
  let result = null;
  if (row.result) {
    result = resultSchema.parse(row.result);
  }
  return { ...row, createdAt: row.createdAt.toISOString(), result };
}

export function registerShotRoutes(app: FastifyInstance, pool: Pool, config: Config) {
  app.post(
    '/api/shots',
    { config: { rateLimit: { max: 10, timeWindow: '10 minutes' } } },
    async (request, reply) => {
      const user = requireUser(request);
      const id = randomUUID();
      const storageKey = `${id}.source`;
      const target = path.join(config.STORAGE_DIR, storageKey);
      let persisted = false;
      try {
        let metadata: z.infer<typeof uploadSchema> | undefined;
        let received = false;
        for await (const part of request.parts()) {
          if (part.type === 'field') {
            if (part.fieldname !== 'metadata' || metadata) {
              throw new HttpError(400, 'Unexpected upload field.');
            }
            try {
              metadata = uploadSchema.parse(JSON.parse(String(part.value)));
            } catch {
              throw new HttpError(400, 'Invalid upload metadata.');
            }
            continue;
          }
          if (
            part.fieldname !== 'video' ||
            !metadata ||
            received ||
            !/\.(mp4|mov)$/i.test(part.filename)
          ) {
            part.file.resume();
            throw new HttpError(400, 'Choose an MP4 or MOV video and provide club details first.');
          }
          received = true;
          await pipeline(part.file, createWriteStream(target, { flags: 'wx', mode: 0o600 }));
          if (part.file.truncated) {
            throw new HttpError(413, 'This video exceeds the upload limit.');
          }
        }
        if (!received || !metadata) {
          throw new HttpError(400, 'A video and club are required.');
        }
        const type = await fileTypeFromFile(target);
        if (!type || !['video/mp4', 'video/quicktime'].includes(type.mime)) {
          throw new HttpError(415, 'The file content must be an MP4 or MOV video.');
        }
        const info = await stat(target);
        const selected = metadata;
        await transaction(pool, async (client) => {
          await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [user.id]);
          const counts = (
            await client.query<{ active: number; daily: number }>(
              `SELECT count(*) FILTER (WHERE status IN ('queued','processing'))::int AS active, count(*) FILTER (WHERE created_at > now()-interval '1 day')::int AS daily FROM shots WHERE user_id=$1`,
              [user.id],
            )
          ).rows[0];
          if (counts && (counts.active >= 5 || counts.daily >= 100)) {
            throw new HttpError(
              429,
              'Your analysis limit has been reached. Please try again later.',
            );
          }
          if (
            !(await client.query('SELECT 1 FROM golf_clubs WHERE id=$1', [selected.clubId]))
              .rowCount
          ) {
            throw new HttpError(400, 'Choose a valid club.');
          }
          const practice = (
            await client.query<{ id: string }>(
              'INSERT INTO practice_sessions(id,user_id) VALUES($1,$2) ON CONFLICT(user_id,practice_date) DO UPDATE SET user_id=excluded.user_id RETURNING id',
              [randomUUID(), user.id],
            )
          ).rows[0];
          if (!practice) {
            throw new Error('Session creation failed');
          }
          await client.query(
            'INSERT INTO shots(id,user_id,session_id,club_id,roi) VALUES($1,$2,$3,$4,$5)',
            [id, user.id, practice.id, selected.clubId, selected.roi],
          );
          await client.query(
            "INSERT INTO videos(shot_id,storage_key,bytes,mime_type,expires_at) VALUES($1,$2,$3,$4,now()+$5 * interval '1 day')",
            [id, storageKey, info.size, type.mime, config.VIDEO_RETENTION_DAYS],
          );
          await client.query('INSERT INTO analysis_jobs(id,shot_id) VALUES($1,$2)', [
            randomUUID(),
            id,
          ]);
        });
        persisted = true;
        return reply.code(202).send({ id });
      } finally {
        if (!persisted) {
          await unlink(target).catch(() => undefined);
        }
      }
    },
  );
  app.get('/api/shots', async (request) => {
    const user = requireUser(request);
    const query = shotQuerySchema.parse(request.query);
    const values = [user.id, query.club ?? null, query.from ?? null, query.to ?? null];
    const filter = ` WHERE s.user_id=$1 AND ($2::text IS NULL OR s.club_id=$2) AND ($3::date IS NULL OR s.created_at >= $3::date) AND ($4::date IS NULL OR s.created_at < $4::date+interval '1 day')`;
    const rows = await pool.query<ShotSummaryRow>(
      `${shotListSelect}${filter} ORDER BY s.created_at DESC LIMIT 30 OFFSET $5`,
      [...values, (query.page - 1) * 30],
    );
    const count = await pool.query<{ total: number }>(
      `SELECT count(*)::int AS total FROM shots s${filter}`,
      values,
    );
    return {
      shots: rows.rows.map((row) => ({ ...row, createdAt: row.createdAt.toISOString() })),
      total: count.rows[0]?.total ?? 0,
      page: query.page,
    };
  });
  app.get('/api/shots/:id', async (request) => {
    const user = requireUser(request);
    const { id } = z.object({ id: z.uuid() }).parse(request.params);
    const row = (
      await pool.query<ShotRow>(`${shotSelect} WHERE s.id=$1 AND s.user_id=$2`, [id, user.id])
    ).rows[0];
    if (!row) {
      throw new HttpError(404, 'Shot not found.');
    }
    return { shot: serializeShot(row) };
  });
  app.post('/api/shots/:id/retry', async (request) => {
    const user = requireUser(request);
    const { id } = z.object({ id: z.uuid() }).parse(request.params);
    await transaction(pool, async (client) => {
      await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [user.id]);
      const shot = await client.query(
        `SELECT s.id FROM shots s JOIN videos v ON v.shot_id=s.id JOIN analysis_jobs j ON j.shot_id=s.id WHERE s.id=$1 AND s.user_id=$2 AND s.status='failed' AND v.deleted_at IS NULL AND v.expires_at>now() AND j.manual_retries<3 FOR UPDATE OF s`,
        [id, user.id],
      );
      if (!shot.rowCount) {
        throw new HttpError(
          409,
          'This shot is unavailable for retry or has reached its retry limit.',
        );
      }
      const active =
        (
          await client.query<{ total: number }>(
            "SELECT count(*)::int AS total FROM shots WHERE user_id=$1 AND status IN ('queued','processing')",
            [user.id],
          )
        ).rows[0]?.total ?? 0;
      if (active >= 5) {
        throw new HttpError(429, 'Please wait for your active analyses to finish.');
      }
      await client.query(
        "UPDATE analysis_jobs SET state='queued',attempts=0,manual_retries=manual_retries+1,available_at=now(),lease_token=NULL,leased_until=NULL WHERE shot_id=$1",
        [id],
      );
      await client.query(
        "UPDATE shots SET status='queued',stage='Waiting For Worker',error=NULL WHERE id=$1",
        [id],
      );
    });
    return { ok: true };
  });
  app.delete('/api/shots/:id', async (request) => {
    const user = requireUser(request);
    const { id } = z.object({ id: z.uuid() }).parse(request.params);
    await deleteOwned(pool, config, user.id, id);
    return { ok: true };
  });
}

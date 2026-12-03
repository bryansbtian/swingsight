import type { FastifyInstance } from 'fastify';
import type { Pool } from 'pg';
import type { Config } from '../config.js';
import { HttpError, requireUser } from '../http.js';
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import path from 'node:path';
import { z } from 'zod';
import { signMedia, verifyMedia, parseRange } from '../security.js';

export function registerMediaRoutes(app: FastifyInstance, pool: Pool, config: Config) {
  app.get('/api/shots/:id/media', async (request) => {
    const user = requireUser(request);
    const { id } = z.object({ id: z.uuid() }).parse(request.params);
    const { kind } = z
      .object({ kind: z.enum(['source', 'annotated']).default('source') })
      .parse(request.query);
    const video = (
      await pool.query<{ annotated_key: string | null }>(
        'SELECT v.annotated_key FROM videos v JOIN shots s ON s.id=v.shot_id WHERE s.id=$1 AND s.user_id=$2 AND v.deleted_at IS NULL AND v.expires_at>now()',
        [id, user.id],
      )
    ).rows[0];
    if (!video || (kind === 'annotated' && !video.annotated_key)) {
      throw new HttpError(404, 'Video is unavailable or has expired.');
    }
    const expires = Date.now() + 300000;
    const signature = signMedia(config.MEDIA_SIGNING_SECRET, user.id, id, kind, expires);
    return {
      url: `/api/media/${id}?kind=${kind}&expires=${expires}&signature=${signature}`,
      expiresAt: expires,
    };
  });
  app.get('/api/media/:id', async (request, reply) => {
    const user = requireUser(request);
    const { id } = z.object({ id: z.uuid() }).parse(request.params);
    const query = z
      .object({
        kind: z.enum(['source', 'annotated']),
        expires: z.coerce.number(),
        signature: z.string(),
      })
      .strict()
      .parse(request.query);
    if (
      !verifyMedia(
        config.MEDIA_SIGNING_SECRET,
        user.id,
        id,
        query.kind,
        query.expires,
        query.signature,
      )
    ) {
      throw new HttpError(403, 'The video link has expired. Refresh the viewer.');
    }
    const row = (
      await pool.query<{ storage_key: string; annotated_key: string | null; mime_type: string }>(
        'SELECT v.storage_key,v.annotated_key,v.mime_type FROM videos v JOIN shots s ON s.id=v.shot_id WHERE s.id=$1 AND s.user_id=$2 AND v.deleted_at IS NULL AND v.expires_at>now()',
        [id, user.id],
      )
    ).rows[0];
    if (!row) {
      throw new HttpError(404, 'Video not found.');
    }
    let key = row.storage_key;
    let mime = row.mime_type;
    if (query.kind === 'annotated') {
      key = row.annotated_key ?? '';
      mime = 'video/mp4';
    }
    if (!/^[a-f0-9-]+\.(source|annotated\.mp4)$/.test(key)) {
      throw new HttpError(404, 'Video not found.');
    }
    const filename = path.join(config.STORAGE_DIR, key);
    let size: number;
    try {
      size = (await stat(filename)).size;
    } catch {
      throw new HttpError(404, 'Video not found.');
    }
    reply
      .header('Cache-Control', 'private, no-store')
      .header('Accept-Ranges', 'bytes')
      .header('Content-Type', mime)
      .header('Content-Disposition', 'inline');
    let range;
    try {
      range = parseRange(request.headers.range, size);
    } catch {
      return reply.code(416).header('Content-Range', `bytes */${size}`).send();
    }
    if (range) {
      return reply
        .code(206)
        .header('Content-Range', `bytes ${range.start}-${range.end}/${size}`)
        .header('Content-Length', range.end - range.start + 1)
        .send(createReadStream(filename, range));
    }
    return reply.header('Content-Length', size).send(createReadStream(filename));
  });
}

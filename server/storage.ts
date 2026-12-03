import { unlink } from 'node:fs/promises';
import path from 'node:path';
import type { Pool } from 'pg';
import type { Config } from './config.js';
import { transaction } from './db.js';
import { HttpError } from './http.js';

export async function deleteOwned(pool: Pool, config: Config, userId: string, shotId?: string) {
  const keys = await transaction(pool, async (client) => {
    // Serialize with the worker's completion transaction so deletion cannot revive a shot.
    const videos = await client.query<{ storage_key: string; annotated_key: string | null }>(
      'SELECT v.storage_key,v.annotated_key FROM videos v JOIN shots s ON s.id=v.shot_id WHERE s.user_id=$1 AND ($2::uuid IS NULL OR s.id=$2) FOR UPDATE OF s',
      [userId, shotId ?? null],
    );
    if (shotId) {
      if (!videos.rowCount) {
        throw new HttpError(404, 'Shot not found.');
      }
      await client.query('DELETE FROM shots WHERE id=$1 AND user_id=$2', [shotId, userId]);
    } else {
      await client.query('DELETE FROM users WHERE id=$1', [userId]);
    }
    return videos.rows;
  });
  for (const row of keys) {
    for (const key of [row.storage_key, row.annotated_key]) {
      if (key) {
        await unlink(path.join(config.STORAGE_DIR, path.basename(key))).catch(() => undefined);
      }
    }
  }
}

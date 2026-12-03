import { readdir, stat, unlink } from 'node:fs/promises';
import path from 'node:path';
import type { Pool } from 'pg';
import type { Config } from './config.js';
import { transaction } from './db.js';

export async function runRetention(pool: Pool, config: Config) {
  await transaction(pool, async (client) => {
    await client.query(
      `UPDATE shots s SET status='failed',stage='Video Expired',error='The video retention period ended before processing completed.' FROM videos v WHERE v.shot_id=s.id AND v.expires_at<now() AND s.status IN ('queued','processing')`,
    );
    await client.query(
      `UPDATE analysis_jobs j SET state='failed',lease_token=NULL,leased_until=NULL FROM videos v WHERE v.shot_id=j.shot_id AND v.expires_at<now() AND j.state IN ('queued','running')`,
    );
    const expired = await client.query<{
      shot_id: string;
      storage_key: string;
      annotated_key: string | null;
    }>(
      `SELECT v.shot_id,v.storage_key,v.annotated_key FROM videos v JOIN shots s ON s.id=v.shot_id WHERE v.expires_at<now() AND v.deleted_at IS NULL AND s.status NOT IN ('queued','processing') FOR UPDATE OF s,v SKIP LOCKED`,
    );
    for (const row of expired.rows) {
      for (const key of [row.storage_key, row.annotated_key]) {
        if (key) {
          try {
            await unlink(path.join(config.STORAGE_DIR, path.basename(key)));
          } catch (error) {
            if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
              throw error;
            }
          }
        }
      }
      await client.query('UPDATE videos SET deleted_at=now(),annotated_key=NULL WHERE shot_id=$1', [
        row.shot_id,
      ]);
    }
    await client.query('DELETE FROM auth_sessions WHERE expires_at<now()');
  });
  const referenced = new Set(
    (
      await pool.query<{ key: string }>(
        'SELECT storage_key AS key FROM videos WHERE deleted_at IS NULL UNION SELECT annotated_key AS key FROM videos WHERE annotated_key IS NOT NULL AND deleted_at IS NULL',
      )
    ).rows.map((row) => row.key),
  );
  for (const file of await readdir(config.STORAGE_DIR)) {
    const filename = path.join(config.STORAGE_DIR, file);
    const info = await stat(filename);
    // A grace period protects in-flight uploads and processing files from the orphan sweep.
    if (info.isFile() && !referenced.has(file) && Date.now() - info.mtimeMs > 86400000) {
      await unlink(filename);
    }
  }
  process.stdout.write('Retention sweep completed.\n');
}

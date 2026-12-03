import { loadConfig } from './config.js';
import { createPool } from './db.js';
import { runRetention } from './retention-service.js';

const config = loadConfig();
const pool = createPool(config.DATABASE_URL);
try {
  await runRetention(pool, config);
} finally {
  await pool.end();
}

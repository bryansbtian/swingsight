import { loadConfig } from './config.js';
import { createPool } from './db.js';
import { buildApp } from './app.js';

const config = loadConfig();
const pool = createPool(config.DATABASE_URL);
const app = await buildApp(
  config,
  pool,
  config.NODE_ENV === 'production' || config.SERVE_CLIENT === 'true',
);
app.addHook('onClose', async () => {
  await pool.end();
});
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    void app.close();
  });
}
await app.listen({ port: config.PORT, host: '0.0.0.0' });

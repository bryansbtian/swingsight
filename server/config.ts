import 'dotenv/config';
import path from 'node:path';
import { z } from 'zod';

const configSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3001),
  APP_ORIGIN: z.url().default('http://localhost:5173'),
  DEV_APP_ORIGIN: z.url().optional(),
  DATABASE_URL: z.string().min(1),
  STORAGE_DIR: z.string().default('./storage'),
  MEDIA_SIGNING_SECRET: z.string().min(32),
  VIDEO_RETENTION_DAYS: z.coerce.number().int().min(1).max(90).default(30),
  MAX_UPLOAD_BYTES: z.coerce.number().int().min(1024).max(209715200).default(104857600),
  SERVE_CLIENT: z.enum(['true', 'false']).default('false'),
});
export type Config = ReturnType<typeof loadConfig>;
export function loadConfig(env: NodeJS.ProcessEnv = process.env) {
  const config = configSchema.parse(env);
  if (config.NODE_ENV === 'production' && !config.APP_ORIGIN.startsWith('https://')) {
    throw new Error('Production APP_ORIGIN must use HTTPS.');
  }
  return { ...config, STORAGE_DIR: path.resolve(config.STORAGE_DIR) };
}

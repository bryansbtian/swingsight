import { cp } from 'node:fs/promises';
await cp('db/migrations', 'dist/db/migrations', { recursive: true });

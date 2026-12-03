import { readFile, writeFile } from 'node:fs/promises';
import { randomBytes } from 'node:crypto';
import process from 'node:process';

const template = await readFile('.env.example', 'utf8');
try {
  await writeFile(
    '.env',
    template.replace(
      'MEDIA_SIGNING_SECRET=\n',
      `MEDIA_SIGNING_SECRET=${randomBytes(48).toString('hex')}\n`,
    ),
    { flag: 'wx', mode: 0o600 },
  );
  process.stdout.write(
    'Created local .env with a random signing secret. No values were printed.\n',
  );
} catch (error) {
  if (error.code !== 'EEXIST') {
    throw error;
  }
  process.stdout.write('Existing .env preserved.\n');
}

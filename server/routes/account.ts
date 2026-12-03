import type { FastifyInstance } from 'fastify';
import type { Pool } from 'pg';
import type { Config } from '../config.js';
import { HttpError, requireUser } from '../http.js';
import { z } from 'zod';
import { verifyPassword } from '../security.js';
import { deleteOwned } from '../storage.js';

export function registerAccountRoutes(app: FastifyInstance, pool: Pool, config: Config) {
  app.delete('/api/account', async (request, reply) => {
    const user = requireUser(request);
    const body = z
      .object({ password: z.string().min(1).max(128) })
      .strict()
      .parse(request.body);
    const stored = (
      await pool.query<{ password_hash: string }>('SELECT password_hash FROM users WHERE id=$1', [
        user.id,
      ])
    ).rows[0];
    if (!stored || !(await verifyPassword(body.password, stored.password_hash))) {
      throw new HttpError(401, 'Password is incorrect.');
    }
    await deleteOwned(pool, config, user.id);
    reply.clearCookie('swingsight_session', { path: '/' });
    return { ok: true };
  });
}

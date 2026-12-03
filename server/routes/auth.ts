import type { FastifyInstance } from 'fastify';
import type { Pool } from 'pg';
import type { Config } from '../config.js';
import { HttpError, requireUser } from '../http.js';
import { randomUUID } from 'node:crypto';
import { credentialsSchema, registrationSchema, type User } from '../../shared/contracts.js';
import { hashPassword, hashToken, newToken, verifyPassword } from '../security.js';

export async function registerAuthRoutes(app: FastifyInstance, pool: Pool, config: Config) {
  async function createSession(user: User, reply: import('fastify').FastifyReply) {
    const token = newToken();
    await pool.query(
      "INSERT INTO auth_sessions(token_hash,user_id,expires_at) VALUES($1,$2,now()+interval '7 days')",
      [hashToken(token), user.id],
    );
    reply.setCookie('swingsight_session', token, {
      httpOnly: true,
      secure: config.NODE_ENV === 'production',
      sameSite: 'strict',
      path: '/',
      maxAge: 604800,
    });
    return { user };
  }
  app.post(
    '/api/auth/register',
    { config: { rateLimit: { max: 5, timeWindow: '15 minutes' } } },
    async (request, reply) => {
      const body = registrationSchema.parse(request.body);
      const user = { id: randomUUID(), email: body.email, name: body.name };
      await pool.query('INSERT INTO users(id,email,name,password_hash) VALUES($1,$2,$3,$4)', [
        user.id,
        user.email,
        user.name,
        await hashPassword(body.password),
      ]);
      return createSession(user, reply.code(201));
    },
  );
  const dummyHash = await hashPassword(newToken());
  app.post(
    '/api/auth/login',
    { config: { rateLimit: { max: 10, timeWindow: '15 minutes' } } },
    async (request, reply) => {
      const body = credentialsSchema.parse(request.body);
      const record = (
        await pool.query<User & { password_hash: string }>(
          'SELECT id,email,name,password_hash FROM users WHERE email=$1',
          [body.email],
        )
      ).rows[0];
      let stored = dummyHash;
      if (record) {
        stored = record.password_hash;
      }
      const valid = await verifyPassword(body.password, stored);
      if (!record || !valid) {
        throw new HttpError(401, 'Email or password is incorrect.');
      }
      return createSession({ id: record.id, name: record.name, email: record.email }, reply);
    },
  );
  app.get('/api/auth/me', async (request) => ({ user: requireUser(request) }));
  app.post('/api/auth/logout', async (request, reply) => {
    requireUser(request);
    await pool.query('DELETE FROM auth_sessions WHERE token_hash=$1', [
      hashToken(request.cookies.swingsight_session ?? ''),
    ]);
    reply.clearCookie('swingsight_session', { path: '/' });
    return { ok: true };
  });
}

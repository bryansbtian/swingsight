import Fastify from 'fastify';
import cookie from '@fastify/cookie';
import helmet from '@fastify/helmet';
import rateLimit from '@fastify/rate-limit';
import multipart from '@fastify/multipart';
import fastifyStatic from '@fastify/static';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import type { Pool } from 'pg';
import { z } from 'zod';
import type { User } from '../shared/contracts.js';
import type { Config } from './config.js';
import { HttpError, requireUser } from './http.js';
import { hashToken } from './security.js';
import { registerAuthRoutes } from './routes/auth.js';
import { registerShotRoutes } from './routes/shots.js';
import { registerMediaRoutes } from './routes/media.js';
import { registerAccountRoutes } from './routes/account.js';
import { registerAnalyticsRoutes } from './routes/analytics.js';

export async function buildApp(config: Config, pool: Pool, serveClient = false) {
  const allowedOrigins = new Set([config.APP_ORIGIN]);
  const loopbackHosts = ['localhost', '127.0.0.1', '[::1]'];
  if (config.NODE_ENV === 'development') {
    if (config.DEV_APP_ORIGIN) {
      // Vite can proxy to the local container while its built client uses APP_ORIGIN.
      allowedOrigins.add(config.DEV_APP_ORIGIN);
    }
    for (const origin of [...allowedOrigins]) {
      const localOrigin = new URL(origin);
      if (localOrigin.protocol === 'http:' && loopbackHosts.includes(localOrigin.hostname)) {
        // Local browsers use interchangeable loopback names; keep each explicit port.
        for (const hostname of loopbackHosts) {
          localOrigin.hostname = hostname;
          allowedOrigins.add(localOrigin.origin);
        }
      }
    }
  }
  let logLevel = 'info';
  if (config.NODE_ENV === 'test') {
    logLevel = 'silent';
  }
  const app = Fastify({
    logger: {
      level: logLevel,
      // URLs can contain short-lived media signatures, so request logs omit them.
      serializers: { req: (request: { method: string }) => ({ method: request.method }) },
      redact: ['req.headers.cookie', 'req.headers.authorization', 'res.headers.set-cookie'],
    },
    bodyLimit: 32768,
    requestTimeout: 120000,
    trustProxy: false,
  });
  app.decorateRequest('user', null);
  await app.register(cookie);
  await app.register(helmet, {
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
        fontSrc: ["'self'", 'https://fonts.gstatic.com'],
        imgSrc: ["'self'", 'data:', 'blob:'],
        mediaSrc: ["'self'", 'blob:'],
        connectSrc: ["'self'"],
        objectSrc: ["'none'"],
        frameAncestors: ["'none'"],
      },
    },
  });
  await app.register(rateLimit, { max: 180, timeWindow: '1 minute' });
  await app.register(multipart, {
    limits: { files: 1, fields: 1, parts: 2, fileSize: config.MAX_UPLOAD_BYTES, fieldSize: 4096 },
  });
  await mkdir(config.STORAGE_DIR, { recursive: true, mode: 0o700 });
  app.setErrorHandler((error, request, reply) => {
    if (error instanceof z.ZodError) {
      return reply.code(400).send({
        error: 'Please check your input.',
        issues: error.issues.map((issue) => issue.message),
      });
    }
    const failure = error as Error & { statusCode?: number; code?: string };
    if (failure.code === '23505') {
      return reply.code(409).send({ error: 'Unable to create this account. Try signing in.' });
    }
    let status = failure.statusCode ?? 500;
    if (status < 400 || status > 599) {
      status = 500;
    }
    if (status >= 500) {
      // This is the monitoring seam; forward only request IDs and error codes to an external sink.
      request.log.error(
        { requestId: request.id, code: failure.code ?? 'INTERNAL_ERROR' },
        'Request failed',
      );
      return reply
        .code(status)
        .send({ error: 'Something went wrong. Please try again.', requestId: request.id });
    }
    return reply.code(status).send({ error: failure.message });
  });
  app.addHook('onRequest', async (request, reply) => {
    // Router metadata also covers encoded URLs that resolve to a protected API route.
    if (!request.routeOptions.url?.startsWith('/api/')) {
      return;
    }
    reply.header('Cache-Control', 'no-store');
    if (!['GET', 'HEAD', 'OPTIONS'].includes(request.method)) {
      if (
        !allowedOrigins.has(request.headers.origin ?? '') ||
        request.headers['x-swingsight-request'] !== '1'
      ) {
        throw new HttpError(403, 'Request origin could not be verified.');
      }
    }
    const token = request.cookies.swingsight_session;
    if (token && /^[a-f0-9]{64}$/.test(token)) {
      const session = await pool.query<User>(
        `SELECT u.id,u.name,u.email FROM auth_sessions a JOIN users u ON u.id=a.user_id WHERE a.token_hash=$1 AND a.expires_at > now()`,
        [hashToken(token)],
      );
      request.user = session.rows[0] ?? null;
    }
  });
  app.get('/api/health', async () => {
    await pool.query('SELECT 1');
    return { status: 'ok' };
  });
  app.get('/api/config', async () => ({
    maxUploadBytes: config.MAX_UPLOAD_BYTES,
    retentionDays: config.VIDEO_RETENTION_DAYS,
  }));
  await registerAuthRoutes(app, pool, config);
  app.get('/api/clubs', async (request) => {
    requireUser(request);
    return { clubs: (await pool.query('SELECT id,name FROM golf_clubs ORDER BY name')).rows };
  });
  registerShotRoutes(app, pool, config);
  registerMediaRoutes(app, pool, config);
  registerAccountRoutes(app, pool, config);
  registerAnalyticsRoutes(app, pool);
  if (serveClient) {
    await app.register(fastifyStatic, { root: path.resolve('dist/client'), wildcard: false });
    app.setNotFoundHandler((request, reply) => {
      if (request.url.startsWith('/api/')) {
        return reply.code(404).send({ error: 'Endpoint not found.' });
      }
      return reply.sendFile('index.html');
    });
  }
  return app;
}

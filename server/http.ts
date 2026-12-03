import type { FastifyRequest } from 'fastify';
import type { User } from '../shared/contracts.js';

declare module 'fastify' {
  interface FastifyRequest {
    user: User | null;
  }
}
export class HttpError extends Error {
  constructor(
    public statusCode: number,
    message: string,
  ) {
    super(message);
  }
}
export function requireUser(request: FastifyRequest): User {
  if (!request.user) {
    throw new HttpError(401, 'Please sign in to continue.');
  }
  return request.user;
}

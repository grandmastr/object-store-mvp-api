import fp from 'fastify-plugin';
import jwt, { type JwtPayload } from 'jsonwebtoken';
import type { FastifyReply, FastifyRequest } from 'fastify';
import type { AuthConfig } from '../config/env.js';

declare module 'fastify' {
  interface FastifyInstance {
    authConfig: AuthConfig;
    issueToken(username: string): string;
    verifyAuth(request: FastifyRequest, reply: FastifyReply): Promise<void>;
  }

  interface FastifyRequest {
    user?: AuthTokenPayload;
  }
}

export interface AuthTokenPayload extends JwtPayload {
  user: string;
}

export interface AuthPluginOptions {
  config: AuthConfig;
}

const BEARER_PREFIX = 'bearer ';

const authPlugin = fp<AuthPluginOptions>(async (fastify, opts) => {
  const { config } = opts;
  fastify.decorate('authConfig', config);

  fastify.decorate('issueToken', (username: string) => {
    return jwt.sign({ user: username }, config.jwtSecret, {
      expiresIn: config.tokenExpirySeconds,
    });
  });

  fastify.decorate('verifyAuth', async (request: FastifyRequest, reply: FastifyReply) => {
    const header = request.headers.authorization;
    if (!header) {
      throw fastify.httpErrors.unauthorized('Missing Authorization header');
    }

    const value = header.trim();
    if (!value.toLowerCase().startsWith(BEARER_PREFIX)) {
      throw fastify.httpErrors.unauthorized('Authorization header must be a Bearer token');
    }

    const token = value.slice(BEARER_PREFIX.length).trim();
    try {
      const decoded = jwt.verify(token, config.jwtSecret);
      if (typeof decoded === 'string' || !decoded || typeof decoded !== 'object') {
        throw new Error('Unexpected token payload');
      }
      if (!('user' in decoded) || typeof (decoded as { user?: unknown }).user !== 'string') {
        throw new Error('Token missing user claim');
      }
      request.user = decoded as AuthTokenPayload;
    } catch (error) {
      request.log.warn({ err: error }, 'JWT verification failed');
      throw fastify.httpErrors.unauthorized('Invalid or expired token');
    }
  });
});

export default authPlugin;

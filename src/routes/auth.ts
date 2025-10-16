import type { FastifyPluginAsync } from 'fastify';

interface LoginBody {
  username?: string;
  password?: string;
}

export const authRoutes: FastifyPluginAsync = async (fastify) => {
  fastify.post('/login', async (request) => {
    const { username, password } = request.body as LoginBody;
    if (!username || !password) {
      throw fastify.httpErrors.badRequest('Username and password are required.');
    }

    if (
      username !== fastify.authConfig.username ||
      password !== fastify.authConfig.password
    ) {
      throw fastify.httpErrors.unauthorized('Invalid credentials');
    }

    const token = fastify.issueToken(username);
    return {
      token,
      expiresIn: fastify.authConfig.tokenExpirySeconds,
    };
  });
};

export default authRoutes;

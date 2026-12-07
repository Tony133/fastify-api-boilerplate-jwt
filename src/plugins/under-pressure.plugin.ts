import { FastifyInstance } from 'fastify';
import fastifyUnderPressure from '@fastify/under-pressure';
import fp from 'fastify-plugin';
import { sql } from 'kysely';

/** Reports the service as unhealthy when the database does not answer. */
export async function databaseHealthCheck(fastify: FastifyInstance): Promise<boolean> {
  try {
    await sql`SELECT 1`.execute(fastify.database);
    return true;
  } catch (err) {
    fastify.log.error({ err }, 'Health check failed: Database connection error');
    return false;
  }
}

async function underPressurePlugin(fastify: FastifyInstance) {
  await fastify.register(fastifyUnderPressure, {
    // Load is shed on event loop signals only. There are deliberately no
    // maxHeapUsedBytes / maxRssBytes thresholds: Node.js uses the memory it is
    // given, so memory alone is not a reason to refuse requests (see
    // https://www.platformatichq.com/node-principles). Memory is exported by
    // GET /metrics and must be alerted on from there, the container memory
    // limit stays the hard stop.
    maxEventLoopDelay: 1000,
    maxEventLoopUtilization: 0.98,
    message: 'Server under heavy load, please try again later.',
    retryAfter: 50,
    healthCheck: () => databaseHealthCheck(fastify),
    healthCheckInterval: 5000,
    // GET /health -> 200 { status: 'ok' }, 503 when the event loop is under
    // pressure or the database does not answer. Meant for load balancers,
    // Docker HEALTHCHECK and Kubernetes probes: no authentication, no rate limit.
    exposeStatusRoute: {
      url: '/health',
      routeOpts: {
        logLevel: 'warn',
        config: { rateLimit: false }
      },
      routeSchemaOpts: { hide: true }
    }
  });
}

export default fp(underPressurePlugin, {
  name: 'under-pressure',
  dependencies: ['database']
});

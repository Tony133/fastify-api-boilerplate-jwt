import { test, describe } from 'node:test';
import assert from 'node:assert';
import Fastify from 'fastify';
import { options } from '../src/app';

describe('server options', () => {
  test('should apply the timeouts to the HTTP server', async (t) => {
    // Same options server.ts starts with (the logger is silenced)
    const app = Fastify({ ...options, logger: false });
    t.after(() => app.close());
    await app.ready();

    assert.strictEqual(app.server.timeout, 120_000, 'connectionTimeout: idle sockets are closed');
    assert.strictEqual(app.server.requestTimeout, 60_000);
    assert.strictEqual(app.server.headersTimeout, 15_000);
    assert.strictEqual(app.server.keepAliveTimeout, 72_000);
  });

  test('should keep the keep-alive timeout above the usual 60 seconds of load balancers', () => {
    assert.ok((options.keepAliveTimeout ?? 0) > 60_000);
    assert.ok(
      (options.http?.headersTimeout ?? 0) <= (options.requestTimeout ?? 0),
      'headers are part of the request: their timeout cannot exceed the request timeout'
    );
  });
});

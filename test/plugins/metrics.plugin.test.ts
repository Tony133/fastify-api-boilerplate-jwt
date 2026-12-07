import { test, describe } from 'node:test';
import assert from 'node:assert';
import { collectMetrics, toPrometheusText } from '../../src/plugins/metrics.plugin';
import { build } from '../helper';

describe('metrics', () => {
  const credentials = (user: string, pass: string) =>
    'Basic ' + Buffer.from(`${user}:${pass}`).toString('base64');

  test('collectMetrics - should report memory, CPU and event loop values', () => {
    const metrics = collectMetrics({ eventLoopDelay: 250, eventLoopUtilized: 0.5 });
    const value = (name: string) => metrics.find((metric) => metric.name === name)?.value;

    for (const name of [
      'process_cpu_user_seconds_total',
      'process_cpu_system_seconds_total',
      'process_resident_memory_bytes',
      'nodejs_heap_size_total_bytes',
      'nodejs_heap_size_used_bytes',
      'nodejs_external_memory_bytes',
      'process_uptime_seconds'
    ]) {
      const metric = value(name);
      assert.ok(typeof metric === 'number' && metric >= 0, `${name} is a positive number`);
    }

    assert.ok(value('nodejs_heap_size_used_bytes')! <= value('nodejs_heap_size_total_bytes')!);
    assert.strictEqual(value('nodejs_eventloop_utilization'), 0.5);
    assert.strictEqual(value('nodejs_eventloop_lag_seconds'), 0.25, 'milliseconds become seconds');
  });

  test('toPrometheusText - should render the text exposition format', () => {
    const text = toPrometheusText([
      { name: 'a_total', help: 'A counter.', type: 'counter', value: 1.5 },
      { name: 'b', help: 'A gauge.', type: 'gauge', value: 2 }
    ]);

    assert.strictEqual(
      text,
      '# HELP a_total A counter.\n# TYPE a_total counter\na_total 1.5\n' +
        '# HELP b A gauge.\n# TYPE b gauge\nb 2\n'
    );
  });

  test('GET /metrics - should require credentials', async (t) => {
    const app = await build(t);

    const res = await app.inject({ method: 'GET', url: '/metrics' });

    assert.strictEqual(res.statusCode, 401);
  });

  test('GET /metrics - should expose Node.js metrics in Prometheus format', async (t) => {
    const app = await build(t);

    const res = await app.inject({
      method: 'GET',
      url: '/metrics',
      headers: { authorization: credentials(app.config.SWAGGER_USER, app.config.SWAGGER_PASSWORD) }
    });

    assert.strictEqual(res.statusCode, 200);
    assert.match(res.headers['content-type'] as string, /^text\/plain; version=0\.0\.4/);
    assert.match(res.payload, /^# TYPE nodejs_heap_size_used_bytes gauge$/m);
    assert.match(res.payload, /^nodejs_heap_size_used_bytes \d+$/m);
    assert.match(res.payload, /^nodejs_eventloop_utilization \d+(\.\d+)?(e-?\d+)?$/m);
    assert.match(res.payload, /^process_resident_memory_bytes \d+$/m);
  });
});

describe('health check', () => {
  test('GET /health - should answer 200 without authentication when the service is healthy', async (t) => {
    const app = await build(t);

    const res = await app.inject({ method: 'GET', url: '/health' });

    assert.strictEqual(res.statusCode, 200);
    assert.deepStrictEqual(JSON.parse(res.payload), { status: 'ok' });
  });

  test('GET /health - should answer 503 when the database does not answer', async (t) => {
    const app = await build(t);
    // Same pool the health check uses: once destroyed, `SELECT 1` fails
    await app.database.destroy();

    const res = await app.inject({ method: 'GET', url: '/health' });

    assert.strictEqual(res.statusCode, 503);
  });

  test('routes for probes and scrapers are hidden from the OpenAPI document', async (t) => {
    const app = await build(t);

    const paths = Object.keys((app.swagger() as { paths?: Record<string, unknown> }).paths ?? {});

    assert.ok(!paths.includes('/health'));
    assert.ok(!paths.includes('/metrics'));
  });
});

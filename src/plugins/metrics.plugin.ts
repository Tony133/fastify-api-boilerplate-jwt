import { FastifyInstance } from 'fastify';
import fp from 'fastify-plugin';

/** Values sampled by @fastify/under-pressure (`fastify.memoryUsage()`). */
export interface EventLoopSample {
  /** Event loop delay, in milliseconds */
  eventLoopDelay: number;
  /** Event loop utilization, between 0 and 1 */
  eventLoopUtilized: number;
}

interface Metric {
  name: string;
  help: string;
  type: 'gauge' | 'counter';
  value: number;
}

/**
 * Node.js specific metrics: heap used vs heap total, RSS, CPU and the event
 * loop (utilization and delay). Names follow the prom-client defaults where
 * one exists, so standard Node.js dashboards work unchanged.
 */
export function collectMetrics(sample: EventLoopSample): Metric[] {
  const memory = process.memoryUsage();
  const cpu = process.cpuUsage();

  return [
    {
      name: 'process_cpu_user_seconds_total',
      help: 'Total user CPU time spent in seconds.',
      type: 'counter',
      value: cpu.user / 1e6
    },
    {
      name: 'process_cpu_system_seconds_total',
      help: 'Total system CPU time spent in seconds.',
      type: 'counter',
      value: cpu.system / 1e6
    },
    {
      name: 'process_resident_memory_bytes',
      help: 'Resident memory size in bytes.',
      type: 'gauge',
      value: memory.rss
    },
    {
      name: 'nodejs_heap_size_total_bytes',
      help: 'Process heap size from Node.js in bytes.',
      type: 'gauge',
      value: memory.heapTotal
    },
    {
      name: 'nodejs_heap_size_used_bytes',
      help: 'Process heap size used from Node.js in bytes.',
      type: 'gauge',
      value: memory.heapUsed
    },
    {
      name: 'nodejs_external_memory_bytes',
      help: 'Node.js external memory size in bytes.',
      type: 'gauge',
      value: memory.external
    },
    {
      name: 'nodejs_eventloop_utilization',
      help: 'Event loop utilization (0-1) over the last sample interval.',
      type: 'gauge',
      value: sample.eventLoopUtilized
    },
    {
      name: 'nodejs_eventloop_lag_seconds',
      help: 'Event loop delay in seconds over the last sample interval.',
      type: 'gauge',
      value: sample.eventLoopDelay / 1e3
    },
    {
      name: 'process_uptime_seconds',
      help: 'Time since the process started in seconds.',
      type: 'gauge',
      value: process.uptime()
    }
  ];
}

/** Prometheus text exposition format (version 0.0.4). */
export function toPrometheusText(metrics: Metric[]): string {
  return (
    metrics
      .map(
        (metric) =>
          `# HELP ${metric.name} ${metric.help}\n` +
          `# TYPE ${metric.name} ${metric.type}\n` +
          `${metric.name} ${metric.value}`
      )
      .join('\n') + '\n'
  );
}

async function metricsPlugin(fastify: FastifyInstance) {
  // GET /metrics, protected by the same HTTP Basic credentials as /docs
  // (SWAGGER_USER / SWAGGER_PASSWORD): configure them as `basic_auth` in the
  // Prometheus scrape job. The event loop values are the ones under-pressure
  // samples and sheds load on, so dashboards and 503s always agree.
  fastify.get(
    '/metrics',
    {
      schema: { hide: true },
      logLevel: 'warn',
      config: { rateLimit: false },
      onRequest: (request, reply, done) => fastify.basicAuth(request, reply, done)
    },
    async (_request, reply) => {
      return reply
        .type('text/plain; version=0.0.4; charset=utf-8')
        .send(toPrometheusText(collectMetrics(fastify.memoryUsage())));
    }
  );
}

export default fp(metricsPlugin, {
  name: 'metrics',
  dependencies: ['swagger', 'under-pressure']
});

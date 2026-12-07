// This file contains code that we reuse between our tests.
import * as test from 'node:test'
import Fastify, { FastifyInstance } from 'fastify'
import fp from 'fastify-plugin'
import { Kysely, PostgresDialect } from 'kysely'
import pg from 'pg'
import serviceApp, { options as appOptions } from '../src/app';
import { Database } from '../src/modules/users/users.model';
import { MailerService } from '../src/shared/mailer/mailer.service';

declare module 'fastify' {
  interface FastifyInstance {
    mailerService: MailerService;
  }
}

export type TestContext = {
  after: typeof test.after
}

export function mockMailerPlugin(fastify: FastifyInstance) {
  // Mock MailerService
  const mockMailer: MailerService = {
    transporter: {} as any,
    sendMail: async (options: any) => {
      return {
        messageId: `mock-${Date.now()}`,
        accepted: [options.to],
        response: '250 Message accepted'
      };
    }
  } as unknown as MailerService;

  fastify.decorate('mailerService', mockMailer);
}

export function config() {
  return {
    ...appOptions,
    skipOverride: true // Register our application with fastify-plugin
  }
}

// Each test file runs in its own process: the users table is emptied the first
// time build() is called in that process, so every file starts from a clean
// database and the suite is idempotent across runs (requires --test-concurrency=1,
// which is set in the `test` script, so files never share the database concurrently).
let databaseCleaned = false;

async function cleanDatabaseOnce(database: Kysely<Database>) {
  if (databaseCleaned) return;
  await database.deleteFrom('users').execute();
  databaseCleaned = true;
}

/**
 * Kysely instance on the real test database, for tests that exercise a service
 * without going through HTTP. Services are tested against PostgreSQL, not
 * against a mock of the query builder: a mock only proves that the service
 * calls the methods the mock expects, not that the SQL works.
 * Connection values come from the same DB_* variables the application reads
 * (.env.test or the CI environment). Close it with `database.destroy()`.
 */
export async function buildDatabase(): Promise<Kysely<Database>> {
  const env = process.env;
  const database = new Kysely<Database>({
    dialect: new PostgresDialect({
      pool: new pg.Pool({
        host: env.DB_HOST || 'localhost',
        port: Number(env.DB_PORT || 5433),
        user: env.DB_USER || 'test_user',
        password: env.DB_PASSWORD || 'test_password',
        database: env.DB_NAME || 'test_db',
        max: 2
      })
    })
  });
  await cleanDatabaseOnce(database);
  return database;
}

// Automatically build and tear down our instance
export async function build(t?: TestContext, extend?: (app: FastifyInstance) => void) {
  const app = Fastify();

  app.register(fp(mockMailerPlugin), config());
  app.register(fp(serviceApp), config());
  if (extend) extend(app);
  await app.ready();
  await cleanDatabaseOnce(app.database);

  // If we pass the test contest, it will close the app after we are done
  if (t && t.after) {
    t.after(() => app.close());
  }

  return app;
}
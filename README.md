<div align="center"> <a href="https://fastify.dev/">
    <img
      src="https://github.com/fastify/graphics/raw/HEAD/fastify-landscape-outlined.svg"
      width="650"
      height="auto"
    />
  </a>
</div>

# FastifyApiBoilerplateJWT

An API Boilerplate to create a ready-to-use REST API in seconds with Fastify + Kysely and JWT Authentication

## Installation

```sh
npm install
```

`.npmrc` sets `min-release-age=7`: npm only installs versions published at least 7 days ago.

Set Environment for secret key JWT and other configurations

```sh
cp .env.example .env
```

In the project directory, you can run:

```sh
npm run dev:watch
```

To start the app in dev mode (TypeScript is recompiled and the server restarted on every change).
Open [http://localhost:3000](http://localhost:3000) to view it in the browser.

```sh
npm start
```

For production mode

## Lint

```sh
npm run lint       # what CI runs: any finding fails the build
npm run lint:fix   # same, applying the safe fixes
```

The code is linted with [oxlint](https://oxc.rs) (see `.oxlintrc.json`),
which parses TypeScript natively. It also runs in the pre-commit hook, before the type check.

## Test

```sh
npm run test
```

Run the test cases. The suite needs the test database (`docker compose up -d db-postgres-test`)
and a `.env.test` file (`cp .env.test.example .env.test`): the application has a single set of
`DB_*`/`EMAIL_*` variables and each environment supplies its own values. The `users` table of
the test database is emptied at the start of every test file.

`NODE_ENV` is never read by the application and should always be `production` (it is set in the
Dockerfile); behaviour is driven by dedicated variables only, e.g. `EXPOSE_ERROR_DETAILS=true`
to include the message of unexpected errors in responses during local development.

Services are tested against the real test database too (`buildDatabase()` in `test/helper.ts`):
the query builder is never mocked, only the mailer is.

Tests are compiled with `tsc` (see `test/tsconfig.json`) and run with the Node.js test runner on
the compiled output, so the coverage report (c8) reflects the real sources. The build fails when
coverage drops below 100% (lines, branches, functions, statements); see `.c8rc.json`.

```sh
npm run test:coverage   # same, plus an HTML report in coverage/
```

## Docker

There is a `docker-compose.yml` file for starting PostgreSQL with Docker.

```sh
docker compose up -d db-postgres        # development database, port 5432
docker compose up -d db-postgres-test   # test database, port 5433
```

After running, you can stop the Docker containers with

```sh
docker compose down
```

The `Dockerfile` builds the application image in two stages: the first compiles TypeScript with
all the dependencies, the final image contains only `dist/` and the production dependencies and
starts `node dist/server.js`. Configuration is passed at run time, no `.env` file is copied into
the image:

```sh
docker build -t fastify-api-boilerplate-jwt .
docker run --rm -p 3000:3000 --env-file .env fastify-api-boilerplate-jwt
```

Inside a container `DB_HOST=localhost` is the container itself: point it to the address of your
database. `pino-pretty` is a development dependency and is not in the image, so with
`LOG_LEVEL=debug` the container logs plain JSON.

## Health check and metrics

| Route | Authentication | Purpose |
| --- | --- | --- |
| `GET /health` | none | `200 {"status":"ok"}`; `503` when the event loop is under pressure or the database does not answer. For load balancers, the Docker `HEALTHCHECK` and Kubernetes probes. |
| `GET /metrics` | HTTP Basic (`SWAGGER_USER` / `SWAGGER_PASSWORD`) | Node.js metrics in Prometheus text format: heap used and heap total, RSS, CPU time, event loop utilization and delay. |

Requests are refused (`503`) on event loop delay and utilization only. There is no threshold on
memory: Node.js uses the memory it is given, so alert on `nodejs_heap_size_used_bytes` /
`process_resident_memory_bytes` from the metrics and let the container memory limit be the hard
stop. Example Prometheus scrape job:

```yaml
scrape_configs:
  - job_name: fastify-api
    metrics_path: /metrics
    basic_auth:
      username: <SWAGGER_USER>
      password: <SWAGGER_PASSWORD>
    static_configs:
      - targets: ['localhost:3000']
```

## Request limits and pagination

- Request bodies are limited to 1 MiB (`bodyLimit` in `src/app.ts`); larger requests are refused
  with `413` before being parsed. JSON is parsed on the main thread, so the limit also bounds how
  long a single request can keep the event loop busy. A route that needs more can raise it with
  the `bodyLimit` route option.
- `GET /api/users` returns one page at a time: `page` (default `1`) and `limit` (default `20`,
  maximum `100`). The response body is still an array of users, the total number of users is in
  the `X-Total-Count` response header.
- Connection, request and keep-alive timeouts are set in `src/app.ts`.

```sh
curl -i -H "Authorization: Bearer <token>" "http://localhost:3000/api/users?page=2&limit=50"
```

## Url Swagger for Api Documentation

```text
http://127.0.0.1:3000/docs
```

## License

[MIT licensed](LICENSE)

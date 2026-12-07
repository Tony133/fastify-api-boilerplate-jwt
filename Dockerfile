# ---- build: all dependencies (TypeScript is a devDependency), compile to dist/
FROM node:24-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
# --ignore-scripts: skips the `prepare` (husky) hook, there is no git repository here
RUN npm ci --ignore-scripts
COPY tsconfig.json ./
COPY @types ./@types
COPY src ./src
RUN npm run build:ts

# ---- runtime: production dependencies and the compiled output only
FROM node:24-alpine
# NODE_ENV only ever takes the value "production": behaviour never depends on it
# (see https://www.platformatichq.com/node-principles), dependencies such as
# pino and nodemailer just skip their development-only extras.
ENV NODE_ENV=production
WORKDIR /app
COPY package.json package-lock.json ./
# --ignore-scripts: `prepare` needs husky (a devDependency); argon2, the only
# production dependency with an install script, ships prebuilt binaries.
RUN npm ci --omit=dev --ignore-scripts && npm cache clean --force
COPY --from=build /app/dist ./dist
USER node
EXPOSE 3000
# GET /health answers 503 when the event loop is under pressure or the database
# does not answer (see src/plugins/under-pressure.plugin.ts).
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.FASTIFY_PORT || 3000) + '/health').then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"
# The server is started directly (not through `npm start`, which compiles
# first): node receives SIGTERM itself and shuts down gracefully.
CMD ["node", "dist/server.js"]

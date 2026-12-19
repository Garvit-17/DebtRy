# Tasks

## 1. Repository setup

- [x] 1.1 Create root `package.json` (npm workspaces `server`, `client`, scripts `dev`, `lint`, `format`, `test`), `.env.example`, ESLint flat config and Prettier config; verify `npm install` succeeds and `npx prettier --check .` runs
- [x] 1.2 Create `docker-compose.yml` (postgres:16, named volume, port 5432); verify with `docker compose config` if Docker is present, otherwise verify the YAML parses

## 2. Money helpers (tests first)

- [x] 2.1 Write `server/src/lib/money.test.js` covering every money scenario in the spec (`toPaise("1234.50")`, 0.10 + 0.20, invalid inputs, `pct`, zero whole) and confirm it fails
- [x] 2.2 Implement `server/src/lib/money.js` (`toPaise`, `fromPaise`, `addPaise`, `pct`) with no floating-point maths and verify the tests pass

## 3. Server foundation

- [x] 3.1 Create `server/package.json` (ESM, scripts `dev`, `start`, `test`) and install express, cors, dotenv, zod, prisma, @prisma/client, vitest, supertest; verify `npm ls` shows them
- [x] 3.2 Implement `src/config.js` (Zod-validated env, defaults) with a test that a missing `JWT_SECRET` or `DATABASE_URL` throws naming the variable
- [x] 3.3 Implement `AppError`, `errorHandler`, 404 handler and `app.js`/`server.js` split; add supertest tests for unknown route (404 `NOT_FOUND`), malformed JSON (400 `VALIDATION_ERROR`) and thrown error (500 `INTERNAL_ERROR`, no stack in body)
- [x] 3.4 Run `npx prisma init` with an empty schema, add `src/lib/db.js` exporting a Prisma client, and verify `npx prisma validate` passes
- [x] 3.5 Implement `GET /health` and add tests: DB up returns 200 `{status:"ok",db:"up"}`, DB failure (mocked) returns 503 `{status:"degraded",db:"down"}`; verify `npm test` is green

## 4. Client shell

- [x] 4.1 Scaffold Vite React app in `client/`, install antd, react-router-dom, @tanstack/react-query, axios; verify `npm run build` succeeds
- [x] 4.2 Build the layout shell: Ant Design sidebar with the five items, routes to placeholder pages, 404 page, query provider and axios instance; verify in the browser that each item opens its page and highlights

## 5. Documentation and end-to-end verification

- [x] 5.1 Write `README.md`: prerequisites, Docker quick start, Homebrew PostgreSQL alternative, env variables, run/test/lint commands, folder layout; verify each documented command runs as written
- [x] 5.2 With a real PostgreSQL running (Docker or Homebrew), run `curl localhost:4000/health` and confirm `{"status":"ok","db":"up"}`; stop the database and confirm 503
- [x] 5.3 Run `npm test`, `npm run lint` and `openspec validate bootstrap-project --strict`; all pass

## Workflow follow-up

- Archive the change after the Done-when checks pass, then commit.

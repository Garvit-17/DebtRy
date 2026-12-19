# Design

## Context

Greenfield repository: only `docs/` and `openspec/` exist. Machine has Node 26 and Homebrew, but **no Docker and no PostgreSQL**. Stack is fixed by `openspec/config.yaml`. See proposal.md for motivation.

## Goals / Non-Goals

**Goals:**
- A skeleton every later change can import without restructuring.
- `app.js` exports the Express app (no listen) so supertest can test it.
- Verifiable end to end: health check hits a real database.

**Non-Goals:**
- Authentication, business tables, uploads, audit log (later changes).
- Redis, Docker for the app itself, CI.

## Decisions

1. **npm workspaces at the repo root** (`server`, `client`) with one root `package.json` for shared scripts (`dev`, `lint`, `format`, `test`). Alternative: two independent packages. Workspaces give one install and one lockfile; cost is negligible.
2. **ESM everywhere** (`"type": "module"`), Express 4 (not 5), per the fixed stack.
3. **Config module** (`src/config.js`): loads `.env` via `dotenv`, validates with Zod, exports a frozen object. Throws on missing `DATABASE_URL`/`JWT_SECRET`; `server.js` catches and exits 1. Defaults: `PORT=4000`, `UPLOAD_DIR=./uploads`, `CLIENT_ORIGIN=http://localhost:5173` (CORS). Alternative: read `process.env` ad hoc, rejected as it hides missing config.
4. **Prisma with an empty schema** (datasource + generator only). Health uses `prisma.$queryRaw\`SELECT 1\``. Later changes add models and migrations. Alternative: `pg` directly for health, rejected as it creates a second DB client.
5. **Errors**: an `AppError(status, code, message, details)` class plus `errorHandler` middleware. Zod errors map to `VALIDATION_ERROR` 400/422 with `details`. Body-parser syntax errors map to 400. Unknown errors log via `console.error` and return generic 500.
6. **Money helpers** (`src/lib/money.js`): parse the decimal string with a strict regex (`^\d+(\.\d{1,2})?$`), split on `.`, build the integer with string and integer maths only; no `parseFloat`. `fromPaise` returns a string with two decimals. `pct(partPaise, wholePaise)` returns a number rounded to 2 decimals using integer arithmetic (`Math.round(part * 10000 / whole) / 100`); returns 0 when whole is 0. Alternative: decimal.js library, rejected as unnecessary for add/subtract/percentage.
7. **Database options**: `docker-compose.yml` (postgres:16, volume `clearx_pgdata`, port 5432, user/db/password `clearx`). README also documents `brew install postgresql@16`, `brew services start postgresql@16`, `createdb clearx`, with `DATABASE_URL=postgresql://<mac-user>@localhost:5432/clearx`. `.env.example` defaults to the Docker URL.
8. **Client**: Vite React (JS), Ant Design 5 `Layout` + `Menu`, React Router v6 with a `routes` table, TanStack Query provider and an axios instance (`VITE_API_URL`, default `http://localhost:4000`) set up but unused yet. Placeholder page component takes a title.
9. **Tooling**: ESLint 9 flat config (recommended + react plugins for client) and Prettier at the root; Vitest in `server` (node environment) with supertest.

## Risks / Trade-offs

- [No Docker/Postgres on this machine, so `/health` cannot be verified against a real DB until one is installed] → ask the developer to pick Docker Desktop or Homebrew PostgreSQL before the DB verification task; all other tasks and unit tests are DB-independent, and the health test mocks the DB for the "down" case.
- [Node 26 is newer than the Node 20 LTS the guide assumes] → set `engines: ">=20"` and avoid Node-version-specific features.
- [Prisma engine download requires network on first install] → documented in the README troubleshooting.

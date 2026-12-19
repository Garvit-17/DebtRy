# Proposal

## Why

ClearX has architecture docs and a UI prototype but no code. Every later change (auth, uploads, policy engine, cases, ledger) needs the same foundation: a running API, a database connection, a shared error shape, safe money helpers, a client shell and a test runner. Building it once, and verifying it, stops later AI-generated changes from each inventing their own conventions.

## What Changes

- Create a monorepo skeleton with `/server` (Express 4, ESM) and `/client` (React + Vite + Ant Design 5).
- Add `docker-compose.yml` for PostgreSQL 16 with a named volume, and document a Homebrew PostgreSQL alternative (Docker is not installed on the developer machine).
- Server: `app.js` / `server.js` split, env-only config that refuses to start without `DATABASE_URL` or `JWT_SECRET`, `GET /health` with a real DB check, standard error shape, 404 handler.
- Shared money helpers (`toPaise`, `fromPaise`, `addPaise`, `pct`) in integer paise, with unit tests.
- Initialise Prisma (empty schema, connection only).
- Client: layout shell with a sidebar (Policy setup, Case management, Settlement ledger, Users, Data management) and placeholder pages; no login yet.
- ESLint + Prettier, Vitest, `.env.example`, README with run commands.

## Capabilities

### New Capabilities
- `platform`: runnable local environment, configuration, health check, error contract, money arithmetic and client shell that all other capabilities build on.

### Modified Capabilities

None.

## Impact

- New folders: `server/`, `client/`, root `docker-compose.yml`, `.env.example`, `README.md`.
- New dependencies: express, prisma, @prisma/client, zod, dotenv, cors, vitest, supertest, eslint, prettier (server); react, vite, antd, react-router-dom, @tanstack/react-query, axios (client).
- No existing code or data is affected.
- Out of scope: authentication, any business tables, Redis, SSO, deployment.

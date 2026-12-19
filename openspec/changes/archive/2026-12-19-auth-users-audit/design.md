# Design

## Context

Builds on `bootstrap-project` (Express app factory `createApp`, `AppError`, error handler, Zod config, empty Prisma schema, Ant Design shell). The database is remote **Neon** and the connection string is not available yet. Guide sections 4.7 (roles) and Change 1 define scope. See proposal.md for motivation.

## Goals / Non-Goals

**Goals:**
- One auth middleware, one `requireRole`, one `audit()` helper reused by all later changes.
- Business logic testable without a live database (inject the Prisma client or transaction).
- DB-only guarantees (trigger, unique constraints, seed idempotency) verified in separate tasks once Neon is connected.

**Non-Goals:**
- SSO, refresh tokens, password reset by email, lockout and rate limiting (V1).
- Fine-grained permissions beyond the three roles.

## Decisions

1. **Prisma models.** `User` (uuid `id`, unique `employeeId`, `firstName`, `lastName`, `mobile`, unique `email` stored lower-case, `passwordHash`, enum `Role {maker, checker, admin}`, nullable enum `Designation {ACM, ZCM, NCM, ED, CEO}`, nullable self-relation `reportingManagerId`, `isActive`, timestamps). `AuditLog` (`BigInt` autoincrement id, nullable `actorId`, `action`, `entityType`, `entityId`, `beforeJson`, `afterJson` as Json, `createdAt`). Table names mapped to snake_case (`users`, `audit_logs`) with `@@map`.
2. **Neon connection.** The datasource gets `url = env("DATABASE_URL")` (pooled) and `directUrl = env("DIRECT_URL")` (direct, used by `prisma migrate`). `DIRECT_URL` is optional in app config because only the Prisma CLI reads it; it is required in `.env.example` comments. Both URLs need `sslmode=require`.
3. **Immutability trigger.** A hand-edited migration (`prisma migrate dev --create-only`, then append SQL) creates function `audit_logs_immutable()` raising an exception and `BEFORE UPDATE OR DELETE` triggers `FOR EACH ROW` plus a `BEFORE TRUNCATE` statement trigger. Alternative considered: revoke privileges; rejected because the app role owns the table on Neon.
4. **Audit helper.** `audit(tx, {actorId, action, entityType, entityId, before, after})` accepts a Prisma transaction client and writes one row; callers always pass the `tx` of their own `prisma.$transaction`. A `redact()` step strips keys named `password`, `passwordHash` from `before`/`after` so secrets can never be stored.
5. **Auth.** `bcryptjs` cost 10; `jsonwebtoken` HS256 with `JWT_SECRET`, `expiresIn: '8h'`, claims `sub`, `role`, `designation`. The `authenticate` middleware verifies the token **and loads the user by id** (so deactivation takes effect immediately) and attaches `req.user`. To avoid user enumeration through timing, login compares against a dummy hash when the email is unknown.
6. **Role guard.** `requireRole(...roles)` runs after `authenticate`; route files declare it explicitly. A small test walks the registered routes to assert every route except `/health` and `/auth/login` has `authenticate` (guards the "every endpoint" rule for later changes).
7. **Module layout and testability.** `modules/<name>/{routes,service,schema}.js`; services take `db` (Prisma client or tx) as their first argument. Unit tests pass a hand-written fake `db`; Zod schemas (password strength, designation rules) are tested directly with no DB at all.
8. **Validation rules in Zod.** Create-user schema uses `superRefine` for the designation rule; password regex requires 8+ chars, a letter and a digit; mobile 10 digits; email lower-cased and trimmed. Existence checks (manager, duplicates) live in the service; unique-constraint errors (`P2002`) map to `409 DUPLICATE` naming the field.
9. **Audit of logins.** Login success and failure write audit rows outside any business transaction (actor null on failure, attempted email in `after`). Audit entity type values are upper-case nouns (`USER`).
10. **Client.** `AuthProvider` keeps token in `localStorage`, sets the axios `Authorization` header, loads `/me` on start; `RequireAuth` and `RequireRole` route wrappers; the sidebar is built from the role: admin sees Users, Data management, Policy setup; maker sees Case management and Settlement ledger; checker sees Case management (approval panel arrives in a later change). A 401 response clears the token and returns to the login page. Users page uses an Ant Design table with filters; Create user is a form with a show/hide password toggle and conditional designation field.
11. **Seed.** `prisma/seed.js` upserts by email: `admin@clearx.test`, `maker1@clearx.test`, `maker2@clearx.test`, `acm@clearx.test`, `zcm@clearx.test`, `ncm@clearx.test`, `ed@clearx.test`, `ceo@clearx.test`; password `Passw0rd1` for all (demo only, documented in README). Reporting managers are chained ACM to ZCM to NCM to ED to CEO.

## Risks / Trade-offs

- [Live DB unavailable now, so trigger, migration and seed cannot be run yet] → they are isolated in their own task group at the end; everything else is verified with fakes and runs offline.
- [Loading the user on every request adds a query] → acceptable at this scale; an index on the primary key makes it a single lookup.
- [Demo password in the seed is weak] → seed refuses to run when `NODE_ENV=production`.
- [Neon pooled connections (PgBouncer) can break migrations] → migrations always use `DIRECT_URL`.
- [Zod 4 and Prisma error shapes differ from older docs] → tests pin the behaviour the specs require.

## Open Questions

- Should an admin be able to reset another user's password in this change? Assumed yes via `PUT /users/:id` with an optional `password`; revisit if the business wants a separate flow.

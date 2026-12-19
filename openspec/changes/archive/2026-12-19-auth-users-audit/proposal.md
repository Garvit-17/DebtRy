# Proposal

## Why

Every later capability (uploads, policy, cases, approvals, ledger) needs to know who is acting, what they are allowed to do, and must leave a tamper-proof record. Building login, roles, user management and the audit log first means later changes reuse one auth middleware and one audit helper instead of inventing their own.

## What Changes

- Add email + password login returning a JWT, a `GET /me` endpoint, and server-side role guards for the roles `admin`, `maker` and `checker`.
- Add admin-only user management (list, create, update, deactivate) with the rule that a checker must have a designation (ACM, ZCM, NCM, ED, CEO) and makers and admins must not.
- Add an append-only audit log: a shared `audit()` helper used inside transactions, a database trigger that blocks UPDATE and DELETE, and an admin-only read endpoint.
- Add Prisma models for users and audit logs, a Neon-compatible migration setup (`DATABASE_URL` for the app, `DIRECT_URL` for migrations), and an idempotent demo seed (1 admin, 2 makers, 5 checkers).
- Client: login page, auth context with token storage, role-based menu and route guards, Users list page and Create user form.

## Capabilities

### New Capabilities
- `auth`: login, token issuance and verification, current-user endpoint, role-based access guard.
- `users`: admin management of users, roles, designations and reporting managers.
- `audit-log`: immutable record of who did what, with a shared write helper and an admin read endpoint.

### Modified Capabilities

None.

## Impact

- New Prisma models `User` and `AuditLog`, first migration, a raw-SQL immutability trigger, `server/prisma/seed.js`.
- New server modules `auth`, `users`, `audit`; new middleware `auth` and `requireRole`; new deps `jsonwebtoken`, `bcryptjs`.
- Client: new pages and an auth provider; the sidebar now depends on the signed-in role.
- `.env.example` and `README.md` gain `DIRECT_URL` and seed instructions.
- Database-dependent verification needs the Neon connection string (bootstrap task 5.2 is also waiting on it).
- Out of scope: SSO, password reset by email, rate limiting and account lockout (V1), refresh tokens.

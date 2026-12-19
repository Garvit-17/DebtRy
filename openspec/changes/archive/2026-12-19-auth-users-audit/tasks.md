# Tasks

## 1. Data model and config

- [x] 1.1 Add `jsonwebtoken` and `bcryptjs` to `server`, add `DIRECT_URL` to `.env.example` and README, and verify `npm ls -w server` lists them
- [x] 1.2 Add `User` and `AuditLog` models, `Role` and `Designation` enums and `directUrl` to `prisma/schema.prisma`; verify `npx prisma validate` and `npx prisma generate` succeed with dummy URLs

## 2. Audit helper and middleware (tests first)

- [x] 2.1 Write tests for `audit()` (writes one row with given fields, strips `password` and `passwordHash` from before/after) using a fake transaction client, and confirm they fail
- [x] 2.2 Implement `src/lib/audit.js` and verify the tests pass
- [x] 2.3 Write tests for `authenticate` (missing, malformed, bad-signature, expired token, unknown user, inactive user all give 401 `UNAUTHENTICATED`) and `requireRole` (403 `FORBIDDEN`), then implement `middleware/auth.js` and `middleware/requireRole.js`; verify green

## 3. Auth module

- [x] 3.1 Write tests for the login service: success returns token with `sub`, `role`, `designation` and 8h expiry, wrong password and unknown email give the same 401 `INVALID_CREDENTIALS`, inactive gives 403 `USER_INACTIVE`, audit entries `LOGIN_SUCCESS`/`LOGIN_FAILED` written without passwords; confirm they fail
- [x] 3.2 Implement `modules/auth` (schema, service, routes for `POST /auth/login` and `GET /me`) and mount in `app.js`; verify supertest tests with a fake db pass, including no password field in any response

## 4. Users module

- [x] 4.1 Write Zod schema tests for create/update user (password strength, checker needs designation, maker/admin must not have one, email normalised, mobile format); confirm they fail
- [x] 4.2 Implement the user schemas and verify the tests pass
- [x] 4.3 Write service tests for create (duplicate employee id/email gives 409 `DUPLICATE` naming the field, reporting manager must exist, be active and not be self), update, deactivate/reactivate, admin cannot deactivate self (409 `CANNOT_DEACTIVATE_SELF`), and audit entries `USER_CREATED`/`USER_UPDATED`/`USER_DEACTIVATED` with no password data; confirm they fail
- [x] 4.4 Implement `modules/users` (service and routes `GET/POST /users`, `PUT /users/:id`, list filters role/status/search with pagination, all admin-only) and verify service and supertest tests pass, including 403 for maker and checker

## 5. Audit read endpoint and route guard test

- [x] 5.1 Implement `GET /audit` (admin only, filters `entity_type` and `entity_id`, newest first, paginated) with tests for ordering, filtering and 403 for non-admins
- [x] 5.2 Add a test that walks the Express route table and fails if any route except `/health` and `POST /auth/login` lacks the authenticate middleware; verify it passes

## 6. Client

- [x] 6.1 Build `AuthProvider`, axios token header and 401 handling, `RequireAuth` and `RequireRole` wrappers and the Login page; verify in the browser against a mocked API response that login stores the token and redirects
- [x] 6.2 Make the sidebar role-aware (admin, maker, checker menus) and add the signed-in user and Sign out to the header; verify each role sees only its menu items
- [x] 6.3 Build the Users page (table, filters for role, status and search) and the Create user form (required fields, show/hide password, designation shown and required only for role checker, field-level server errors); verify with the browser and `npm run build -w client`

## 7. Database-dependent work (needs the Neon connection string)

- [x] 7.1 Set `DATABASE_URL` and `DIRECT_URL` in `server/.env`, run `prisma migrate dev --create-only --name auth_users_audit`, append the trigger SQL (UPDATE, DELETE, TRUNCATE guards on `audit_logs`) to the migration and apply it; verify `UPDATE audit_logs SET action='x'` and `DELETE FROM audit_logs` both fail with the trigger error
- [x] 7.2 Implement `prisma/seed.js` (idempotent upserts, refuses to run when `NODE_ENV=production`) and `npm run seed`; verify running it twice leaves 8 users and the password hashes verify
- [x] 7.3 End-to-end check with the running API: log in as each seeded role, confirm `GET /users` is 403 for a maker, create a checker without designation is rejected, and a failed login appears in `GET /audit`
- [x] 7.4 Document seed logins, migrations on Neon and the audit trigger in README; run `npm test`, `npm run lint` and `openspec validate auth-users-audit --strict`

## Workflow follow-up

- Archive the change once the database-dependent checks pass, then commit.

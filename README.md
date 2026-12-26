# ClearX: Settlement Approvals Platform (MVP)

Internal tool for approving loan settlements. See [docs/architecture.md](docs/architecture.md) and [docs/mvp-build-guide.md](docs/mvp-build-guide.md).

## Prerequisites

- Node.js 20 or newer
- A PostgreSQL 16 database. Pick **one**:
  - **Homebrew (local):** `brew install postgresql@16 && brew services start postgresql@16 && createdb clearx`. If another Postgres already uses port 5432, add `port = 5433` to `/opt/homebrew/var/postgresql@16/postgresql.conf`, restart the service and use `createdb -p 5433 clearx`.
  - **Docker:** `docker compose up -d` (uses `docker-compose.yml`, port 5432).
  - **Neon (remote):** create a project at neon.tech and copy both connection strings (pooled and direct). Some company networks (for example Zscaler) block Neon's hostnames at DNS level; use a local database there.

## Quick start

```bash
npm install
cp .env.example .env            # in the repo root, then edit it (server also reads server/.env)
npm run migrate -w server       # create tables and the audit-log trigger
npm run reset -w server         # drop, migrate and load the full demo dataset
npm run dev                     # API on :4000 and client on :5173
```

`npm run reset -w server` (and the shorter `npm run reset` from the repo root) wipes the
target database, re-applies all migrations, and runs the seed — the fastest way to get a
fully-populated demo environment or to recover from a messy local database. It is
destructive: never point it at anything but a disposable local/dev database.

### Environment variables (`.env` in the repo root)

| Variable        | Required       | Default                 | Notes                                                           |
| --------------- | -------------- | ----------------------- | --------------------------------------------------------------- |
| `DATABASE_URL`  | yes            |                         | App connection. Neon: the pooled URL, ending `?sslmode=require` |
| `DIRECT_URL`    | for migrations |                         | Used by `prisma migrate`. Same as `DATABASE_URL` unless on Neon |
| `JWT_SECRET`    | yes            |                         | Long random string                                              |
| `PORT`          | no             | `4000`                  |                                                                 |
| `UPLOAD_DIR`    | no             | `./uploads`             | Local file storage                                              |
| `CLIENT_ORIGIN` | no             | `http://localhost:5173` | Allowed CORS origin                                             |

The server refuses to start if `DATABASE_URL` or `JWT_SECRET` is missing. Example local URLs:

- Docker: `postgresql://clearx:clearx@localhost:5432/clearx`
- Homebrew: `postgresql://<your-mac-username>@localhost:5432/clearx` (or `:5433`)

### Check it works

```bash
curl localhost:4000/health
# {"status":"ok","db":"up"}   (503 {"status":"degraded","db":"down"} if the database is unreachable)
```

## Demo logins (demo data only)

`npm run seed -w server` creates these users. **All use the password `Passw0rd1`.** The seed is safe to run repeatedly, never resets existing passwords, and refuses to run when `NODE_ENV=production`.

| Email                                      | Role    | Designation |
| ------------------------------------------ | ------- | ----------- |
| `admin@clearx.test`                        | admin   |             |
| `maker1@clearx.test`, `maker2@clearx.test` | maker   |             |
| `acm@clearx.test`                          | checker | ACM         |
| `zcm@clearx.test`                          | checker | ZCM         |
| `ncm@clearx.test`                          | checker | NCM         |
| `ed@clearx.test`                           | checker | ED          |
| `ceo@clearx.test`                          | checker | CEO         |

Reporting chain: ACM → ZCM → NCM → ED → CEO.

### Demo dataset

The seed also loads 100 fake loans (across Personal/Business/Vehicle/Gold loan products
and 5 cities), collateral for roughly 60 of them, additional data (guarantor, contact
history) for roughly 40, a sample approval policy (principal/interest/charges rules), and
6 settlement cases in varied stages — one pending at level 1, one pending at level 2, one
sent back for rework, one fully approved, one shared with the customer awaiting consent,
and one in the ledger with a partial payment recorded. Re-running the seed is idempotent:
it upserts the same rows and never touches an already-active policy or an existing case.

## Data upload (loan, collateral, additional data)

- Admins upload data from **Data management**, one card per file type — **Settlement eligible cases** (loan), **Collateral data** and **Additional data** — each via the same 3-step flow (download template → upload → review and import) at `/data/:type/upload`: download the `.xlsx` template, fill one row per record, upload (`.xlsx` or `.csv`, up to 10 MB / 10,000 rows), review the classified rows (New / Updated / Error), then import. Only error-free files can be imported; errors can be downloaded as a CSV.
- Legacy `.xls` files are rejected — re-save as `.xlsx` or `.csv` first (the `exceljs` library used for parsing cannot read the old binary format).
- Column headers are matched flexibly (case/space/underscore-insensitive) against the canonical list and common aliases, defined per type in `server/src/modules/import-framework/types/{loan,collateral,additional}.js`.
- Collateral and additional-data rows require their `loan_id` to already exist (loan data must be uploaded first); unknown loan ids are rejected with "Loan not found; upload loan data first". A loan can have many collateral rows (not unique in file) but at most one additional-data row (duplicate loan ids in the same additional-data file are an error).
- Collateral import **replaces** a loan's entire set of collateral rows with the ones in the uploaded file (delete-then-insert, in the same transaction as the import) — every valid collateral row is classified `New`, since there is no row-level "Updated" concept. Additional data is upserted by loan id as usual.
- Generate realistic dummy data for local development/demo with `npm run sample-data -w server`, which writes `sample-data/loans_valid_100.xlsx`, `loans_valid_100.csv`, `loans_with_errors.xlsx`, `collateral_valid.xlsx`, `collateral_with_errors.xlsx`, `additional_valid.xlsx`, `additional_with_errors.xlsx` and a `sample-data/README.md` describing the seeded errors. Generation is deterministic (seeded PRNG), so the same files are produced every run; upload the loan file first since the collateral/additional fixtures reference its loan ids.
- Makers see loans in **Loans** with the customer mobile number masked (`98******10`); admins see it unmasked in both the list and loan detail. The loan detail drawer also shows that loan's collateral (table) and additional data (description list), with empty states when none has been uploaded.

## Policy and the approval rule engine

- Admins define the approval policy on **Policy setup**: a list of rules, each with a `component` (`principal`/`interest`/`charges`/`total`), a `when` clause (`all`/`any` of `{field, op, value}` conditions), and `then`/`else` approval levels (designations + AND/OR). "Load sample policy" starts from the prototype's example; "Add rule" builds one from scratch.
- `evaluatePolicy(rulesJson, facts)` (`server/src/modules/rule-engine/engine.js`) is a pure function — no database or network access — that evaluates every rule whose component has a waiver greater than 0, merges the matched rules' levels by level number (union designations, AND beats OR, dedupe keeping a designation only at its lowest level, renumber without gaps), and returns `{ levels, matchedRules }`. It is covered by the 12-row test matrix in `engine.test.js`.
- `PUT /policy` (admin only) validates `rules_json` with Zod and, in one transaction, saves a new row with `version = previous + 1` and deactivates the old one — policy rows are never updated or deleted. `GET /policy` returns the active policy; `GET /policy/versions` lists history; `GET /policy/sample` returns the example policy; none of these ever change what's stored.
- `POST /policy/preview` runs the engine against a candidate `rules_json` and a sample set of facts without saving anything — this is what the Policy setup page's "Test your policy" panel calls, rendering the resulting route as level chips (e.g. `L1: ACM` then `L2: ZCM`).

## Settlement cases

- Makers create a settlement offer on **Case management → Create settlement offer**: pick a loan, waive some or all of its outstanding `principal`/`interest`/`charges` (0 ≤ waiver ≤ outstanding per component, total waiver > 0), define a payment plan (one or more instalments, strictly increasing future due dates, amounts summing exactly to `outstanding − waiver`), optionally attach documents (PDF/JPG/PNG, ≤10 files, ≤5MB each) and remarks, then submit. The approval route (one or more levels of designations) is computed from the active policy via `evaluatePolicy` at creation time and frozen on the case — a later policy edit never changes an existing case's route. "Preview approval route" (`POST /cases/preview-route`) lets a maker see the likely route before submitting, without persisting anything.
- A loan can have **at most one open case at a time** — enforced both by a Postgres partial unique index (`one_open_case_per_loan`, excluding `Rejected`/`CustRejected`/`Closed` statuses) and an app-level check, so a second attempt is rejected with a clear "This loan already has an open case" error. Case ids are sequential and display as `STL-00001`, `STL-00002`, etc.
- If a case is sent back for rework, the maker can **resubmit** it (`PUT /cases/:id`) with a revised waiver/payment plan: the case returns to `Pending` at level 1, its approval route is recomputed against whichever policy is active *now*, and a new revision of approval steps is created — older revisions are kept for history, not deleted.
- **Case management** lists cases role-scoped (makers see their own; checkers see cases where they hold or held an approval step; admins see all), with status filter tabs and search by case id, loan id or customer name. The case detail page shows the waiver breakdown, payment plan, an approval timeline (grouped by level), attached documents and a read-only loan summary.

## Database, migrations and the audit log

- Schema lives in `server/prisma/schema.prisma`. Create or apply migrations with `npm run migrate -w server` (reads `.env` from the repo root).
- On Neon, migrations use `DIRECT_URL` (non-pooled); the app uses `DATABASE_URL` (pooled).
- `audit_logs` is **append-only**: a database trigger rejects `UPDATE`, `DELETE` and `TRUNCATE`. Because of that, rows cannot be cleaned up; to wipe a dev database, reset it as a whole (`npm run prisma -w server -- migrate reset`, which Prisma asks you to confirm).
- `GET /audit?entity_type=USER&entity_id=<id>` (admin only) shows the history.

## Commands

| Command                             | What it does                                |
| ----------------------------------- | ------------------------------------------- |
| `npm run dev`                       | API and client together                     |
| `npm run dev:server` / `dev:client` | One side only                               |
| `npm test`                          | Server tests (Vitest, no database needed)   |
| `npm run lint` / `npm run format`   | ESLint / Prettier                           |
| `npm run migrate -w server`         | Create/apply Prisma migrations              |
| `npm run seed -w server`            | Load demo users and the full demo dataset   |
| `npm run reset -w server`           | Drop, migrate and reload the demo dataset   |
| `npm run build -w client`           | Production build of the client              |
| `node server/test/devFakeServer.js` | Dev only: API on an in-memory fake database |

## Layout

```
client/   React + Vite + Ant Design (src/pages, components, auth, api)
server/   Express API (src/modules, lib, middleware) + prisma/ (schema, migrations, seed)
docs/     Architecture, build guide, prototype
openspec/ Specs and change history
```

## Demo script (5 minutes)

Sign in as the users in the [demo logins](#demo-logins-demo-data-only) table above (password `Passw0rd1` for all).

1. **Admin**: upload loans, upload collateral, show history (**Data management**).
2. **Admin**: show the active policy and the "Test your policy" panel (**Policy setup**).
3. **Maker**: create a settlement offer with a ₹15,000 principal waiver (**Case management → Create settlement offer**).
4. **ACM** approves; then **ZCM** approves (**Approval panel**).
5. **Maker**: share the offer, then record the customer's acceptance (**Case management**, on the approved case).
6. **Maker**: record two payments and show the resulting ledger status (**Settlement ledger**).
7. **Admin**: show the audit trail for the case, and try (and fail) to edit it directly — the `audit_logs` table rejects `UPDATE`/`DELETE` at the database level.

The seeded sample cases already cover most of these states (see [Demo dataset](#demo-dataset)), so you can jump straight to any step without redoing the earlier ones.

## Known limitations

This MVP deliberately does not include (see `docs/mvp-build-guide.md` section 10 for the full rationale):

- SSO login
- Real SMS/email delivery with DLT templates (notifications are logged to the console/database only)
- Redis/BullMQ-backed background processing for imports
- Plain-English (LLM-assisted) policy authoring
- S3/Blob storage for uploaded documents (local disk only)
- Cloud hosting, CI/CD, monitoring, or backups
- Repossession-eligible data upload
- Manual (pre-approved) ledger entries
- Reporting dashboards
- Fine-grained, permission-based data masking (masking today is role-based only, e.g. maker vs. admin)
- A security review

Each of these is expected to arrive later as its own change on top of this MVP.

## Troubleshooting

- `npm install` fails with a cache permission error: run `npm install --cache /tmp/clearx-npm-cache`.
- Prisma needs network access on first install to download its engine. After a schema change run `npx prisma generate` inside `server/`.
- `/health` says `db: down`: check `DATABASE_URL`, that Postgres is running (`pg_isready -p <port>`), and that nothing else owns the port.
- Neon errors: the URL must contain `sslmode=require`. If the hostname does not resolve (`nslookup` says REFUSED), your network or security client blocks it.
- Port 4000 already in use: another API instance is running; stop it or set `PORT`.

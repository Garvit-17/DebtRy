# ClearX MVP: Build Guide for OpenSpec + Vibe Coding

This guide tells you **exactly what to build, in what order, and what to paste into your AI coding tool** at each step. It turns [architecture.md](architecture.md), [infra-and-budget.md](infra-and-budget.md) and the *Settlement Approvals Prototype* into a sequence of small, testable OpenSpec changes.

**The MVP goal (one sentence):** on a laptop, an Admin uploads loans and writes a policy, a Maker creates a settlement case, the right approvers approve level by level, the customer's answer is recorded, and the accepted settlement is tracked in a ledger until fully paid, with every action in an audit log.

---

## 0. How to use this guide

1. Do the **one-time setup** (section 2).
2. Work through **Changes 0-8 (section 5) strictly in order**. Each change is one OpenSpec change folder.
3. For each change: paste the prompt, **read the generated proposal/specs/tasks before approving**, apply, run the checks in "Done when", archive, commit.
4. Never start the next change until the "Done when" list is green. Vibe-coded bugs compound; small verified steps are the whole trick.

> **Keep this file and `architecture.md` in the repo** (put them in `/docs`). Every prompt below tells the AI to read them, so it always has the same source of truth.

---

## 1. Decisions already made (do not let the AI re-decide these)

These are fixed so the AI does not drift. Where this differs from `architecture.md`, it is marked **(MVP change)**.

| Topic | Decision |
|---|---|
| Repo | One Git repo, two folders: `/client`, `/server`, plus `/docs` and `docker-compose.yml` |
| Language | **JavaScript** (ES modules), Node 20+. No TypeScript |
| Backend | Express 4 + **Prisma** (PostgreSQL 16) + **Zod** validation |
| Frontend | React + Vite + **Ant Design 5** + React Router + TanStack Query + axios |
| Auth | Email + password, JWT in `Authorization: Bearer`, `bcryptjs` for hashing |
| Excel | `exceljs` to read uploads and write templates and error reports |
| Files | Local folder `server/uploads/` behind a small `storage` module (swap to S3 later) |
| Tests | **Vitest** + **supertest** (server). Rule engine must have heavy unit tests |
| Queue **(MVP change)** | **Skip Redis/BullMQ.** A 10,000-row file parses in seconds. Import runs in the request through a `importService` function, so a queue can wrap it in V1 |
| Plain-English policy **(MVP change)** | **Skip text parsing.** Admin builds rules in a structured form. Keep a free-text `source_text` note field only |
| SMS/email **(MVP change)** | A `notifier` module that only writes to the console and a `notifications_log` table |
| Money | DB: `NUMERIC(14,2)`. In code: convert to **integer paise** at the edge (`toPaise` / `fromPaise` helpers) and never use floating-point maths on money |
| Dates | Stored as `DATE`/`TIMESTAMPTZ`. Excel input `DD-MM-YYYY`. API uses ISO `YYYY-MM-DD` |
| IDs | Cases: `STL-00001` style from a DB sequence. Users: uuid |
| API errors | Always `{ "error": { "code": "VALIDATION_ERROR", "message": "...", "details": [...] } }` with correct HTTP status |
| Ports | API `4000`, client `5173`, Postgres `5432` |
| Config | Everything from `.env` (`DATABASE_URL`, `JWT_SECRET`, `UPLOAD_DIR`, `PORT`). Provide `.env.example` |
| Data | **Fake data only.** Never real customer data |

### Domain glossary (paste into project.md)

- **Maker**: creates settlement offers, records customer response and payments.
- **Checker / Approver**: a user with role `checker` and a **designation** (`ACM`, `ZCM`, `NCM`, `ED`, `CEO`). Seniority order: ACM < ZCM < NCM < ED < CEO.
- **Admin**: manages users, uploads data, edits the policy.
- **Waiver**: money the company agrees not to collect. Split into **principal**, **interest**, **charges** (charges = `fees_due`).
- **Settlement amount** = total outstanding − total waiver. What the customer pays.
- **Level**: one stage of approval. Level 2 starts only after Level 1 is fully approved.
- **AND level**: every designation listed must approve. **OR level**: any one is enough.

---

## 2. One-time setup

### 2.1 Install

```bash
node -v            # must be 20 or newer
docker --version   # Docker Desktop running
git --version
npm install -g @fission-ai/openspec@latest
openspec --version
```

### 2.2 Create the repo

```bash
mkdir clearx && cd clearx
git init
# copy architecture.md, infra-and-budget.md, this file, and the prototype HTML into ./docs
mkdir docs
openspec init
```

`openspec init` asks which AI tool you use (Claude Code, Cursor, Copilot, etc.) and creates an `openspec/` folder plus the slash commands for your tool.

> **OpenSpec versions differ.** Older versions give `/openspec:proposal`, `/openspec:apply`, `/openspec:archive`. Newer versions use `/opsx:propose`, `/opsx:apply`, `/opsx:archive`. Run `openspec --help` and look at the commands your tool received after `init`; **use whichever your install created**. The rest of this guide says "propose / apply / archive" for either.

### 2.3 What OpenSpec creates and what each file means

```
openspec/
  project.md              # (or config.yaml in newer versions) permanent project context for the AI
  specs/                  # the CURRENT truth: what the system does, by capability
    <capability>/spec.md
  changes/                # work in progress: one folder per change
    <change-name>/
      proposal.md         # why + what changes
      design.md           # optional: technical decisions
      tasks.md            # checkbox list the AI works through
      specs/<capability>/spec.md   # the DELTA: ADDED / MODIFIED / REMOVED requirements
  changes/archive/        # finished changes (after archive)
```

**The loop:** `propose` writes a change → you review → `apply` builds it → you test → `archive` merges the delta into `openspec/specs/`.

### 2.4 Fill `openspec/project.md` (do this before anything else)

Paste this as the file content (adapt the header if your version uses `config.yaml`):

````markdown
# ClearX: Settlement Approvals Platform (MVP, local)

## Purpose
Internal tool for a lender. A borrower cannot repay in full; the company accepts less (a settlement)
and waives the rest. Bigger waivers need more senior approval. Approved settlements are accepted by the
customer, then tracked in a ledger until paid.

## Source documents (read before every change)
- docs/architecture.md   (data model, statuses, API list)
- docs/mvp-build-guide.md (decisions, order of work, acceptance checks)
- docs/Settlement Approvals Prototype.html (UI reference; open in a browser)

## Tech stack (fixed, do not substitute)
- JavaScript (ESM), Node 20
- Server: Express 4, Prisma, PostgreSQL 16, Zod, jsonwebtoken, bcryptjs, multer, exceljs
- Client: React + Vite, Ant Design 5, React Router, TanStack Query, axios
- Tests: Vitest, supertest
- Local infra: docker-compose (Postgres only). No Redis in MVP.

## Conventions
- Folders: /server/src/modules/<module>/{routes,service,schema,*.test}.js ; /client/src/pages, /components, /api
- Route handlers are thin: validate (Zod) -> call service -> return JSON. Business rules live in services.
- Every state-changing action runs in ONE DB transaction and writes an audit_logs row in that same transaction.
- Money: NUMERIC(14,2) in DB; integer paise in code via shared helpers. Never float maths on money.
- Role checks happen on the SERVER for every endpoint. Hiding a button in the UI is not security.
- Error shape: { error: { code, message, details } }.
- No real customer data anywhere; only seed/fake data.
- Config only from environment variables.

## Domain rules (must always hold)
- A maker cannot approve their own case.
- An approver can only act on a case whose CURRENT level has a pending step for THEIR designation.
- Reject and send-back require a non-empty comment.
- A loan can have only one open case (not Rejected/CustRejected/Closed) at a time.
- audit_logs is append-only (DB trigger blocks UPDATE and DELETE).
- A case stores the policy version used at creation; later policy edits never change old cases.
- Waiver percentages are always calculated on the server, never trusted from the client.

## Out of scope for MVP
SSO, real SMS/email, cloud hosting, Redis/queues, plain-English policy parsing, performance tuning.
````

Commit: `git add -A && git commit -m "chore: init repo + openspec"`.

---

## 3. Target architecture (MVP, local)

```mermaid
flowchart LR
    B[Browser :5173] --> C[React + Vite]
    C -->|REST JSON + JWT| A[Express API :4000]
    A --> P[(PostgreSQL in Docker)]
    A --> F[server/uploads folder]
    A --> L[Console notifier]
```

### Final folder layout

```
clearx/
  docker-compose.yml
  .env.example
  docs/
  openspec/
  server/
    package.json
    prisma/ schema.prisma, migrations/, seed.js
    uploads/                      (git-ignored)
    src/
      app.js  server.js  config.js
      lib/    money.js  errors.js  db.js  storage.js  excel.js  audit.js  notifier.js
      middleware/ auth.js  requireRole.js  validate.js  errorHandler.js
      modules/
        auth/  users/  uploads/  loans/  policy/  cases/  approvals/  ledger/  audit/
  client/
    package.json  vite.config.js
    src/ main.jsx  App.jsx  api/  components/  pages/  auth/
```

---

## 4. Rules and data you must get exactly right

Vibe coding goes wrong on **business logic**, not on screens. These sections are the contract. Paste them into the relevant change prompts or point the AI at them.

### 4.1 Policy JSON (the structure the rule engine runs)

One policy = an ordered list of rules. Stored in `policies.rules_json`.

```json
{
  "rules": [
    {
      "name": "Principal waiver",
      "component": "principal",
      "when": {
        "all": [
          { "field": "principal_waiver",     "op": "<=", "value": 20000 },
          { "field": "principal_waiver_pct", "op": "<=", "value": 20 }
        ]
      },
      "then": [
        { "level": 1, "designations": ["ACM"], "type": "AND" },
        { "level": 2, "designations": ["ZCM"], "type": "AND" }
      ],
      "else": [
        { "level": 1, "designations": ["CEO"], "type": "AND" }
      ]
    }
  ]
}
```

- `component`: `principal` | `interest` | `charges` | `total`. A rule is **evaluated only if that component's waiver is greater than 0**.
- `when` is either `{ "all": [conditions] }` or `{ "any": [conditions] }`. Condition = `{ field, op, value }`.
- `field` allowed values: `principal_waiver`, `principal_waiver_pct`, `interest_waiver`, `interest_waiver_pct`, `charges_waiver`, `charges_waiver_pct`, `total_waiver`, `total_waiver_pct`, plus loan facts `current_dpd`, `is_npa` (boolean as `true`/`false`).
- `op`: `<`, `<=`, `>`, `>=`, `==`, `!=`. Amounts are rupees, percents are 0-100.
- `then` is used when `when` is true; otherwise `else` (may be empty `[]`).
- Level `type`: `AND` (all designations approve) or `OR` (any one approves). Level numbers start at 1.
- Percentage = `waiver ÷ that component's outstanding × 100`, rounded to 2 decimals. `total_waiver_pct` uses total outstanding. If outstanding is 0, pct is 0.

### 4.2 How several rules combine into one approval route (deterministic)

1. Evaluate every applicable rule → each yields a list of levels.
2. Merge **by level number**: the designations at the same level are unioned (duplicates removed).
3. A merged level's `type` is `AND` if **any** contributing level is `AND`, else `OR`.
4. Sort levels ascending and **renumber to 1,2,3…** with no gaps.
5. If no rule applies (no waiver at all) → route is empty → **the case is rejected at creation with a validation error** ("A settlement needs a waiver greater than zero").
6. A designation that appears in a lower level is **not repeated** in a higher level of the same route (first occurrence wins; drop empty levels).

> ⚠ This merge rule is a **documented assumption** (the prototype does not define it). Confirm it with the business owner and change section 4.2 here if they disagree; the engine is a pure function so the change is small.

The engine must be a **pure function**: `evaluatePolicy(rulesJson, facts) -> { levels: [{level, designations, type}], matchedRules: [names] }`. No database inside it. This makes it trivially testable.

### 4.3 Case status machine (the only legal moves)

| From | Action | To | Who |
|---|---|---|---|
| (none) | submit | `Pending` | Maker |
| `Pending` | level fully approved, more levels exist | `Pending` (`current_level` + 1) | Approver |
| `Pending` | final level fully approved | `Approved` | Approver |
| `Pending` | reject | `Rejected` (end) | Approver |
| `Pending` | send back | `Rework` | Approver |
| `Rework` | edit + resubmit | `Pending` (route re-evaluated, level 1) | Maker |
| `Approved` | share with customer | `Consent` | Maker |
| `Consent` | customer accepts | `Accepted` then immediately `InLedger` | Maker |
| `Consent` | customer rejects (remarks required) | `CustRejected` (end) | Maker |
| `InLedger` | last instalment fully paid | `Closed` (end) | system |

Anything else must return `409 INVALID_STATE`. Implement it as one function `assertTransition(from, action)` with a table, and unit-test every illegal move.

**Approval steps:** at creation, insert one row per designation per level. Level 1 rows start `pending`, all later rows `waiting`.
- AND level: level completes when **all** its rows are `approved`.
- OR level: the first `approved` row completes the level; the other rows at that level become `skipped`.
- When a level completes: if a next level exists, set its rows to `pending` and increment `current_level`; else case → `Approved`.
- Reject or send-back: that row gets the decision; all other open rows become `skipped`.
- On rework resubmit: old steps stay (history), new steps are created, and `settlement_cases.revision` is incremented. Queries for "current steps" filter on the latest revision.

### 4.4 Case creation validation (server side)

Input: `loan_id`, per-component `waiver_amount` (principal, interest, charges), `payment_plan` (list of `{due_date, amount}`), `maker_remarks`, documents (optional).

- Loan must exist and have no open case.
- Component outstanding is **snapshotted from the loan**: principal = `principal_outstanding`, interest = `interest_due`, charges = `fees_due`. `total_outstanding` = sum of these three.
- `0 ≤ waiver ≤ outstanding` for each component; total waiver > 0.
- `final_settlement_amount = total_outstanding − total_waiver`.
- Payment plan: at least 1 instalment; each `amount > 0`; due dates strictly increasing and not in the past; **sum of amounts must equal `final_settlement_amount` exactly** (compare in paise).
- Server computes `waiver_pct`; ignore any percentage sent by the client.
- Saves the active policy's `id` on the case. If no active policy exists → `409 NO_ACTIVE_POLICY`.

### 4.5 Ledger rules

- When a case reaches `Accepted`, in the same transaction: create `ledger_entries` (source `approval`) and one `ledger_instalments` row per plan item, set case `InLedger`.
- Payment: `amount > 0`; applied to the **oldest unpaid instalment first**, spilling into the next ones; total paid may **never exceed** the remaining settlement amount (`422 OVERPAYMENT`).
- Instalment status: `unpaid` → `partly_paid` → `paid`. Ledger status: `Not started` (nothing paid), `Partly paid`, `Fully paid`, `Overdue` (any unpaid instalment with a past due date and not fully paid; this wins over Partly paid).
- When every instalment is `paid`: ledger `Fully paid` and case `Closed`.

### 4.6 Upload file formats

All three files: `.xlsx`, `.xls` or `.csv`, header row on row 1, **max 10,000 rows**, header matching is case-insensitive and ignores spaces/underscores differences (`Loan ID`, `loan_id`, `LOAN_ID` all work). Dates `DD-MM-YYYY` (also accept real Excel date cells). Numbers plain (strip `,` and `₹`).

Columns are exactly the ones in `architecture.md` section 3. Required (`*`):

| File | Required columns |
|---|---|
| Loan | `loan_id`, `product`, `current_dpd`, `principal_outstanding`, `interest_due`, `fees_due` |
| Collateral | `loan_id`, `collateral_type` |
| Additional | `loan_id` |

Row checks: required present; numbers numeric and ≥ 0; dates valid; `current_dpd` integer ≥ 0; `is_npa` accepts `Y/N/Yes/No/TRUE/FALSE`; **no duplicate `loan_id` in the file** (Loan, Additional); for Collateral/Additional the `loan_id` **must already exist** in `loans`.

Upload flow (two steps, as in the prototype):
1. `POST /uploads/:type` (multipart): save file, parse **every** row, store per-row result (`New` / `Updated` / `Error` + reason). Nothing is written to `loans` yet. Status `Reviewed`.
2. `POST /uploads/:id/import`: in **one transaction**, write all valid rows (upsert by `loan_id`; Collateral: replace this loan's collaterals with the uploaded ones). Status `Imported`. Update counters.
3. `GET /uploads/:id/errors.csv`: error report.

Because step 1 stores parsed rows, add a table `upload_rows (id, upload_id, row_no, loan_id, result, issue, payload jsonb)`.

### 4.7 Roles and visibility

| Role | Can |
|---|---|
| `admin` | Users, uploads, policy; read-only everywhere else |
| `maker` | Loans, create/edit cases, customer response, payments, ledger |
| `checker` | Approvals queue for **own designation only**, view case detail, approve/reject/send back |

Maker sees only cases they created; admin sees all; checker sees cases where they have (or had) a step.

---

## 5. The build: 9 OpenSpec changes

Legend: **Capabilities** = spec folders the change creates. **Done when** = acceptance checks you run yourself.

### How to write each prompt

Each change below has a **Prompt**. Paste it to your AI tool *after* the propose command (for example `/openspec:proposal` then paste, or simply: "Create an OpenSpec change for this: …"). Always review `proposal.md`, the spec `Scenarios`, and `tasks.md` before apply. If something is missing, tell the AI to update the change files, **not** to code yet.

Run `openspec validate <change-name> --strict` before apply. It catches malformed specs.

#### OpenSpec spec format (so you can review and fix specs)

```markdown
## ADDED Requirements

### Requirement: Approver cannot approve own case
The system SHALL reject an approval attempt by the user who created the case.

#### Scenario: Maker tries to approve
- **WHEN** a user with role checker who is also the case creator calls POST /cases/:id/approve
- **THEN** the response is 403 with code SELF_APPROVAL_NOT_ALLOWED
- **AND** no approval step changes
```

Rules: every requirement uses SHALL/MUST and has at least one `#### Scenario:` with WHEN/THEN. Use `## ADDED Requirements` for new behaviour, `## MODIFIED Requirements` when changing an existing one (repeat its full text), `## REMOVED Requirements` for deletions.

---

### Change 0: `bootstrap-project`

**Goal:** an empty but running skeleton: API, client, database, tests, lint.

**Capabilities:** `platform`

**Requirements (SHALL):**
- `docker compose up -d` starts Postgres 16 with a named volume.
- `GET /health` returns `{status:"ok", db:"up"}` after checking the DB.
- Config is read only from env; server refuses to start if `DATABASE_URL` or `JWT_SECRET` is missing.
- Global error handler returns the standard error shape; unknown routes return `404 NOT_FOUND`.
- Shared helpers exist: `toPaise`, `fromPaise`, `addPaise`, `pct(part, whole)` with unit tests (e.g. `toPaise("1234.50") === 123450`, no float errors for `0.1 + 0.2` style cases).
- Client shows a layout shell (sidebar like the prototype: Policy setup, Case management, Settlement ledger, Users, Data management) with a login-less placeholder page.
- ESLint + Prettier configured; `npm test` runs Vitest in `/server`.

**Tasks:** init `server` and `client` packages; docker-compose; Prisma init; `app.js`/`server.js` split (so supertest can import `app`); error classes; money helpers + tests; layout shell; README with run commands.

**Done when:**
- [ ] `docker compose up -d && cd server && npm run dev` then `curl localhost:4000/health` → ok
- [ ] `cd client && npm run dev` shows the shell at `localhost:5173`
- [ ] `npm test` passes in `/server`

**Prompt:**
```
Read docs/architecture.md and docs/mvp-build-guide.md (sections 1, 3 and Change 0).
Create an OpenSpec change "bootstrap-project" for the MVP skeleton described in Change 0.
Include proposal, tasks, and a spec for capability "platform" with SHALL requirements and WHEN/THEN scenarios.
Do not write code yet.
```

---

### Change 1: `auth-users-audit`

**Goal:** login, roles, user management, and the audit-log foundation (needed by every later change).

**Capabilities:** `auth`, `users`, `audit-log`

**Requirements (SHALL):**
- `POST /auth/login {email,password}` → `{token, user}`; wrong credentials → `401 INVALID_CREDENTIALS` (same message for unknown email and wrong password); inactive user → `403 USER_INACTIVE`.
- JWT expires in 8 hours and carries `sub`, `role`, `designation`.
- `GET /me` returns the current user. Missing/invalid token → `401`.
- `requireRole(...roles)` middleware is used on every route; wrong role → `403 FORBIDDEN`.
- Users (admin only): `GET /users` (filters role/status/search), `POST /users`, `PUT /users/:id`, deactivate via `is_active=false` (never delete).
- Create user validates: unique `employee_id` and `email`; password ≥ 8 chars with a letter and a number; **checker must have a designation, maker/admin must not**; reporting manager must exist and be active.
- Passwords stored as bcrypt hashes; never returned in any response.
- `audit(tx, {actorId, action, entityType, entityId, before, after})` helper writes `audit_logs`. A **Postgres trigger raises an exception on UPDATE or DELETE of `audit_logs`**.
- `GET /audit?entity_type=&entity_id=` (admin) lists entries newest first.
- User create/update/deactivate and every login success/failure write audit entries.

**Client:** Login page; auth context storing the token; route guards by role; **Users** page and **Create user** form matching the prototype (name, employee ID, mobile, email, password with show toggle, role, designation, reporting manager).

**Seed (`prisma/seed.js`, idempotent):** 1 admin, 2 makers, 5 checkers (one per designation ACM, ZCM, NCM, ED, CEO). Password for all: `Passw0rd1` (documented in README as demo-only).

**Done when:**
- [ ] Log in as each seeded role and land on the correct menu
- [ ] As maker, calling `GET /users` returns 403
- [ ] `psql` → `UPDATE audit_logs SET action='x'` fails with the trigger error
- [ ] Creating a checker without designation shows a validation error in the form

**Prompt:**
```
Read docs/mvp-build-guide.md (sections 1, 4.7 and Change 1) and openspec/project.md.
Create an OpenSpec change "auth-users-audit" with capabilities auth, users, audit-log.
Specs must include scenarios for: wrong password, inactive user, role denied, duplicate employee id,
checker without designation, and the audit-log immutability trigger. Add tasks for the Prisma models
(users, audit_logs), the trigger as a raw SQL migration, seed script, API, tests, and the Login and Users pages.
Do not write code yet.
```

---

### Change 2: `loan-data-upload`

**Goal:** Admin uploads the Loan file, reviews row results, imports. Build the **generic import framework** here; Changes 3 reuses it.

**Capabilities:** `data-upload`, `loans`

**Requirements (SHALL):** everything in section 4.6 for the Loan file, plus:
- `GET /uploads/template/:type` returns a `.xlsx` with the exact headers, required ones marked with `*` in a second "Instructions" sheet and one example row.
- `GET /uploads` lists upload history (type, file, time, by, total/new/updated/failed rows, status).
- Files over 10,000 rows or wrong type → `422 FILE_REJECTED` with reason.
- Re-importing an already `Imported` upload → `409`.
- `GET /loans` (maker/admin): paginated, search by loan_id/customer name/mobile, filter by product/city; **mobile masked** (`98******10`) for makers in the list, full mobile only on the detail endpoint.
- `GET /loans/:id` returns loan + `collaterals` + `additional_data` (empty until Change 3) + open case id if any.
- Import writes happen in one transaction; any failure rolls back everything and returns `500` with a safe message.

**Client:** **Data management** page (cards for Loan, Collateral, Additional, upload history table) and the 3-step upload screen from the prototype: download template → upload → review (tabs: All rows / Errors only, row table with result badge and issues) → Import. Error CSV download.

**Test fixtures:** `server/test/fixtures/loans_valid.xlsx` (20 rows) and `loans_with_errors.xlsx` (missing required, bad date, negative number, duplicate loan_id). Generate them with a script, not by hand.

**Done when:**
- [ ] Valid file → review shows all `New` → Import → `/loans` lists them
- [ ] Re-upload same file → rows show `Updated`
- [ ] Error file → exact row numbers and reasons; error CSV downloads
- [ ] Unit tests cover each row validation rule

**Prompt:**
```
Read docs/mvp-build-guide.md (4.6, 4.7, Change 2) and architecture.md sections 3 and 6.2.
Create an OpenSpec change "loan-data-upload" (capabilities data-upload, loans).
Design the import framework generically: a config per file type (columns, required, validators, upsert function)
so Collateral and Additional can be added next without copying code. Put design decisions in design.md.
Include scenarios for every validation rule in 4.6. Do not write code yet.
```

---

### Change 3: `collateral-additional-upload`

**Goal:** the other two input files, linked by `loan_id`.

**Capabilities:** `data-upload` (MODIFIED), `collateral`, `additional-data`

**Requirements (SHALL):**
- Collateral: one loan → many collaterals. On import, all collateral rows for a `loan_id` **replace** that loan's existing collaterals (in the same transaction). Unknown `loan_id` → row error "Loan not found; upload loan data first".
- Additional data: one row per loan, upsert by `loan_id`. Duplicate `loan_id` in file → error.
- `GET /loans/:id` now returns both.
- Collateral values numeric ≥ 0; `valuation_date` valid; text fields trimmed.
- Templates for both files available.

**Client:** the two upload cards now enabled; **Loan detail drawer/page** shows Loan, Collateral and Additional sections.

**Done when:**
- [ ] Collateral for a missing loan shows a row error
- [ ] Two collateral rows for one loan both appear on the loan detail
- [ ] Re-uploading collateral replaces rather than duplicates

**Prompt:**
```
Read docs/mvp-build-guide.md (4.6, Change 3).
Create an OpenSpec change "collateral-additional-upload" using the existing generic import framework from
the archived change "loan-data-upload". Use ADDED requirements for new capabilities and MODIFIED only where the
existing data-upload spec changes. Do not write code yet.
```

---

### Change 4: `policy-and-rule-engine`

**Goal:** Admin defines the approval policy; engine computes the approval route. **The most important change; test it hardest.**

**Capabilities:** `policy`, `rule-engine`

**Requirements (SHALL):**
- Policy JSON exactly as section 4.1; merge behaviour exactly as section 4.2.
- `evaluatePolicy(rulesJson, facts)` is pure and has **no DB or network access**.
- `PUT /policy` (admin): validates `rules_json` with Zod (unknown field/op/designation/empty `designations`/level < 1 rejected), then creates a **new row** with `version = previous + 1`, `is_active = true`, and deactivates the old one in one transaction. Policy rows are never updated or deleted.
- `GET /policy` returns the active policy; `GET /policy/versions` lists history.
- `POST /policy/preview {rules_json, sample:{principal_outstanding, interest_due, fees_due, principal_waiver, interest_waiver, charges_waiver, current_dpd, is_npa}}` → computed route, **without saving**. Used by the "test your policy" panel.
- A "Load sample policy" endpoint/seed contains the prototype example.

**Test matrix (write these as Vitest tests before the engine code):**

| # | Facts | Expected route |
|---|---|---|
| 1 | principal waiver ₹15,000 (15%) | L1 ACM, L2 ZCM |
| 2 | principal waiver ₹25,000 (25%) | L1 CEO |
| 3 | boundary: ₹20,000 and exactly 20% | L1 ACM, L2 ZCM (`<=` inclusive) |
| 4 | boundary: ₹20,000.01 | L1 CEO |
| 5 | all waivers 0 | error / empty route |
| 6 | two rules apply; both put ZCM at level 2 | one L2 with ZCM once |
| 7 | OR level + AND level at same number | merged type `AND` |
| 8 | levels 1 and 3 only after merge | renumbered 1, 2 |
| 9 | designation in L1 and L2 | kept in L1 only |
| 10 | `any` vs `all` conditions | correct truthiness |
| 11 | outstanding = 0 for a component | pct = 0, no divide-by-zero |
| 12 | policy with `is_npa == true` condition | boolean compare works |

**Client:** **Policy setup** page: rule list with a structured editor (component dropdown, condition rows field/op/value with add/remove, "then" levels editor with designation multi-select and AND/OR toggle, "else" levels editor), Save (shows new version number), Version history, and a **Test panel** that calls `/policy/preview` and shows the resulting route as chips (`L1: ACM` → `L2: ZCM`). A free-text "Policy notes" box stores `source_text`.

**Done when:**
- [ ] All 12 matrix tests pass
- [ ] Saving twice yields versions 1 and 2; only one is active
- [ ] Invalid JSON (bad designation `XYZ`) is rejected with field-level errors

**Prompt:**
```
Read docs/mvp-build-guide.md (4.1, 4.2, Change 4) and architecture.md section 4.3.
Create an OpenSpec change "policy-and-rule-engine" (capabilities policy, rule-engine).
In the rule-engine spec, turn each row of the 12-row test matrix into a Scenario with concrete numbers.
In design.md, define the Zod schema for rules_json and the engine's function signature.
Tasks must put the test file BEFORE the engine implementation. Do not write code yet.
```

---

### Change 5: `case-creation`

**Goal:** a Maker creates a settlement offer and the system computes the approval route.

**Capabilities:** `cases`

**Requirements (SHALL):** all of 4.4, plus:
- `POST /cases` runs in one transaction: validate → snapshot loan amounts → compute pct → `evaluatePolicy` → insert `settlement_cases`, `case_components`, `payment_plan_items`, `approval_steps` → audit `CASE_CREATED` → return the case with its route. Case id from a DB sequence formatted `STL-00001`.
- `GET /cases` (filters: status, search by id/loan/customer; pagination; role-scoped per 4.7).
- `GET /cases/:id` returns case, components, plan, approval steps with decider names, documents, loan summary (incl. collateral and additional data), and audit history.
- `POST /cases/:id/documents` (multipart, pdf/jpg/png, max 5 MB each, max 10 files).
- `PUT /cases/:id` only when status is `Rework` and caller is the creator: re-validates everything, re-evaluates the route, creates new steps with `revision + 1`, status → `Pending`, audit `CASE_RESUBMITTED`.
- Creating a second open case for the same loan → `409 OPEN_CASE_EXISTS`.

**Client:** Case management list (status filter tabs like the prototype), **Create settlement offer** page: pick loan (searchable) → shows outstanding + collateral/additional data → waiver inputs per component with **live percentage and settlement amount** (display only) → payment plan table (add/remove instalments, live "remaining to allocate") → remarks, documents → "Preview approval route" button (uses `/policy/preview`) → Submit. Case detail page with timeline of steps.

**Done when:**
- [ ] Waiver > outstanding is rejected; plan sum ≠ settlement is rejected
- [ ] Creating a case shows the correct route for sample waivers
- [ ] Second case on same loan blocked
- [ ] Policy edited after creation does **not** change the existing case's route

**Prompt:**
```
Read docs/mvp-build-guide.md (4.3, 4.4, 4.7, Change 5) and architecture.md sections 5 and 6.4.
Create an OpenSpec change "case-creation" (capability cases). Reuse the archived rule-engine and audit helper.
Include scenarios for every validation in 4.4 and for the rework resubmit. Tasks: Prisma models, service with a
single transaction, routes, tests (supertest), client pages. Do not write code yet.
```

---

### Change 6: `approval-workflow`

**Goal:** approvers act level by level with all rules enforced.

**Capabilities:** `approvals`

**Requirements (SHALL):** state machine and step behaviour of 4.3, plus:
- `GET /approvals/pending`: cases with a `pending` step for the caller's designation (checker only), newest first.
- `POST /cases/:id/approve {comment?}`, `/reject {comment}`, `/send-back {comment}`.
- Order of checks: auth → role is checker → case exists → status is `Pending` → caller is **not** the creator (`403 SELF_APPROVAL_NOT_ALLOWED`) → caller has a `pending` step in the **current level** (`403 NOT_YOUR_TURN`) → comment present when required (`422`).
- **Concurrency:** lock the case row (`SELECT … FOR UPDATE`) inside the transaction, so two approvers acting at once cannot corrupt state. Test: two simultaneous approves on an OR level result in exactly one `approved` and the rest `skipped`.
- A user cannot decide the same step twice.
- Every decision writes an audit row (`CASE_APPROVED`, `CASE_REJECTED`, `CASE_SENT_BACK`) with before/after status, level and comment.
- A notification (console) is logged to the maker on final approve / reject / send back.

**Client:** **Approval panel** (the checker's inbox) with case cards: key numbers, waiver split with percentages, collateral value vs. outstanding, documents, approval route timeline, and buttons Approve / Send back / Reject (the last two open a dialog with a required comment).

**Test scenarios (each must be an automated test):**

| Scenario | Expected |
|---|---|
| Route L1 ACM → L2 ZCM; ACM approves | stays `Pending`, level 2; ZCM now sees it, ACM no longer does |
| ZCM tries before ACM approved | `403 NOT_YOUR_TURN` |
| ZCM approves after ACM | `Approved` |
| AND level with ACM+ZCM; ACM approves | level still pending until ZCM approves |
| OR level with ACM, ZCM; ACM approves | level complete, ZCM step `skipped` |
| Reject without comment | `422` |
| Reject with comment | `Rejected`, other steps `skipped` |
| Send back, maker edits, resubmits | `Pending` level 1, revision 2 |
| Maker (also checker) approves own case | `403 SELF_APPROVAL_NOT_ALLOWED` |
| Approve an `Approved` case | `409 INVALID_STATE` |

**Done when:**
- [ ] Full 2-level approval works in the browser with two logins
- [ ] All 10 scenarios pass in `npm test`
- [ ] Audit history on the case detail shows each decision in order

**Prompt:**
```
Read docs/mvp-build-guide.md (4.3, Change 6) and architecture.md section 5.
Create an OpenSpec change "approval-workflow" (capability approvals). Convert every row in the 10-row scenario table
into a WHEN/THEN Scenario. In design.md describe the transaction and row-lock approach and the assertTransition table.
Do not write code yet.
```

---

### Change 7: `customer-response-ledger`

**Goal:** record the customer's answer, create the ledger, track payments.

**Capabilities:** `customer-response`, `ledger`, `notifications`

**Requirements (SHALL):** 4.5, plus:
- `POST /cases/:id/share` (maker, status `Approved`) → `Consent`; the notifier logs "offer shared" with customer mobile (masked in log).
- `POST /cases/:id/customer-response {response:"accepted"|"rejected", note}`: `rejected` requires a note; `accepted` creates the ledger in the same transaction and sets `InLedger`.
- `GET /ledger` (filters status, search), `GET /ledger/:id` (entry, instalments, payments).
- `POST /ledger/:id/payments {payment_date, amount, mode, reference_no, remarks}`; mode in `cash|upi|bank_transfer|cheque`; payment date not in the future.
- Overpayment → `422 OVERPAYMENT`. Closing rule from 4.5.
- Ledger status `Overdue` is **computed on read**, not stored.
- `notifier.send({channel, to, template, vars})` writes a `notifications_log` row and prints to console. Used for: offer shared, payment received, instalment due (a simple `npm run job:due-reminders` script that logs instalments due in the next 3 days).
- All writes audited.

**Client:** Case detail gets **Share with customer** and **Record customer response** buttons; **Settlement ledger** page (list + detail with instalment table, payment history, **Record payment** dialog).

**Test scenarios:** pay exactly the first instalment → `Partly paid`, instalment 1 `paid`; pay a partial amount → instalment 1 `partly_paid`; pay more than instalment 1 → spills into 2; pay the last rupee → `Fully paid` and case `Closed`; overpay by ₹1 → `422`; an unpaid instalment past its date → `Overdue`.

**Done when:**
- [ ] Case goes Approved → Consent → Accepted/InLedger in the UI
- [ ] Spill-over payment test passes
- [ ] Closing the ledger closes the case and appears in audit history

**Prompt:**
```
Read docs/mvp-build-guide.md (4.5, Change 7) and architecture.md sections 5 and 6.5.
Create an OpenSpec change "customer-response-ledger" (capabilities customer-response, ledger, notifications).
Turn the payment test scenarios into Scenarios using integer-paise arithmetic. Do not write code yet.
```

---

### Change 8: `mvp-polish-demo`

**Goal:** make it demoable and hand-over-able.

**Capabilities:** `demo-readiness`

**Requirements (SHALL):**
- `npm run seed` loads: users, **100 fake loans** across 3 products and 4 cities with realistic amounts, collaterals for ~60, additional data for ~40, a sample policy (the prototype example plus an interest and a charges rule), and **6 sample cases** in different statuses (Pending L1, Pending L2, Rework, Approved, Consent, InLedger with one payment). Seed is re-runnable.
- `npm run reset` drops and reseeds.
- Sidebar items and routes hidden/blocked by role; consistent loading, empty and error states on every page; all currency formatted `₹1,23,456.00` (Indian grouping).
- Mobile numbers masked for makers in lists.
- README: prerequisites, 5-command quick start, demo logins table, demo script (below), known limitations.
- One end-to-end API smoke test that runs the entire happy path (create loan data → policy → case → approvals → accept → pay → closed).

**Demo script (5 minutes):**
1. Admin: upload loans, upload collateral, show history. 2. Admin: show policy + test panel. 3. Maker: create offer (₹15,000 principal waiver). 4. ACM approves; ZCM approves. 5. Maker: share, customer accepts. 6. Maker: record two payments; show ledger status. 7. Admin: show audit trail and try (and fail) to edit it.

**Done when:** the MVP exit checklist (section 8) is all ticked.

**Prompt:**
```
Read docs/mvp-build-guide.md (Change 8 and sections 7-8).
Create an OpenSpec change "mvp-polish-demo". Include the idempotent seed, role-based UI gating, Indian currency
formatting, README, and an end-to-end smoke test. Do not write code yet.
```

---

## 6. The loop you repeat for every change

```mermaid
flowchart LR
    A[1 Paste propose prompt] --> B[2 Read proposal + specs + tasks]
    B -->|gaps| A
    B --> C[3 openspec validate --strict]
    C --> D[4 Apply]
    D --> E[5 Run tests + manual checks]
    E -->|fail| D
    E --> F[6 Archive]
    F --> G[7 git commit]
```

1. **Propose:** run your propose command, paste the prompt.
2. **Review (the step that saves you):** read the `Scenarios`. Ask yourself, "if all of these pass, does it work?" If not, tell the AI: *"Add a scenario for X to the spec; don't code yet."*
3. **Validate:** `openspec validate <change> --strict`.
4. **Apply:** run your apply command. Tell it: *"Work through tasks.md in order, tick each box, and stop when tests fail instead of changing the tests."*
5. **Verify yourself:** run "Done when" checks in the browser and `npm test`. Do not trust "it's done".
6. **Archive:** `openspec archive <change-name> --yes` (or your tool's archive command). This merges the spec delta into `openspec/specs/`.
7. **Commit:** `git add -A && git commit -m "feat: <change-name>"`.

Useful commands: `openspec list` (active changes), `openspec show <name>`, `openspec list --specs`.

### Prompt snippets for common situations

| Situation | Paste |
|---|---|
| AI drifts from the stack | "Re-read openspec/project.md. You used X, but the stack is fixed to Y. Fix it." |
| Tests fail and AI edits the test | "Do not change the tests. The spec is the source of truth. Fix the implementation." |
| Business rule is wrong | "Section 4.x of docs/mvp-build-guide.md is the contract. Show me where the code differs, then fix the code." |
| UI should match prototype | "Open docs/Settlement Approvals Prototype.html. Match its layout, labels and flow for this page." |
| Context is long and sloppy | Start a fresh session; say "Continue OpenSpec change <name>; read its tasks.md and the specs." |
| Spec changed mid-build | "Update the change's spec delta and tasks first. Then apply only the unchecked tasks." |

---

## 7. Quality rules for vibe coding (read twice)

1. **Specs before code. Tests before engines.** The rule engine, state machine, payment allocation and upload validation get unit tests first.
2. **One change = one commit = one demoable behaviour.** If a change feels big, split it.
3. **Review diffs, not just behaviour.** Skim for: floats on money, missing `requireRole`, missing audit call, queries without a transaction, secrets in code.
4. **Server is the authority.** Percentages, totals, route, permissions: all recomputed server-side.
5. **Never let the AI invent business rules.** If a rule is missing from this guide, ask it to list the assumption in `design.md`, then you decide.
6. **Fake data only.** Seed script generates everything.
7. **Keep prompts small.** Point to sections of this file rather than pasting the whole document.
8. **Commit after every green change** so you can roll back a bad AI edit with `git checkout .`.

### Common AI mistakes to check for

| Mistake | How to catch it |
|---|---|
| Using `Number`/`float` for money | grep for `parseFloat`, `* 0.01`, `.toFixed` in services |
| Approver can approve out of order | the `NOT_YOUR_TURN` test |
| Approval route recalculated from the *current* policy on old cases | the "policy edited after creation" check |
| UI-only role checks | call the API with the wrong role via curl/Postman |
| Import writes partial data on failure | kill the import mid-way in a test; table must be unchanged |
| Audit written outside the transaction | action fails after audit → no audit row should remain |
| Excel dates read as numbers | upload a file with real date cells |
| Duplicate `loan_id` silently overwritten | duplicate-in-file test |

---

## 8. MVP exit checklist

- [ ] All 9 changes archived; `openspec/specs/` describes the system
- [ ] `docker compose up -d && npm run reset && npm run dev` gives a working demo from scratch
- [ ] Full flow works: upload → policy → case → multi-level approval → customer accepts → payments → closed
- [ ] Rule-engine tests cover all 12 matrix rows and pass
- [ ] State-machine and approval tests (10 scenarios) pass
- [ ] Audit log cannot be edited or deleted (trigger verified)
- [ ] Every endpoint has a server-side role check (verify with a route-by-role test)
- [ ] No real customer data in the repo or database
- [ ] Business users reviewed the **assumptions** (section 9) and signed them off
- [ ] Collateral and Additional Data columns confirmed or replaced
- [ ] A list of V1 must-haves is agreed (SSO, S3, SMS, hosting, queue)

---

## 9. Assumptions to confirm with the business

1. **Rule merge (4.2):** multiple matching rules are combined level by level (designations unioned, AND wins). Confirm this matches how approvals really work.
2. **Total outstanding** = principal + interest + fees. The Loan file also has `total_outstanding` and `foreclosure_amount`, which the MVP stores but does not use for waivers. Confirm.
3. **Charges** are the `fees_due` column.
4. **Collateral** is one-to-many; **Additional data** is one row per loan; both column lists are proposals.
5. **OR level**: the first approver decides; the others are marked `skipped`.
6. **Designations** are exactly ACM, ZCM, NCM, ED, CEO. The reporting manager is stored but does not drive routing in MVP.
7. **Rework** restarts approval from level 1 with a fresh route evaluation.
8. **One open case per loan.**
9. Instalment due-date reminders are console-logged only.

---

## 10. What is deliberately NOT in the MVP (V1 backlog)

SSO login · real SMS/email with DLT templates · Redis/BullMQ for background imports · plain-English policy parsing (optionally LLM-assisted, always with a confirm step) · S3/Blob storage · cloud hosting, CI/CD, monitoring, backups · repossession-eligible data upload · manual (pre-approved) ledger entries · reporting dashboards · data masking by fine-grained permission · security review.

Each of these should arrive later as its own OpenSpec change on top of the specs you built here.

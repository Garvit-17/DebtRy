# Design

## Context

See proposal.md for motivation. Current state relevant to this change:

- `server/prisma/seed.js` only creates the 8 demo users (`DEMO_PASSWORD = 'Passw0rd1'`), guarded against `NODE_ENV=production`, upserted by email so it is already safe to re-run.
- `server/scripts/generate-sample-data.js` generates deterministic (seeded PRNG) fake loan/collateral/additional-data **Excel files** for the upload flow, with reusable constants (`PRODUCTS`, `CITIES`, name lists) — it does not write to the database.
- `server/test/fakeDb.js` + `server/test/devFakeServer.js` already provide a full in-memory fake Prisma client used by every `*.test.js` across the 11 server modules (336 tests, no live Postgres needed for `npm test`). `npm test` is documented in the README as "Vitest, no database needed".
- Client pages each define their own local `` const money = (v) => `₹${v}` `` (or inline `` ₹{v} `` ) with no digit grouping and no handling of `null`/`undefined` beyond an em dash; this is duplicated across `CaseList.jsx`, `CaseDetail.jsx`, `CreateCase.jsx`, `ApprovalPanel.jsx`, `Loans.jsx`, `LedgerList.jsx`, `LedgerDetail.jsx`.
- Role-based route gating is already complete: `client/src/routes.js`'s `NAV_ITEMS` has `real: true` on every item (no placeholders left) and `App.jsx` wraps every route group in `<RequireRole roles={item.roles}>`, so there is no sidebar/route gating work left to do — this change only needs to audit and fix loading/empty-state consistency and mobile masking.
- `client/src/pages/Loans.jsx` already masks the customer mobile for makers (`98******10`) and shows it unmasked for admins; no other page currently renders a customer mobile number at all (cases, ledger and approvals only ever show `customerName`), so there is no further masking work beyond confirming this stays true.
- Pages generally `return null` while `isLoading` (e.g. `CaseDetail.jsx`, `LedgerDetail.jsx`), rendering a blank page instead of a loading indicator.

## Goals / Non-Goals

**Goals:**
- A single idempotent seed produces a demo-ready database.
- A one-command reset for a clean demo.
- One shared currency formatter used everywhere money is displayed.
- Every page shows a visible loading indicator instead of a blank screen while its primary query is pending.
- One smoke test proving the full happy path still works end to end after all 7 prior changes.
- A README a new developer can follow unaided.

**Non-Goals:**
- No new business rules, API contracts, or data model changes — this is presentation and tooling only (confirmed by the proposal's empty Modified Capabilities list).
- No new sidebar/route gating work — already complete (see Context).
- No redesign of individual pages' empty-state wording beyond adding one where genuinely missing.
- No production deployment tooling (Docker/CI) beyond what already exists.

## Decisions

- **Seed data lives in `server/prisma/seed.js` directly (not a new script), reusing `generate-sample-data.js`'s constants.** The existing `seed.js` already owns "the thing `npm run seed` runs"; splitting demo data into a second script would mean two seed entry points. `PRODUCTS` and `CITIES` are exported from `generate-sample-data.js` and imported into `seed.js` so the two scripts agree on products/cities without duplicating the lists; loan/collateral/additional-data rows are created directly via `prisma.loan.upsert`/`collateral.createMany`/`additionalData.upsert` (not via the Excel-upload import pipeline), keyed by a deterministic `loanId` (`LN00000001`..`LN00000100`) so re-running the seed upserts the same 100 rows instead of adding more.
- **Sample cases are produced by calling each module's existing service functions directly against a real `PrismaClient`, not by hand-writing rows or driving them through HTTP.** `cases/service.js`'s `createCase`, `approvals/service.js`'s `decideCase`, `customer-response/service.js`'s `shareWithCustomer`/`recordCustomerResponse`, and `ledger/service.js`'s `recordPayment` all take a `db` parameter they call generically (`db.$transaction`, `db.model.create`, ...) — exactly how the test suite's `fakeDb` substitutes for Prisma today, so a real `PrismaClient` instance works as the same `db` argument with no changes to those services. Driving the 6 sample cases through these functions (rather than reconstructing `SettlementCase`/`ApprovalStep`/`LedgerEntry` rows by hand) reuses the real case-id sequence, route computation, status-machine transitions, and audit-log writes, so seeded cases are indistinguishable from ones created through the UI. Each sample case stops at the status it needs to demonstrate: `createCase` alone for the two `Pending` cases; `createCase` + one `decideCase` for `Rework` (send-back) and for the level-2-pending case; `createCase` + both `decideCase` calls for `Approved`; add `shareWithCustomer` for `Consent`; add `recordCustomerResponse` (accepted) + one `recordPayment` for `InLedger` with a payment recorded.
- **`npm run reset` = `prisma migrate reset --force --skip-generate` + `npm run seed`, wired as `server/package.json`'s `"reset"` script and re-exposed at the repo root** (`"reset": "npm run reset -w server"`), matching the existing `"seed"` pattern. `--force` skips Prisma's interactive confirmation since this is explicitly a developer/demo command; the existing `NODE_ENV=production` guard in `seed.js` still protects against running it against a production database by accident.
- **The smoke test runs against `createApp` + `fakeDb`, not a live Postgres.** This matches every other test in the suite (336/336 today) and keeps `npm test` database-free as the README promises. It lives at `server/test/smoke.test.js`, reusing each module's existing route-mounting from `app.js`, and drives the flow through real HTTP calls via `supertest` (register nothing — uses the fakeDb's pre-seeded demo users the same way other route tests do) rather than calling service functions directly, so it genuinely exercises the routing/auth/validation layers end to end.
- **One shared formatter, `client/src/lib/format.js`, exporting `formatMoney(value)`.** Uses `Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', minimumFractionDigits: 2, maximumFractionDigits: 2 })` (gives Indian digit grouping, e.g. `₹2,04,367.74`) with a `null`/`undefined` → `'—'` guard, matching every page's existing em-dash convention. Every page's local `money`/inline `₹{v}` helper is replaced with an import of this one function; no behavior change beyond the digit grouping and consistent `—` handling.
- **Loading indicators use Ant Design's `<Spin />`**, matching the stack already in use (no new dependency). Each page whose primary query currently `return`s `null` while `isLoading` instead renders a centered `<Spin />` in that branch.

## Risks / Trade-offs

- [Seeded cases call service functions directly and so bypass route-level concerns (HTTP auth, Zod request validation) — a bug only reachable through that layer would not be caught by seeding itself] → Mitigated by the new smoke test, which does drive the full flow through real routes, and by the existing 336 unit/integration tests already covering each module's route layer directly.
- [`Intl.NumberFormat('en-IN', ...)` output can vary slightly by Node/browser ICU data version] → Accepted; the format is visually correct in all evergreen browsers and current Node 20, and this is a local MVP demo tool, not a financial-reporting system requiring byte-exact output.
- [Reusing `generate-sample-data.js`'s PRNG/constants from `seed.js` couples the two scripts] → Accepted; both already share the goal of producing the same fake-loan shape, and the coupling is one-directional (`seed.js` imports from `generate-sample-data.js`, never the reverse).

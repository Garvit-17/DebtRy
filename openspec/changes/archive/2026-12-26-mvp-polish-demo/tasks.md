# Tasks

## 1. Seed: demo loans, collateral, additional data, policy

- [x] 1.1 Export `PRODUCTS` and `CITIES` (already exported) and `buildLoanRows`/`buildCollateralRows`/`buildAdditionalRows` from `server/scripts/generate-sample-data.js` for reuse; in `server/prisma/seed.js` call `buildLoanRows(100)` and map each row to a `prisma.loan.upsert` keyed by a deterministic `loanId` (`LN00000001`..`LN00000100`, distinct from the `LN000001`-style ids used elsewhere in tests/fixtures) so re-running the seed updates the same 100 rows; verify by running the seed twice against a local Postgres and confirming `SELECT count(*) FROM loans` is 100 after each run.
- [x] 1.2 Map `buildCollateralRows(loanRows)`'s output to `prisma.collateral.create` calls (delete-then-recreate per loan on re-seed, matching the collateral-import module's own replace semantics) and `buildAdditionalRows(loanRows)`'s output to `prisma.additionalData.upsert` calls; verify by querying collateral and additional-data counts after seeding (collateral rows present for ~60 loans, additional-data rows for ~40) and after re-running the seed (counts unchanged).
- [x] 1.3 In the seed, upsert one sample policy (reuse `GET /policy/sample`'s shape from `policy/service.js` or the rule-engine's sample fixture) as the active policy if none is active yet; do not touch an already-active policy on re-seed (seeding must not silently change which policy is active for a demo in progress). Verify with a test or manual query that exactly one active policy exists after seeding, whether seeded once or twice.

## 2. Seed: sample settlement cases

- [x] 2.1 In the seed, after loans/policy exist, create 6 sample cases by calling the real service functions (`cases/service.js`'s `createCase`, `approvals/service.js`'s `decideCase`, `customer-response/service.js`'s `shareWithCustomer`/`recordCustomerResponse`, `ledger/service.js`'s `recordPayment`) against the real `PrismaClient`, each against its own dedicated seeded loan (not reused from the 100 general-purpose loans, so a demo presenter can freely create new cases against the other 100 without colliding with the "one open case per loan" rule): one `Pending` awaiting level 1, one `Pending` awaiting level 2 (after an ACM approval on a 2-level-route case), one `Rework` (send-back with a comment), one `Approved` (both levels approved), one `Consent` (shared with the customer), and one `InLedger` with one payment recorded against one of its instalments. Make case creation idempotent: skip creating a sample case if a case already exists for its dedicated loan id.
- [x] 2.2 Verify by running the seed against a clean local Postgres and querying `settlement_cases` for the 6 expected statuses (`Pending` x2 — one at level 1, one at level 2 —, `Rework`, `Approved`, `Consent`, `InLedger`), and confirming the `InLedger` case's ledger entry has exactly one payment.

## 3. Reset command

- [x] 3.1 Add `"reset": "npm run prisma -- migrate reset --force --skip-generate && npm run seed"` to `server/package.json`'s scripts, and `"reset": "npm run reset -w server"` to the root `package.json`; verify by running `npm run reset` against a local Postgres and confirming it ends with the same seeded counts as task 1.1/1.3/2.2's checks.

## 4. Shared currency formatter

- [x] 4.1 Add `client/src/lib/format.js` exporting `formatMoney(value)` using `Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', minimumFractionDigits: 2, maximumFractionDigits: 2 })`, returning `'—'` for `null`/`undefined`; add a unit test (Vitest) covering a plain amount (Indian grouping, e.g. `123456.7` → `₹1,23,456.70`), zero, and the `null`/`undefined` case.
- [x] 4.2 Replace every page's local `money`/inline `` ₹{v} `` helper with `formatMoney` from `client/src/lib/format.js`: `CaseList.jsx`, `CaseDetail.jsx`, `CreateCase.jsx`, `ApprovalPanel.jsx`, `Loans.jsx`, `LedgerList.jsx`, `LedgerDetail.jsx`, and any other page rendering a money value (grep the client for `` ₹{ `` and `` ₹$` `` to find all remaining call sites). Verify by running `npm run build -w client` (no leftover unused local `money` helpers causing lint failures) and checking in the browser that a known amount renders with Indian grouping on Case detail, Case list, Loans, and Ledger detail/list.

## 5. Loading and empty-state consistency

- [x] 5.1 Audit every page under `client/src/pages/` for its primary data-fetching query: where the page currently `return`s `null` (or otherwise renders nothing) while `isLoading` is true, render a centered Ant Design `<Spin />` instead. Verify by listing every page changed and, for each, confirming in the browser (throttle network or use React Query devtools to hold the loading state) that a visible spinner now appears before content loads.
- [x] 5.2 Confirm every list/table page has an explicit empty-state message (Ant Design's default "No data" table placeholder satisfies this; a page using a custom `locale.emptyText` keeps its existing wording). Verify by checking each list page (Case management, Approval panel, Settlement ledger, Loans, Users, Data management) with a filter that yields zero rows and confirming a message (not a blank table) is shown.

## 6. Mobile masking confirmation

- [x] 6.1 Confirm (by reading each page, not assuming) that no page other than `Loans.jsx` renders a customer's mobile number to a `maker`; `Loans.jsx`'s existing masking (`98******10` for makers, unmasked for admins) is the only place a mobile number appears today. If any other page is found to render an unmasked mobile to a maker, apply the same masking there. Verify by grepping the client for `mobile` and confirming every render site is either admin-only or already masked.

## 7. End-to-end smoke test

- [x] 7.1 Add `server/test/smoke.test.js` using the existing `createApp` + `fakeDb` test harness (matching every other `*.test.js` in the suite) and `supertest`: drive the full happy path through real HTTP calls — create a loan (seed one directly into `fakeDb`, since there is no loan-creation endpoint), set an active policy (`PUT /policy`), create a case (`POST /cases`) with a waiver sized to require a 2-level route, approve at both levels (`POST /approvals/:id/decide` or equivalent, as ACM then ZCM), share with the customer (`POST /cases/:id/share`), record the customer's acceptance (`POST /cases/:id/customer-response`), record payments against the ledger (`POST /ledger/:id/payments`) until it is fully paid, and assert the case's final status is `Closed`. Verify by running `npx vitest run server/test/smoke.test.js` and confirming it passes, then running the full suite (`npm test -w server`) to confirm no regressions.

## 8. README

- [x] 8.1 Rewrite the README's "Quick start" section as a 5-command sequence (`npm install`, `cp .env.example .env` + edit, `npm run migrate -w server`, `npm run reset -w server` (replacing the separate migrate+seed guidance, now that reset exists), `npm run dev`); keep the existing "Environment variables"/"Check it works" subsections as-is. Verify by following the rewritten quick start on a clean checkout and confirming it produces a working demo.
- [x] 8.2 Add a "Demo script (5 minutes)" section to the README transcribing the build guide's 7-step walkthrough (admin uploads loans/collateral and shows history; admin shows policy + test panel; maker creates an offer with a ₹15,000 principal waiver; ACM then ZCM approve; maker shares and the customer accepts; maker records two payments and shows the ledger status; admin shows the audit trail and tries, and fails, to edit it), referencing the demo logins table already in the README. Verify by reading it alongside a fresh demo session and confirming every step matches what the UI actually does.
- [x] 8.3 Add a "Known limitations" section to the README listing the build guide's section 10 V1 backlog (no SSO, no real SMS/email, no Redis/queue-backed background imports, no plain-English policy parsing, no S3/blob storage, no cloud hosting/CI/monitoring/backups, no repossession-eligible data upload, no manual ledger entries, no reporting dashboards, no fine-grained data-masking permissions, no security review) framed as what this MVP intentionally does not do yet.

## Workflow follow-up

- Archive the change after the checks pass, then ask the user before committing.

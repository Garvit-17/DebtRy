# Tasks

## 1. Data model and shared notifier

- [x] 1.1 Add `LedgerEntry`, `LedgerInstalment`, `Payment`, `NotificationLog` models (and their enums: `LedgerSource`, `InstalmentStatus`, `PaymentMode`) to `server/prisma/schema.prisma` per design.md's data model decision (no stored ledger-status column); run `prisma migrate dev` to create the migration and verify it applies cleanly to local Postgres.
- [x] 1.2 Add `{ from: 'Accepted', action: 'move_to_ledger', to: 'InLedger' }` to the `TRANSITIONS` table in `server/src/modules/cases/statusMachine.js`; unit-test the new legal move and that `Accepted` otherwise rejects any other action with `409 INVALID_STATE`.
- [x] 1.3 Create `server/src/lib/notifier.js` exporting `send(tx, { channel, to, template, vars })`: writes one `notifications_log` row and `console.log`s the same fields; extend `server/test/fakeDb.js` with a `notificationLog` table and unit-test that `send` writes a row and logs to console (spy on `console.log`).

## 2. Customer-response module

- [x] 2.1 Implement `shareWithCustomer(db, actor, caseId)` in `server/src/modules/customer-response/service.js`: creator-only, `Approved`-only (via `assertTransition`), sets `Consent`, sends an offer-shared notification with the customer's mobile masked (first two and last two digits visible), writes a `CASE_SHARED` audit entry; unit-test the status/role checks, the masked notification, and the audit entry.
- [x] 2.2 Implement `recordCustomerResponse(db, actor, caseId, { response, note })` in the same service: creator-only, `Consent`-only; `rejected` requires a non-empty `note` (422 otherwise) and sets `CustRejected`; `accepted` creates the `LedgerEntry` and one `LedgerInstalment` per payment-plan item (status `unpaid`) in the same transaction and sets the case directly to `InLedger` per design.md's two-transition-validated-one-write decision; writes a `CASE_CUSTOMER_ACCEPTED`/`CASE_CUSTOMER_REJECTED` audit entry; unit-test both paths, the note requirement, and the created ledger/instalment rows.
- [x] 2.3 Create `server/src/modules/customer-response/routes.js` exporting `customerResponseRouter({ db, config })`: `POST /cases/:id/share` and `POST /cases/:id/customer-response`, both role `maker`, auth applied per-route (no blanket `router.use`) per design.md's routing decision; add a Zod schema for the response body in `schema.js`; mount it in `server/src/app.js` the same way `approvalsRouter` is mounted.
- [x] 2.4 Add `server/src/modules/customer-response/routes.test.js` (supertest): share happy path and its status/role failures, accept and reject happy paths and their failures, and verify by running `npx vitest run src/modules/customer-response/` then the full suite with no regressions.

## 3. Ledger module

- [x] 3.1 Implement `listLedger(db, caller, { status, search, page, pageSize })` and `getLedger(db, caller, id)` in `server/src/modules/ledger/service.js`: scoped like case listing (maker sees their own cases' entries, admin sees all), filterable by the computed status, detail includes instalments and payments; unit-test the scoping and the status filter.
- [x] 3.2 Implement the computed-on-read ledger status function (`Not started` / `Partly paid` / `Overdue` / `Fully paid`, `Overdue` taking priority) as a pure function over an entry's instalments; unit-test each of the four outcomes, including the "partly paid but also overdue" precedence case.
- [x] 3.3 Implement `recordPayment(db, actor, ledgerId, { payment_date, amount, mode, reference_no, remarks })`: validate `payment_date` not in the future and `amount > 0`; inside a transaction, apply the payment oldest-unpaid-instalment-first with spill-over, writing one `Payment` row per instalment it touches (design.md's payment-splitting decision); reject the whole call with `422 OVERPAYMENT` and no writes if it would exceed the settlement amount; when it closes the ledger, also set the case to `Closed` via `assertTransition` and write the audit entry in the same transaction; unit-test: exact-instalment payment, partial payment, spill-over into the next instalment, overpayment rejection (no changes), and final-instalment payment closing both ledger and case.
- [x] 3.4 Send a payment-received notification via `notifier.send` on a successful payment; unit-test it fires with the ledger id and amount.
- [x] 3.5 Create `server/src/modules/ledger/routes.js` exporting `ledgerRouter({ db, config })` mounted at `/ledger` with `router.use(authenticate(...))` (safe here since it's the only router at that prefix, per design.md): `GET /ledger` (role `maker` or `admin`), `GET /ledger/:id` (same), `POST /ledger/:id/payments` (role `maker` only); add a Zod schema for the payment body; mount it in `app.js`.
- [x] 3.6 Add `server/src/modules/ledger/routes.test.js` (supertest) covering the full build-guide payment scenario table (pay exactly the first instalment, partial payment, spill-over, overpay rejection, final payment closes ledger and case) plus the role checks; verify by running `npx vitest run src/modules/ledger/` then the full suite with no regressions.

## 4. Due-reminders job

- [x] 4.1 Create `server/scripts/due-reminders.js`: queries unpaid instalments due within the next 3 days and calls `notifier.send` for each; wire `"job:due-reminders"` into `server/package.json`'s scripts; verify by running it against local Postgres with at least one seeded due-soon instalment and confirming the console output and a new `notifications_log` row.

## 5. Client

- [x] 5.1 Add "Share with customer" and "Record customer response" actions to `client/src/pages/CaseDetail.jsx`, visible only to the case's creator at the matching status (`Approved` / `Consent`); the response dialog offers accept/reject with a note field required for reject, following `ApprovalPanel.jsx`'s required-comment `Modal` pattern. Wire to the two new endpoints and invalidate the case-detail query on success.
- [x] 5.2 Build `client/src/pages/LedgerList.jsx` (status filter, search, table) following `CaseList.jsx`'s shape, and `client/src/pages/LedgerDetail.jsx` (entry summary, instalment table with computed status, payment history, a "Record payment" dialog) following `CaseDetail.jsx`'s card layout. Wire to `GET /ledger`, `GET /ledger/:id`, `POST /ledger/:id/payments`.
- [x] 5.3 Replace the `/ledger` placeholder with real routes in `client/src/routes.js` (set `real: true`, add `admin` to its roles per design.md) and `client/src/App.jsx` (mirroring how `/cases` and `/approvals` are wired), and hide the "Record payment" button for a non-maker caller.
- [x] 5.4 Verify in-browser via the dev servers: take a case from `Approved` through share → customer accepts → ledger created; record a spill-over payment and an exact final payment that closes the ledger and the case; confirm the case detail's audit history shows each step; confirm an unpaid instalment past its due date reads `Overdue` on the ledger list and detail. (Verified the full flow live: STL-00001 went Approved → Consent (CASE_SHARED) → InLedger (CASE_CUSTOMER_ACCEPTED) → Closed (CASE_CLOSED), with a spill-over payment across two instalments and a final payment closing the ledger. The `Overdue` computed-status branch is covered by `ledger/service.test.js`'s unit tests; the create-case form's own "due date not in the past" validation makes it unreachable through the UI, so it was not separately browser-verified.)

## Workflow follow-up

- Archive the change after the checks pass, then ask the user before committing.

# Tasks

## 1. Status machine and fact mapping (pure, no DB)

- [x] 1.1 Write `statusMachine.test.js` covering every legal transition in the table and at least 3 illegal ones (e.g. `Pending`→`Accepted`, `Closed`→anything, unknown action), confirm failing, then implement `statusMachine.js`'s `assertTransition(status, action)`; all tests pass.
- [x] 1.2 Write `caseId.test.js` for the `STL-00001` formatter (pads to 5 digits, handles 6+ digit sequence values without truncating), then implement `caseId.js`; tests pass.
- [x] 1.3 Write `facts.test.js` mapping a sample `Loan` row + waiver amounts to the rule-engine fact shape (field names match `rule-engine`'s documented facts exactly) and a `toPaise` rounding test (e.g. 1234.5 → 123450, 0.004 → 0), then implement `facts.js`; tests pass.

## 2. Prisma models and migration

- [x] 2.1 Add `CaseStatus`, `CaseComponent`, `ApprovalType`, `ApprovalStepStatus` enums and `SettlementCase`, `CaseComponentRow` (`@@map("case_components")`), `PaymentPlanItem`, `ApprovalStep`, `CaseDocument` models to `schema.prisma`, plus the `Policy`/`Loan`/`User` relation fields these add; verify `npx prisma validate` passes.
- [x] 2.2 Generate and apply the migration (`npm run migrate -w server -- --name case_creation`), hand-adding the `settlement_case_seq` sequence and the `one_open_case_per_loan` partial unique index via raw SQL in the generated migration file; verify with `psql` that the sequence, index, and all new tables/columns exist as designed.

## 3. Case creation service (tests-first)

- [x] 3.1 Extend `server/test/fakeDb.js` with tables for cases, case components, payment plan items, approval steps, and documents (plus a sequence-like counter for case ids and an open-case-per-loan guard in the case table's `create`); run the full suite to confirm no regressions in existing modules.
- [x] 3.2 Write `service.test.js` scenarios for `createCase`: unknown loan 404, existing open case 409 `OPEN_CASE_EXISTS`, no active policy 409 `NO_ACTIVE_POLICY`, waiver-over-outstanding 400, zero-total-waiver 400, plan-sum-mismatch 400, non-increasing/past due dates 400, and a successful creation asserting the snapshot, computed route (matching a known policy/facts pair), case id format, and audit entry — then implement `createCase` in `service.js` until all pass.
- [x] 3.3 Write a `service.test.js` scenario confirming a case created under policy version 1 is unchanged after a new policy version 2 is saved (same case, same `policy_id`, same approval steps) — confirm it already passes from 3.2's implementation.
- [x] 3.4 Write `service.test.js` scenarios for `listCases` (maker sees only own, admin sees all, checker sees cases with a step for their designation, status filter, search by case id/loan id/customer name, pagination) and `getCase` (full detail shape including loan summary with collateral/additional data, 404 for unknown id) — then implement `listCases`/`getCase`; tests pass.
- [x] 3.5 Write `service.test.js` scenarios for `resubmitCase`: non-`Rework` status 409 `INVALID_STATE`, non-creator caller 403, successful resubmit re-evaluates the route against a changed active policy, bumps `revision`, sets status `Pending` at level 1, preserves prior-revision approval steps, and writes `CASE_RESUBMITTED` — then implement `resubmitCase`; tests pass.
- [x] 3.6 Write `service.test.js` scenarios for `addDocuments`: oversized file 422 `FILE_REJECTED`, more than 10 files 422 `FILE_REJECTED`, wrong extension rejected, successful attachment stores file metadata against the case — then implement `addDocuments` (reusing `lib/storage.js`); tests pass.

## 4. Routes and real-Postgres verification

- [x] 4.1 Write `routes.test.js` (supertest) covering role checks (maker creates/resubmits/lists-own; checker/admin read-only per 4.7) for `POST /cases`, `GET /cases`, `GET /cases/:id`, `PUT /cases/:id`, `POST /cases/:id/documents`; implement `routes.js` and wire `casesRouter` into `app.js`; tests pass.
- [x] 4.2 Run the full test suite (`npm test`) and confirm no regressions.
- [x] 4.3 Start the server against local Postgres with seeded dummy loans and an active sample policy; verify end-to-end via HTTP: create a case with sample waivers and confirm the returned route; attempt a second case on the same loan and confirm `409 OPEN_CASE_EXISTS`; save a new policy version and confirm the existing case's route is unchanged; put the case into `Rework` directly in the DB for test purposes and resubmit it, confirming the route now reflects the new policy. Stop the throwaway server afterward.

## 5. Client pages

- [x] 5.1 Build `CaseList.jsx` (status filter tabs, search, pagination) wired to `GET /cases`, added to `client/src/routes.js` (`/cases`, replacing the placeholder) and `App.jsx`.
- [x] 5.2 Build `CreateCase.jsx`: loan search/select, loan summary display, per-component waiver inputs with live display-only percentage/settlement amount, payment plan table with live remaining-to-allocate, remarks, document attachment, "Preview approval route" (`POST /cases/preview-route`, added because `/policy/preview` is admin-only — see design.md decision 8), Submit (`POST /cases`); add a route for it (e.g. `/cases/new`).
- [x] 5.3 Build `CaseDetail.jsx`: case summary, components, payment plan, approval-steps timeline, documents, loan summary; add a route for it (e.g. `/cases/:id`).
- [x] 5.4 Verify all three pages in-browser via the dev servers: create a case end-to-end for a sample loan, confirm the computed route display, confirm the list and detail pages show the created case correctly, confirm creating a second case for the same loan is blocked with a visible error.

## 6. Documentation and final checks

- [x] 6.1 Add a "Settlement cases" section to `README.md` documenting the creation flow, the one-open-case-per-loan rule, and the resubmission behavior.
- [x] 6.2 Run `npm test`, `npm run lint`, and `npm run build -w client`; confirm all pass with no new warnings beyond the pre-existing chunk-size warning.
- [x] 6.3 Run `openspec validate case-creation --strict` and confirm it passes.

## Workflow follow-up

- Archive the change after the checks pass, then ask the user before committing.

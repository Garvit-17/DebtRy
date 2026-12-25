# Proposal

## Why

Makers currently have no way to turn a borrower's shortfall into a settlement offer. Change 5 builds the core of the product: creating a settlement case against a loan, snapshotting its outstanding amounts, validating the waiver and payment plan, and computing the approval route from the active policy so the case can move into the approval workflow (Change 6).

## What Changes

- `POST /cases` creates a settlement case in one transaction: validates the loan has no open case, snapshots `principal_outstanding`/`interest_due`/`fees_due` from the loan, validates each component waiver and the payment plan, computes the route via the rule engine against the currently active policy, inserts the case plus its components/plan/approval steps, writes a `CASE_CREATED` audit entry, and returns the case with its route.
- Case id is a formatted sequence (`STL-00001`, `STL-00002`, ...).
- `GET /cases` lists cases with status/search filters, pagination, and role-scoped visibility (maker sees own, admin sees all, checker sees cases where they have/had a step — this change creates steps but approval actions are Change 6's scope).
- `GET /cases/:id` returns the case, its components, payment plan, approval steps (with decider names once decided), documents, and the loan summary (including collateral and additional data).
- `POST /cases/:id/documents` accepts up to 10 files (pdf/jpg/png, max 5 MB each) attached to a case.
- `PUT /cases/:id` resubmits a case that is in `Rework` and owned by the caller: re-validates everything, re-evaluates the route against the *current* active policy, creates new approval steps at `revision + 1`, sets status back to `Pending` at level 1, and writes a `CASE_RESUBMITTED` audit entry. Old steps are kept for history.
- A loan with an existing open case (any status except `Rejected`, `CustRejected`, `Closed`) rejects a new `POST /cases` with `409 OPEN_CASE_EXISTS`.
- No active policy at creation time rejects with `409 NO_ACTIVE_POLICY`.
- Client: a Case management list (status filter tabs), a Create settlement offer page (loan search, waiver inputs with live percentage/settlement amount, payment plan table with live remaining-to-allocate, remarks, documents, a "Preview approval route" action backed by `POST /policy/preview`, and Submit), and a Case detail page showing the full case plus a timeline of approval steps.
- Approval actions themselves (approve/reject/send back, status transitions beyond creation and resubmission) are out of scope — that is Change 6 (`approval-workflow`). This change implements `assertTransition` and the initial `Pending`/`Rework` transitions it needs (submit, resubmit), but the transition table's other moves are only asserted, not yet reachable through any endpoint.

## Capabilities

### New Capabilities
- `cases`: settlement case creation, resubmission, listing, detail, and document attachment, including the deterministic case status transition table and the server-side validation that turns loan data and a waiver into a priced, routed settlement case.

### Modified Capabilities
(none — `loans`, `policy`, and `rule-engine` are reused as-is; case creation calls `evaluatePolicy` and reads the active policy but does not change their requirements)

## Impact

- New Prisma models: `SettlementCase`, `CaseComponent`, `ApprovalStep`, `PaymentPlanItem`, `CaseDocument`, plus enums for case status, component, approval step status, and a DB sequence for the `STL-00001`-style case id.
- New module `server/src/modules/cases/` (schema, service, routes, tests) following the `policy`/`loans` module conventions.
- New client pages: case list, create-offer, case detail, under `client/src/pages/`, wired into `client/src/routes.js` (`/cases` nav item already reserved) and `App.jsx`.
- `server/test/fakeDb.js` extended with case-related tables and a sequence-like id generator.
- Loan's `openCaseId` (currently always `null` in `loans/service.js`) becomes a real lookup once cases exist.

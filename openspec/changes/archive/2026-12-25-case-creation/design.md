# Design

## Context

The rule engine (`server/src/modules/rule-engine/engine.js`) and policy module (`server/src/modules/policy/`) already exist and are pure/stateless: `evaluatePolicy(rulesJson, facts)` takes no DB access, and `getActivePolicy(db)` reads the single active policy row. The `loans` module exposes `loan.principalOutstanding`-style fields under different names than the engine's fact vocabulary (`totalPrincipalOutstanding`, `totalInterestDue`, `totalFeesDue` on the `Loan` model vs. `principal_outstanding`, `interest_due`, `fees_due` facts) — this module is the first to bridge the two.

See `proposal.md` for motivation and `specs/cases/spec.md` for the full requirement set this design implements.

## Goals / Non-Goals

**Goals:**
- One module (`server/src/modules/cases/`) that owns case creation, resubmission, listing, detail, and document attachment, following the `policy` module's shape (schema/service/routes/tests).
- A single source of truth for legal status transitions, reusable by Change 6 (`approval-workflow`) without modification.
- Case creation and resubmission each run in exactly one DB transaction, consistent with every other state-changing action in this codebase.

**Non-Goals:**
- Implementing approve/reject/send-back endpoints or any transition other than submit and resubmit (Change 6).
- Ledger/payment logic (Change 7).
- Customer consent recording (Change 6/7 territory per the status table).

## Decisions

### 1. Module layout
`server/src/modules/cases/`:
- `schema.js` — Zod schemas for the create/resubmit request bodies and the document-upload constraints.
- `statusMachine.js` — `assertTransition(fromStatus, action)` driven by a literal transition table; throws `AppError(409, 'INVALID_STATE', ...)` on an illegal move. Exported standalone (not tangled into `service.js`) so Change 6 imports the same function instead of re-deriving the table.
- `caseId.js` — formats a numeric sequence value into `STL-00001`; the numeric value itself comes from a Postgres sequence (`settlement_case_seq`), read via `nextval()` inside the creating transaction.
- `facts.js` — `loanToFacts(loan, waivers)`: maps a `Loan` row + the three component waiver amounts into the rule-engine's fact shape (`principal_outstanding: loan.totalPrincipalOutstanding`, `interest_due: loan.totalInterestDue`, `fees_due: loan.totalFeesDue`, `principal_waiver`, `interest_waiver`, `charges_waiver`, `current_dpd: loan.currentDpd`, `is_npa: loan.isNpa`). Single-purpose and unit-testable in isolation from the DB.
- `service.js` — `createCase`, `resubmitCase`, `listCases`, `getCase`, `addDocuments`.
- `routes.js` — thin handlers, mirroring `policyRouter`'s style.

### 2. Prisma models
```prisma
enum CaseStatus {
  Pending
  Rework
  Approved
  Consent
  Accepted
  Rejected
  CustRejected
  InLedger
  Closed
}

enum CaseComponent {
  principal
  interest
  charges
}

enum ApprovalType {
  AND
  OR
}

enum ApprovalStepStatus {
  waiting
  pending
  approved
  rejected
  sent_back
  skipped
}

model SettlementCase {
  id                     String       @id
  loanId                 String       @map("loan_id")
  loan                   Loan         @relation(fields: [loanId], references: [loanId])
  policyId               String       @map("policy_id")
  policy                 Policy       @relation(fields: [policyId], references: [id])
  status                 CaseStatus
  currentLevel           Int          @map("current_level")
  revision               Int          @default(1)
  totalOutstanding        Decimal      @map("total_outstanding") @db.Decimal(14, 2)
  totalWaiver             Decimal      @map("total_waiver") @db.Decimal(14, 2)
  finalSettlementAmount   Decimal      @map("final_settlement_amount") @db.Decimal(14, 2)
  makerRemarks            String?      @map("maker_remarks")
  customerResponseNote    String?      @map("customer_response_note")
  createdBy               String       @map("created_by")
  creator                 User         @relation(fields: [createdBy], references: [id])
  createdAt               DateTime     @default(now()) @map("created_at")
  updatedAt               DateTime     @updatedAt @map("updated_at")

  components    CaseComponentRow[]
  planItems     PaymentPlanItem[]
  approvalSteps ApprovalStep[]
  documents     CaseDocument[]

  @@map("settlement_cases")
}
```
(`CaseComponentRow` to avoid clashing with the `CaseComponent` enum name; `case_components` table.) `CaseComponentRow`, `PaymentPlanItem`, `ApprovalStep`, `CaseDocument` follow the columns in `architecture.md` 6.4 directly, each with `caseId` FK and `@@index([caseId])`.

**Alternatives considered:** a UUID case id with a separate display-sequence column. Rejected — the spec and architecture doc both treat `STL-00001` as the id itself (used as the FK target from components/steps/plan/documents), and a Postgres sequence read inside the transaction is simpler than minting a UUID and a display string separately.

### 3. One-open-case-per-loan: partial unique index, not just an app check
A partial unique index enforces the invariant atomically, closing the race an app-level "check then insert" would leave open under concurrent requests for the same loan:
```sql
CREATE UNIQUE INDEX one_open_case_per_loan ON settlement_cases (loan_id)
  WHERE status NOT IN ('Rejected', 'CustRejected', 'Closed');
```
`createCase` still does an app-level pre-check first (for a clean 404 vs. 409 distinction and a friendly message), but also catches the resulting `P2002`-style unique violation from the index and maps it to `409 OPEN_CASE_EXISTS` as a backstop. `server/test/fakeDb.js` simulates the same invariant by rejecting a case insert when another non-terminal-status case already exists for that `loanId`.

This differs from the policy module's choice (transaction-only, no partial index) because policy versioning's invariant ("exactly one `is_active = true`") is maintained by the same code path every time (`savePolicy`), whereas case status changes across two modules (this one and Change 6's approval actions) and benefits from a DB-level guarantee that doesn't depend on every future writer remembering the rule.

### 4. Payment-plan sum comparison in paise
`finalSettlementAmount` and plan item amounts are `Decimal(14,2)` in Postgres; comparing them for exact equality is done by converting both sides to integer paise (`Math.round(Number(decimal) * 100)`) before comparing, matching the spec's "compare in paise" requirement and the codebase's "never float maths on money" convention. A small `toPaise(decimal)` helper lives in `facts.js` alongside the fact mapping, since both need the same Decimal-to-number handling.

### 5. Transaction flow for `createCase`
1. Validate the request body shape (Zod) — component waivers present and non-negative numbers, payment plan array, remarks optional.
2. Outside the transaction: load the loan (404 if missing); app-level open-case pre-check (409 if found).
3. Load the active policy (409 `NO_ACTIVE_POLICY` if none) — read-only, same value used for the route and the stored `policy_id`.
4. Compute snapshots, run waiver/plan validation (pure functions, no DB) — all 400 `VALIDATION_ERROR` paths exit before the transaction opens.
5. Call `evaluatePolicy` with `facts.js`'s mapped facts — pure, no DB.
6. Open `db.$transaction`: `nextval` the case sequence, format the id, insert `SettlementCase` + `CaseComponentRow`s + `PaymentPlanItem`s + `ApprovalStep`s (one row per `{level, designation}` in the computed route; level 1 rows `pending`, later rows `waiting`), write the `CASE_CREATED` audit entry, return everything needed for the response.

`resubmitCase` repeats steps 2 (skip open-case check — it's the same case), 3-5, then in one transaction: assert `Rework → Pending` via `assertTransition`, update the case's snapshot/amounts/policy id, bump `revision`, insert the new `ApprovalStep` rows tagged with the new revision (old rows untouched), write `CASE_RESUBMITTED`.

### 6. Role-scoped listing
`listCases(db, caller, filters)` branches the Prisma `where` by `caller.role`:
- `maker` → `{ createdBy: caller.id }`
- `admin` → `{}`
- `checker` → `{ approvalSteps: { some: { designation: caller.designation } } }` (matches "has or had a step for their designation", since steps are never deleted across revisions)

### 7. Client pages
Three pages under `client/src/pages/`, reusing the existing Ant Design table/form idioms from `Loans.jsx` and `PolicySetup.jsx`:
- `CaseList.jsx` — status filter tabs + search, `GET /cases`.
- `CreateCase.jsx` — loan search (reuses `GET /loans?search=`) → loan summary card → per-component waiver inputs with derived (client-side display-only) percentage and settlement amount → payment plan rows with a running "remaining to allocate" → remarks → documents (native multipart file input) → "Preview approval route" (calls `POST /cases/preview-route`, a small maker-accessible endpoint added alongside case creation — see decision 8 below) → Submit (`POST /cases`).
- `CaseDetail.jsx` — case + components + plan + steps-as-timeline + documents + loan summary, read via `GET /cases/:id`.

### 8. Preview endpoint: `/cases/preview-route`, not `/policy/preview`
The original plan (proposal.md) assumed the create-offer page's preview button would call the already-built `POST /policy/preview`. Implementing it revealed that the `policy` module's router guards *every* route — including `/preview` — with `requireRole('admin')` (`specs/policy/spec.md`'s "Admin-only policy management" requirement explicitly lists "preview a route" as admin-only). A maker calling it would get `403`.

Rather than loosening an already-archived capability's access-control requirement (a change to `policy`'s behavior, with its own security implications, not something to decide silently), `cases` gets its own read-only, non-persisting `POST /cases/preview-route` (`{ loan_id, waivers } -> route`), guarded the same way as the rest of `/cases`'s read endpoints (`maker`, `checker`, `admin`). It reuses the same `loadLoanAndActivePolicy` + `loanToFacts` + `evaluatePolicy` building blocks `createCase` already uses, just without validating or persisting a payment plan. `specs/cases/spec.md` does not commit to a specific preview endpoint path — only `policy`'s own spec (unchanged) governs `/policy/preview`'s access.

## Risks / Trade-offs

- [Risk] Partial unique index syntax must match exactly what Prisma migrations can express (Prisma doesn't model partial indexes in the schema DSL) → Mitigation: add the index via raw SQL in the generated migration file, same pattern the audit-log module already uses for its append-only trigger.
- [Risk] `fakeDb.js` has no real sequence or partial-index support → Mitigation: a small in-memory counter for the case id sequence and an explicit open-case check inside the fake table's `create`, scoped narrowly to this table so it doesn't complicate the generic `makeTable` helper.
- [Risk] Client-side preview facts duplicating `facts.js`'s mapping logic could drift from the server's real computation → Mitigation: the preview is explicitly best-effort/display-only (the spec already requires the server to recompute independently at submit time), and both sides are covered by the same `rules_json`/fact-shape contract already tested in `rule-engine`.

## Open Questions

- Exact checker-visibility semantics once Change 6 can mutate `currentLevel`/approve steps (e.g., whether a checker who approved at level 1 still sees the case after it moves to level 2) are Change 6's concern; this change only needs steps to exist with the right designations, which already satisfies "has or had a step."

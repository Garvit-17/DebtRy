# Cases Specification

## Purpose

Turns a loan's shortfall into a priced, routed settlement case: snapshots outstanding amounts, validates the waiver and payment plan, computes the approval route from the active policy, and tracks the case through its status lifecycle.

## Requirements

### Requirement: Case status transition table
The system SHALL define a single function that checks whether a status transition is legal, and SHALL reject any other transition with `409 INVALID_STATE`.

#### Scenario: The legal transition table
- **WHEN** the function is asked whether a transition is legal
- **THEN** it allows exactly these moves and no others: `(none)` submit → `Pending`; `Pending` level fully approved with more levels left → `Pending` at the next level; `Pending` final level fully approved → `Approved`; `Pending` reject → `Rejected`; `Pending` send back → `Rework`; `Rework` edit+resubmit → `Pending` at level 1; `Approved` share with customer → `Consent`; `Consent` customer accepts → `Accepted` (then `InLedger`); `Consent` customer rejects → `CustRejected`; `InLedger` last instalment paid → `Closed`

#### Scenario: Illegal transition rejected
- **WHEN** a transition is attempted that does not appear in the table for the case's current status
- **THEN** the response is 409 with code `INVALID_STATE`

#### Scenario: Submitting a new case
- **WHEN** a case is created
- **THEN** its status becomes `Pending` at level 1

### Requirement: Loan must exist and have no open case
`POST /cases` SHALL reject when `loan_id` does not reference an existing loan, and SHALL reject when that loan already has an open case (any status other than `Rejected`, `CustRejected`, or `Closed`).

#### Scenario: Unknown loan rejected
- **WHEN** a maker submits `POST /cases` with a `loan_id` that does not exist
- **THEN** the response is 404 with code `NOT_FOUND`

#### Scenario: Second open case on the same loan blocked
- **WHEN** a loan already has a case in `Pending`
- **AND** a maker submits another `POST /cases` for that same loan
- **THEN** the response is 409 with code `OPEN_CASE_EXISTS`

#### Scenario: A new case is allowed once the prior one is closed
- **WHEN** a loan's only case is in `Rejected`, `CustRejected`, or `Closed`
- **THEN** `POST /cases` for that loan succeeds

### Requirement: Component amounts are snapshotted from the loan
`POST /cases` SHALL snapshot `principal` outstanding from the loan's `principal_outstanding`, `interest` outstanding from `interest_due`, and `charges` outstanding from `fees_due` at creation time, and SHALL compute `total_outstanding` as their sum; later changes to the loan's figures SHALL NOT retroactively change an existing case's snapshot.

#### Scenario: Snapshot matches the loan at creation time
- **WHEN** a case is created for a loan with `principal_outstanding = 100000`, `interest_due = 5000`, `fees_due = 1000`
- **THEN** the case's components record those three outstanding amounts and `total_outstanding = 106000`

### Requirement: Waiver and settlement amount validation
Each component's `waiver_amount` SHALL satisfy `0 ≤ waiver_amount ≤ outstanding`, and the sum of all component waivers (`total_waiver`) SHALL be strictly greater than 0; `final_settlement_amount` SHALL be computed on the server as `total_outstanding − total_waiver`, and any waiver percentage sent by the client SHALL be ignored in favor of the server-computed value.

#### Scenario: Waiver above outstanding rejected
- **WHEN** a component's `waiver_amount` exceeds its snapshotted outstanding
- **THEN** the response is 400 with code `VALIDATION_ERROR` naming that component

#### Scenario: Zero total waiver rejected
- **WHEN** every component's `waiver_amount` is 0
- **THEN** the response is 400 with code `VALIDATION_ERROR`

#### Scenario: Client-sent percentage is ignored
- **WHEN** the request body includes a `waiver_pct` for a component
- **THEN** the stored `waiver_pct` is the server's own calculation, not the submitted value

### Requirement: Payment plan validation
The payment plan SHALL have at least one instalment, each instalment's `amount` SHALL be strictly greater than 0, due dates SHALL be strictly increasing and not in the past, and the sum of all instalment amounts SHALL equal `final_settlement_amount` exactly (compared in paise).

#### Scenario: Plan sum mismatch rejected
- **WHEN** the submitted payment plan's instalments sum to an amount different from `final_settlement_amount`
- **THEN** the response is 400 with code `VALIDATION_ERROR`

#### Scenario: Non-increasing due dates rejected
- **WHEN** an instalment's due date is not strictly after the previous instalment's due date
- **THEN** the response is 400 with code `VALIDATION_ERROR`

#### Scenario: Past-dated instalment rejected
- **WHEN** any instalment's due date is before today
- **THEN** the response is 400 with code `VALIDATION_ERROR`

#### Scenario: Empty plan rejected
- **WHEN** the payment plan has zero instalments
- **THEN** the response is 400 with code `VALIDATION_ERROR`

### Requirement: Route computed from the active policy at creation
`POST /cases` SHALL require an active policy to exist, record that policy's id on the case, and compute the case's approval route by running the rule engine against the snapshotted facts; approval steps SHALL be created from that route (one row per designation per level; level 1 rows `pending`, all later rows `waiting`). A policy saved after a case's creation SHALL NOT change that case's already-computed route.

#### Scenario: No active policy blocks creation
- **WHEN** no policy has ever been saved, or the only saved policy is not active
- **AND** a maker submits `POST /cases`
- **THEN** the response is 409 with code `NO_ACTIVE_POLICY`

#### Scenario: Route matches the active policy
- **WHEN** a case is created while a given policy is active
- **THEN** the case's approval steps match exactly what `evaluatePolicy` returns for that policy and the case's snapshotted facts

#### Scenario: Later policy edits do not affect an existing case
- **WHEN** a case has already been created under policy version 1
- **AND** an admin saves policy version 2 with different rules
- **THEN** the existing case's approval steps and recorded `policy_id` are unchanged

### Requirement: Case creation is one transaction with an audit entry
`POST /cases` SHALL perform validation, route computation, and every insert (case, components, payment plan items, approval steps) in a single database transaction, assign the case id from a monotonically increasing sequence formatted `STL-00001`, write a `CASE_CREATED` audit entry in the same transaction, and return the created case together with its computed route.

#### Scenario: Successful creation returns the case and route
- **WHEN** a maker submits a valid `POST /cases` request
- **THEN** the response is 201 with the case id formatted like `STL-00001`, its status `Pending`, and its approval route

#### Scenario: A rejected creation writes nothing
- **WHEN** `POST /cases` fails validation
- **THEN** no case, component, payment plan item, approval step, or audit row is created

### Requirement: Listing cases
`GET /cases` SHALL support filtering by `status` and by a search term matching case id, loan id, or customer name, SHALL paginate results, and SHALL scope results by role: a maker sees only cases they created, an admin sees all cases, and a checker sees cases where they currently have or previously had an approval step.

#### Scenario: Maker sees only their own cases
- **WHEN** a maker calls `GET /cases`
- **THEN** only cases created by that maker are returned

#### Scenario: Status filter
- **WHEN** `GET /cases?status=Pending` is called
- **THEN** only cases with status `Pending` are returned

### Requirement: Case detail
`GET /cases/:id` SHALL return the case, its components, its payment plan, its current approval steps (including decider names once a step is decided), its attached documents, the related loan's summary (including collateral and additional data), and its audit history.

#### Scenario: Detail includes the loan summary
- **WHEN** an authorized caller requests `GET /cases/:id`
- **THEN** the response includes the loan's outstanding amounts, collaterals, and additional data alongside the case

#### Scenario: Unknown case
- **WHEN** `GET /cases/:id` is called with an id that does not exist
- **THEN** the response is 404 with code `NOT_FOUND`

### Requirement: Case document attachment
`POST /cases/:id/documents` SHALL accept multipart file uploads of type pdf, jpg, or png, SHALL reject any file larger than 5 MB or any request exceeding 10 files, and SHALL store each accepted file against the case.

#### Scenario: Oversized file rejected
- **WHEN** an uploaded file exceeds 5 MB
- **THEN** the response is 422 with code `FILE_REJECTED`

#### Scenario: Too many files rejected
- **WHEN** a request attaches more than 10 files
- **THEN** the response is 422 with code `FILE_REJECTED`

### Requirement: Resubmitting a case in Rework
`PUT /cases/:id` SHALL be allowed only when the case's status is `Rework` and the caller is the case's creator; it SHALL re-run every creation-time validation, re-evaluate the route against the currently active policy, create a new set of approval steps at `revision + 1` while preserving the previous revision's steps as history, set the case status to `Pending` at level 1, and write a `CASE_RESUBMITTED` audit entry.

#### Scenario: Resubmit re-evaluates the route
- **WHEN** the active policy changed while a case was in `Rework`
- **AND** the creator resubmits the case
- **THEN** the new approval steps reflect the currently active policy, not the one used at original creation

#### Scenario: Only the creator may resubmit
- **WHEN** a user who is not the case's creator calls `PUT /cases/:id`
- **THEN** the response is 403 with code `FORBIDDEN`

#### Scenario: Resubmit blocked outside Rework
- **WHEN** `PUT /cases/:id` is called on a case whose status is not `Rework`
- **THEN** the response is 409 with code `INVALID_STATE`

#### Scenario: History is preserved across resubmission
- **WHEN** a case is resubmitted
- **THEN** the approval steps from the prior revision still exist and are distinguishable from the new revision's steps

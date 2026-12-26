# Demo Readiness Specification

## Purpose

Gives the MVP a realistic, reproducible demo dataset and one automated proof that its full happy path works end to end, so it can be handed over and demoed without manual setup.

## Requirements

### Requirement: Seed loads 100 fake loans with collateral and additional data
Running the seed SHALL load, in addition to the existing demo users, 100 loans spread across at least 3 products and 4 cities with realistic (non-zero, varied) outstanding amounts, collateral rows for roughly 60 of those loans, and additional-data rows for roughly 40 of those loans.

#### Scenario: Seed produces the expected loan, collateral and additional-data counts
- **WHEN** the seed is run against an empty database
- **THEN** the database contains 100 loans, collateral rows for roughly 60 of them, and additional-data rows for roughly 40 of them

### Requirement: Seed loads a sample policy and sample cases
Running the seed SHALL load one sample approval policy and 6 sample settlement cases covering a spread of statuses: one `Pending` awaiting a level-1 approval, one `Pending` awaiting a level-2 approval, one `Rework`, one `Approved`, one `Consent`, and one `InLedger` with at least one payment already recorded against it.

#### Scenario: Seed produces the expected policy and case statuses
- **WHEN** the seed is run against an empty database
- **THEN** the database contains one active policy and 6 settlement cases whose statuses cover `Pending` (level 1), `Pending` (level 2), `Rework`, `Approved`, `Consent`, and `InLedger`

### Requirement: Seed is idempotent
Running the seed a second time against an already-seeded database SHALL NOT create duplicate loans, cases, or users, and SHALL NOT fail.

#### Scenario: Re-running the seed does not duplicate data
- **WHEN** the seed is run twice in a row
- **THEN** the loan, case, and user counts after the second run equal the counts after the first run

### Requirement: One command resets and reloads the demo dataset
A single command SHALL drop all data, reapply migrations, and reload the full seed dataset, so a fresh demo can be prepared without manual steps.

#### Scenario: Reset produces a clean, fully seeded database
- **WHEN** the reset command is run
- **THEN** the database schema is up to date and contains the full seed dataset described above

### Requirement: An end-to-end smoke test proves the full happy path
One automated test SHALL exercise the complete happy path in order through the application's HTTP API: creating a loan, defining a policy, creating a settlement case, approving it at every required level, sharing it with the customer, recording the customer's acceptance, recording payments until the ledger is fully paid, and confirming the case closes.

#### Scenario: Smoke test passes end to end
- **WHEN** the smoke test runs
- **THEN** every step completes successfully and the case's final status is `Closed`

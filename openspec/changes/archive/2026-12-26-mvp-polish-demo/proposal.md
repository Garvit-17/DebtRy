# Proposal

## Why

All 7 functional changes are built and archived, but the MVP cannot be handed over yet: there is no realistic demo dataset (seed only creates users), no way to wipe and reload the database for a fresh demo, no end-to-end smoke test proving the whole happy path still works together, and money is rendered as a plain digit string (`₹204367.74`) everywhere instead of the Indian-grouped format a reviewer expects (`₹2,04,367.74`). This change closes those gaps so the MVP exit checklist (build guide section 8) can be ticked and someone unfamiliar with the codebase can run it and demo it in five minutes.

## What Changes

- Extend `server/prisma/seed.js` (or add a sibling script) to load, in addition to the existing demo users: 100 fake loans spread across 3 products and 4 cities with realistic amounts, collateral rows for roughly 60 of them, additional-data rows for roughly 40, a sample approval policy, and 6 sample settlement cases covering a spread of statuses (Pending at level 1, Pending at level 2, Rework, Approved, Consent, and InLedger with one payment already recorded). The seed stays idempotent (safe to re-run, same `NODE_ENV=production` guard as today).
- Add `npm run reset` (prisma migrate reset + seed) so a demo can be wiped and reloaded from scratch with one command.
- Add a single shared money-formatting helper (Indian digit grouping, e.g. `₹2,04,367.74`) and replace every page's ad hoc `` `₹${v}` `` / unformatted number rendering with it.
- Audit every page for consistent loading, empty, and error states: add a visible loading indicator where a query currently renders nothing while pending, and confirm every list/table has an explicit empty-state message.
- Confirm customer mobile numbers are masked for makers everywhere a case or ledger entry's customer contact could appear in a list or detail view (loans already does this; extend the same masking rule to any other such view that shows it unmasked).
- Add one end-to-end API smoke test that drives the full happy path in order: create loan + policy → maker creates a case → multi-level approval → maker shares with customer → customer accepts → maker records payments → ledger and case close.
- Rewrite `README.md`'s quick start as a 5-command sequence, and add a "Demo script" section (the 5-minute walkthrough from the build guide) and a "Known limitations" section (the build guide's section 10 V1 backlog, framed as what this MVP does not do yet).

## Capabilities

### New Capabilities
- `demo-readiness`: the seed/reset scripts producing the full demo dataset, and the end-to-end smoke test proving the platform's complete happy path works together.

### Modified Capabilities
None — the currency-formatting and loading/empty-state consistency work changes presentation only (no new or changed request/response contracts, status transitions, or business rules), so it carries no spec delta.

## Impact

- `server/prisma/seed.js` (extended) and/or a new `server/scripts/seed-demo-data.js`; `server/package.json` (new `reset` script); `server/test/` (new smoke test file).
- `client/src/lib/format.js` (new shared formatter) and every page currently formatting money inline (`CaseList.jsx`, `CaseDetail.jsx`, `CreateCase.jsx`, `ApprovalPanel.jsx`, `Loans.jsx`, `LedgerList.jsx`, `LedgerDetail.jsx`, `DataUpload.jsx`, `PolicySetup.jsx` where relevant) plus any page missing a loading or empty state.
- `README.md` (quick start, demo script, known limitations).
- No changes to data model, routes, or business rules.

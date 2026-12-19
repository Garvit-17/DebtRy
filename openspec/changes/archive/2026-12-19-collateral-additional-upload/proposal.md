# Proposal

## Why

Settlement decisions need more than the loan's own numbers: the collateral securing it and collections context (guarantor, hardship reason, legal status) help approvers judge whether a waiver is reasonable. `loan-data-upload` built a generic import pipeline for exactly this reason — so the other two input files could be added as configuration, not new code. This change adds them.

## What Changes

- Add a `collateral` upload type: one loan can have many collateral rows; importing a file **replaces** all of a loan's collaterals with the uploaded set (not an upsert).
- Add an `additional-data` upload type: one row per loan, upserted by loan id; a duplicate loan id within the file is an error.
- Both types require the loan id to already exist in `loans` (uploaded via the existing `loan` type first); an unknown loan id is a row error.
- Generalize the upload review/import service (currently hard-coded to loans) to dispatch to a per-type existence check and write step, so it now serves all three file types through the same endpoints.
- Extend the dummy-data generator with deterministic Collateral and Additional sample files (valid + seeded-error fixtures), matching the loan sample data's loan ids.
- Enable the two disabled "Collateral data" / "Additional data" cards on the Data management page and add their upload screens (generalizing the existing loan upload screen rather than duplicating it).
- Extend `GET /loans/:id` to include the loan's collaterals and additional data.

## Capabilities

### New Capabilities
- `collateral`: collateral records securing a loan (one-to-many), brought in by upload and replaced wholesale on each import.
- `additional-data`: supporting collections/hardship information for a loan (one-to-one), brought in by upload and upserted.

### Modified Capabilities
- `data-upload`: the review/import pipeline now supports `collateral` and `additional-data` file types in addition to `loan`, including a new "loan id must already exist" row validation rule and templates for the two new types; the dummy-data generator gains Collateral and Additional fixtures.
- `loans`: `GET /loans/:id` now also returns the loan's collaterals and additional data.

## Impact

- `server/prisma/schema.prisma`: new `Collateral` and `AdditionalData` models; migration.
- `server/src/modules/import-framework/service.js` (generalized from `uploads/service.js`), new `types/collateral.js` and `types/additional.js` configs, `core.js` gains a loan-id-existence check and a no-duplicates-allowed mode for collateral rows.
- `server/src/modules/loans/service.js`: `getLoan` includes `collaterals` and `additionalData`.
- `server/scripts/generate-sample-data.js`: new row builders and file writers for Collateral and Additional, plus error fixtures.
- `client/src/pages/DataManagement.jsx`: enable the two cards.
- `client/src/pages/LoanUpload.jsx`: generalized into a type-parametrized upload screen reused by all three types, or a shared component extracted for the collateral/additional screens.
- `client/src/pages/Loans.jsx` (or loan detail): show Collateral and Additional sections.
- No change to authentication, roles or other capabilities.

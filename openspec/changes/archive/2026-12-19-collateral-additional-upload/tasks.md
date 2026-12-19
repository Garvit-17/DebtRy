# Tasks

## 1. Data model

- [x] 1.1 Add `Collateral` and `AdditionalData` models (and relations from `Loan`) to `prisma/schema.prisma`, create the migration and apply it to the local database; verify `prisma validate` passes and both tables exist in Postgres

## 2. Import framework generalisation (tests first)

- [x] 2.1 Write tests for `core.js`: `mustExistIn` adds the "Loan not found; upload loan data first" issue when a row's key is absent from the supplied existing-loan-ids set; `uniqueInFile: false` allows repeated keys without a duplicate error; confirm they fail, then implement
- [x] 2.2 Write tests for a generalised `toDbFields(config, payload)` using the loan config's columns (each needs a `dbField`); confirm it reproduces today's `toLoanFields` output exactly, then implement and backfill `dbField` onto `types/loan.js`'s columns

## 3. Collateral upload type (tests first)

- [x] 3.1 Implement `import-framework/types/collateral.js` (columns from architecture.md 3.2, `keyColumn: 'loan_id'`, `uniqueInFile: false`, `mustExistIn: 'loan'`) and register it
- [x] 3.2 Write service tests: review of a valid collateral file against existing loans (rows classify New), unknown loan id (Error with the documented message), negative numeric value (Error), two rows for the same loan id (both accepted, not duplicates); confirm they fail
- [x] 3.3 Implement the collateral branch of `createUploadReview`/`importUpload`: review looks up existing loan ids for validation; import groups valid rows by loan id and replaces each loan's collaterals (delete then insert) in the review's transaction; verify tests pass
- [x] 3.4 Write and verify a test that re-importing a different collateral file for a loan with existing collaterals ends with only the new rows stored, and that an untouched loan's collaterals are unaffected

## 4. Additional-data upload type (tests first)

- [x] 4.1 Implement `import-framework/types/additional.js` (columns from architecture.md 3.3, `keyColumn: 'loan_id'`, `uniqueInFile: true`, `mustExistIn: 'loan'`) and register it
- [x] 4.2 Write service tests: review against existing loans (New vs Updated by existing `AdditionalData` rows), unknown loan id (Error), duplicate loan id within the file (Error on both rows), bad `previous_settlement_flag` value (Error); confirm they fail
- [x] 4.3 Implement the additional-data branch of `createUploadReview`/`importUpload` (upsert by loan id); verify tests pass

## 5. Templates and loans API

- [x] 5.1 Verify `GET /uploads/template/collateral` and `GET /uploads/template/additional` download correctly (no code change expected beyond registering the configs; confirm with a test per type)
- [x] 5.2 Update `getLoan` to include `collaterals` and `additionalData`; write tests for a loan with both, a loan with neither (empty array / null), and exact decimal round-trip on collateral money fields; verify the existing loans route-guard and access-control tests still pass

## 6. Dummy data generator

- [x] 6.1 Write tests for `buildCollateralRows(loanRows)` and `buildAdditionalRows(loanRows)`: deterministic, every row's loan id is one of the generated loans' ids, collateral present for ~60 loans (1–2 rows each), additional data present for ~40 loans, values internally consistent (numbers ≥ 0, valid dates); confirm they fail
- [x] 6.2 Implement the two builders and wire them into `npm run sample-data -w server`, writing `sample-data/collateral_valid.xlsx`, `sample-data/additional_valid.xlsx`, `sample-data/collateral_with_errors.xlsx` (unknown loan id, negative value) and `sample-data/additional_with_errors.xlsx` (unknown loan id, duplicate loan id), and extend `sample-data/README.md` with the new seeded errors and row numbers; verify tests pass and review the generated files against the configs (0 errors for valid files, exactly the documented errors for the error files)

## 7. Client

- [x] 7.1 Extract the three-step upload screen into a type-parametrised page (e.g. rename/generalise `LoanUpload.jsx`) reused at `/data/:type/upload` for `loan`, `collateral` and `additional`; verify the existing loan upload flow still works in the browser after the refactor
- [x] 7.2 Enable the Collateral and Additional cards on `DataManagement.jsx`, linking to their upload routes; verify in the browser with the generated sample files (valid and error fixtures) for both types
- [x] 7.3 Add Collateral and Additional sections to the loan detail drawer (table of collaterals; description list for additional data; empty states); verify in the browser: upload collateral/additional for a loan, open its detail, see both sections populated; re-upload collateral for that loan with a different file and confirm the drawer shows only the new rows

## 8. Documentation and final checks

- [x] 8.1 Update README (new upload types, sample data commands) and run `npm test`, `npm run lint`, `npm run build -w client` and `openspec validate collateral-additional-upload --strict`

## Workflow follow-up

- Archive the change after the checks pass, then commit.

# Tasks

## 1. Data model and dependencies

- [x] 1.1 Install `exceljs` and `multer` in `server`; verify `npm ls -w server` lists them
- [x] 1.2 Add `Loan`, `DataUpload` and `UploadRow` models and indexes to `prisma/schema.prisma`, create the migration and apply it to the local database; verify `prisma validate` passes and the three tables exist in Postgres

## 2. Dummy data generator

- [x] 2.1 Write tests for the generator: deterministic (two runs produce identical rows), 100 rows with unique loan ids, amounts consistent (`total_outstanding = principal + interest + fees`, NPA iff DPD >= 90), all required columns filled, mobiles and emails use the fake patterns; confirm they fail
- [x] 2.2 Implement `server/scripts/generate-sample-data.js` (exported row builders plus writers) and `npm run sample-data -w server`; verify tests pass and `sample-data/loans_valid_100.xlsx`, `loans_valid_100.csv`, `loans_with_errors.xlsx` and `sample-data/README.md` (list of seeded errors with row numbers) are produced

## 3. Parsing and validation (tests first)

- [x] 3.1 Write tests for header normalisation and aliases, and for every parser (`money` incl. `₹1,25,000.50`, negatives, 3 decimals; `int`; `date` for `DD-MM-YYYY`, Excel Date objects, invalid calendar dates, wrong formats; `bool` Y/N/Yes/No/TRUE/FALSE; `mobile`, `email`, `pincode`); confirm they fail
- [x] 3.2 Implement `lib/excel.js` (read `.xlsx` and `.csv` from a buffer, spreadsheet row numbers, skip empty rows) and the parsers; verify tests pass
- [x] 3.3 Write tests for the row pipeline: required values, collecting all issues per row, duplicate loan ids across rows with cross-referenced row numbers, missing required column, more than 10,000 rows, empty file, `.xls` and wrong-type rejection; confirm they fail
- [x] 3.4 Implement the import framework core and the loan config (43 canonical columns, aliases, 8 required, extra optional columns) and verify tests pass, including that `loans_valid_100` yields 0 errors and `loans_with_errors` yields exactly the documented errors

## 4. Review and import endpoints

- [x] 4.1 Add `storage` module and upload review: `POST /uploads/:type` (multer memory, 10 MB cap, admin only) that saves the file, classifies rows, stores `DataUpload` and `UploadRow` in one transaction with an `UPLOAD_CREATED` audit entry; write supertest tests first (valid file, error file, rejected files, non-admin 403, unknown type 404, loans table unchanged after review)
- [x] 4.2 Add `POST /uploads/:id/import` with the transactional upsert, status guard and `UPLOAD_IMPORTED` audit entry; tests first: counts, update vs insert, error rows skipped, double import 409, data-changed-since-review, rollback on forced failure leaves nothing written
- [x] 4.3 Add `GET /uploads` (history), `GET /uploads/:id`, `GET /uploads/:id/rows` (filter by result, paginated), `GET /uploads/:id/errors.csv` (with formula neutralisation) and `GET /uploads/template/:type`; tests first, including template headers and required marking
- [x] 4.4 Verify the whole upload flow against the local Postgres with the generated 100-row file (review, import, re-upload shows 100 Updated) and with the error file

## 5. Loans API

- [x] 5.1 Write tests then implement `GET /loans` (pagination, search, product/city/NPA filters, mobile masking for makers, full mobile for admin, checker 403) and `GET /loans/:id` (full record, `openCaseId: null`, 404); verify exact money strings round-trip
- [x] 5.2 Extend the route-guard test coverage to the new routers and verify it passes

## 6. Client

- [x] 6.1 Build the Data management page (cards, upload history table with status tags) and add it to routing; verify in the browser
- [x] 6.2 Build the three-step Loan upload screen (template download, dragger upload, review with tabs, paged table, error report, Import and Choose another file); verify in the browser with `sample-data/loans_valid_100.xlsx` and `loans_with_errors.xlsx`
- [x] 6.3 Build the read-only Loans page (search, product and city filters, pagination, detail drawer) and nav entry for admin and maker; verify masking for a maker login and the full mobile for admin

## 7. Documentation and final checks

- [x] 7.1 Update README (upload flow, sample data commands, file rules and the `.xls` limitation) and run `npm test`, `npm run lint`, `npm run build -w client` and `openspec validate loan-data-upload --strict`

## Workflow follow-up

- Archive the change after the checks pass, then commit.

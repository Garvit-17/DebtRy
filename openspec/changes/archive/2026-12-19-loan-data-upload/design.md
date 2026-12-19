# Design

## Context

Builds on the archived changes (Express app factory, `authenticate`/`requireRole`, `audit()`, Prisma with local Postgres, `toPaise`/`fromPaise` helpers, fake in-memory db for unit tests). Guide sections 4.6 and 4.7 define the upload rules. The UI prototype defines the real loan template columns. No real data exists, so the generator is part of the work. See proposal.md for motivation.

## Goals / Non-Goals

**Goals:**
- One generic import pipeline: `parse file -> normalise headers -> validate rows -> store review -> import in one transaction`, configured per file type.
- Collateral and Additional (next change) are added by writing a config only.
- Validation logic is pure and testable without a database; DB behaviour is verified against local Postgres.

**Non-Goals:**
- Background queue, legacy `.xls`, collateral/additional configs, manual loan editing.

## Decisions

1. **Canonical loan columns = the prototype's 43 headers**, with the guide's names as aliases (`loan_id`, `principal_outstanding`, `interest_due`, `fees_due`). Required (8, as in the prototype): `CLIENT_LOAN_ID`, `PRODUCT`, `CURRENT_DPD`, `TOTAL_PRINCIPAL_OUTSTANDING`, `TOTAL_INTEREST_DUE`, `TOTAL_FEES_DUE`, `CUSTOMER_NAME`, `MOBILE_NUMBER`. This is stricter than guide 4.6 (which omitted customer name and mobile); the prototype wins because it is the user's source of truth. Architecture fields not in the prototype are accepted as optional extra columns: `tenure`, `interest_rate`, `first_emi_date`, `last_emi_date`, `lat`, `long`, `branch`, `area`, `zone`, `region`. Column groups: Loan (loan amount, EMI, product, sub-product, EMI counts, dates, NPA, financier, payment link), Dues (total due, principal due, interest, fees, overdue amounts, foreclosure, collectable EMI, total outstanding), Customer (id, name parts, mobile, email, language), Address (address id, lines 1-3, landmark, pincode, city, state).
2. **Import config shape** (`modules/import-framework/types/<type>.js`): `{ type, label, keyColumn, columns: [{ key, header, aliases, required, parse, dbField, example }], mustExistIn?, uniqueInFile, load(tx, rows, upload) }`. The framework owns file reading, header matching, row loop, error collection and the two-step lifecycle; a config only describes columns and how to write rows. Parsers: `text`, `money`, `int`, `decimal`, `date`, `bool`, `mobile`, `email`, `pincode`, `url`. Each returns `{ value }` or `{ error }`; a row collects every error, not just the first.
3. **Money parsing** reuses `toPaise` after stripping `₹`, spaces and commas, so `1,25,000.50` works and more than two decimals is an error. The stored value is the two-decimal string written to `NUMERIC(14,2)`. The API returns money as strings.
4. **Dates**: accept `DD-MM-YYYY` text and real Excel date cells (JS `Date`, treated as UTC date parts to avoid timezone shifts); everything else is an error. Calendar validity is checked (`31-02-2025` is an error).
5. **File reading**: `exceljs` reads `.xlsx` and `.csv` from a memory buffer (multer memory storage, 10 MB cap). **`.xls` is rejected** with a clear "save as .xlsx" message because exceljs cannot read the legacy binary format (deviation from guide 4.6, recorded here). Row count is checked before validation (`> 10,000` rejects). Empty trailing rows are ignored. Row numbers shown to users are the spreadsheet row numbers (header = row 1).
6. **Tables.** `Loan` (PK `loanId` text mapped `loan_id`; every column above as nullable except the 8 required ones; `lastUploadId` FK), `DataUpload` (uuid id, `uploadType` text, file name, stored file path, uploader FK, timestamps, `totalRows`, `newRows`, `updatedRows`, `failedRows`, `status` `Reviewed | Imported`), `UploadRow` (id, `uploadId` FK with cascade, `rowNo`, `loanId`, `result` `New | Updated | Error`, `issue` text, `payload` Json holding the parsed values). `UploadRow` stores the parsed payload so import never re-reads the file. Indexes on `UploadRow(uploadId, result)` and `Loan(product)`, `Loan(city)`.
7. **Stored file**: the original upload is saved under `UPLOAD_DIR/uploads/<uploadId>.<ext>` by a `storage` module (`save`, `read`), so V1 can swap in S3. The path is stored on the row; the file is kept for audit and re-checks.
8. **Review transaction**: creating the `DataUpload`, all `UploadRow` rows (batched `createMany`, 1,000 per batch) and the audit entry `UPLOAD_CREATED` happen in one transaction. New vs Updated is decided by one `findMany({ where: { loanId: { in: ids } } })`.
9. **Import transaction**: re-load existing ids inside the transaction (data may have changed since review) and classify again; `createMany` for new loans; updates in chunks of 500 using individual `update` calls; set `lastUploadId`; update the upload counters and status; write `UPLOAD_IMPORTED`. Interactive transaction timeout raised to 60 s. A status guard (`updateMany where status = Reviewed`) makes double-import race-safe. Alternative considered: raw `INSERT ... ON CONFLICT` for speed; rejected for now as 10,000 rows is fast enough and Prisma keeps the code readable.
10. **Loans API.** `GET /loans` supports `search` (case-insensitive contains on loan id, customer name, exact or suffix match on mobile), `product`, `city`, `isNpa`, `page`, `pageSize`. Makers get a masked mobile in lists; the detail endpoint always returns the full mobile. `openCaseId` is `null` until the cases change adds it.
11. **Error CSV** is built server-side with CSV escaping and formula-injection neutralisation (cells beginning with `= + - @` are prefixed with `'`).
12. **Dummy data generator** (`server/scripts/generate-sample-data.js`, exported functions reused by tests): seeded PRNG (mulberry32, seed fixed) so output is identical every run. Realistic Indian names, cities with matching states and 6-digit pincodes, products (Personal Loan, Two Wheeler Loan, Business Loan, Home Loan) with sub-products, amounts that are internally consistent (`total_outstanding = principal + interest + fees`, NPA when DPD >= 90, paid + unpaid EMIs = installments), fake mobiles `90000xxxxx` and `@example.test` emails so nothing looks like real PII. Outputs to `sample-data/`: `loans_valid_100.xlsx`, `loans_valid_100.csv`, `loans_with_errors.xlsx`. The error file contains documented problems at fixed rows (missing product, negative amount, bad date, duplicate loan id, bad mobile, text in a number column, empty required value) listed in a `sample-data/README.md`.
13. **Client.** Data management page (cards: Loan data active; Collateral and Additional shown as "coming soon" until the next change; history table). Upload screen at `/data/loan/upload` as an Ant Design `Steps` flow: template download, drag-and-drop upload (`Upload.Dragger`), review (summary tags, `Tabs` All rows / Errors only, paged row table, error-report button, Import and Choose another file). Read-only Loans page at `/loans` for admin and maker, added to the sidebar.

## Risks / Trade-offs

- [10,000 sequential updates in one transaction may be slow] → chunked updates and a 60 s timeout; measured with the generated data; the raw upsert alternative is documented if too slow.
- [Strict required columns reject files that guide 4.6 would accept] → recorded as an assumption below; trivial to relax in the config.
- [Excel date cells and time zones] → read as UTC date parts, covered by a test.
- [Large review payloads stored as JSON] → acceptable at 10,000 rows; rows for old uploads can be purged later.
- [Uploaded files accumulate on disk] → acceptable for the MVP; documented.

## Open Questions

- Should customer name be required when first/last name columns are present? Assumed yes (prototype marks `CUSTOMER_NAME` required); revisit with real files.

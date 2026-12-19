# Proposal

## Why

The platform has users and an audit log but no loan data, so no settlement can be created yet. Admins must be able to bring loans into the system from Excel or CSV files, see exactly which rows are good or bad before anything is written, and then import them safely. No real data exists yet, so the work also needs realistic dummy loan files for development, tests and demos.

## What Changes

- Add a generic upload-and-import framework driven by a per-file-type configuration (columns, required fields, parsers, key column, import step), so Collateral and Additional data can reuse it in the next change.
- Add the **Loan** file type using the column list from the UI prototype (43 columns, 8 required) plus the organisation fields from the architecture doc, with the guide's column names accepted as aliases.
- Two-step flow: upload and review (every row classified New, Updated or Error, nothing written to loans), then import (one transaction, upsert by loan id).
- Upload history, row-level review listing, downloadable error report (CSV) and downloadable Excel template.
- Loans API: paginated list with search and filters, loan detail, mobile numbers masked for makers in lists.
- Prisma models for loans, uploads and upload rows, with a migration.
- Generator script for deterministic dummy loan files: a valid 100-row file, a CSV copy, and a file with seeded errors.
- Client: Data management page, three-step Loan upload screen with review table, and a read-only Loans list page.

## Capabilities

### New Capabilities
- `data-upload`: file templates, upload and row-by-row review, validation rules, import into the database, upload history and error report.
- `loans`: stored loan records and their read API, search, filters and mobile masking.

### Modified Capabilities

None.

## Impact

- New Prisma models `Loan`, `DataUpload`, `UploadRow` and one migration.
- New server modules `uploads`, `loans`, `import-framework`; new libs `storage`, `excel`; dependencies `exceljs` and `multer`.
- New scripts: `npm run sample-data -w server`, output committed under `sample-data/`.
- Client: new pages and a nav entry for Loans; Data management page becomes real.
- Uploaded files are written to the local `UPLOAD_DIR`.
- Out of scope: Collateral and Additional file types (next change), background queue, `.xls` legacy binary format, repossession-eligible upload, editing loans by hand.

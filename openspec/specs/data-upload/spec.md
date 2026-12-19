# data-upload Specification

## Purpose

Lets admins bring data into the platform from Excel or CSV files safely: download a template, upload, review every row, then import only after approval.

## Requirements

### Requirement: Admin-only data upload
Only users with role `admin` SHALL be able to download templates, upload files, view upload history or import data.

#### Scenario: Non-admin blocked
- **WHEN** a maker or checker calls any `/uploads` endpoint
- **THEN** the response is 403 with code `FORBIDDEN`

### Requirement: Downloadable template
The system SHALL provide an `.xlsx` template for each supported file type (`loan`, `collateral`, `additional`) with the exact column headers, plus an instructions sheet marking required columns and one example row.

#### Scenario: Loan template
- **WHEN** an admin requests `GET /uploads/template/loan`
- **THEN** an `.xlsx` file is returned whose first sheet has the loan headers in row 1 and whose instructions sheet lists the required columns

#### Scenario: Unknown file type
- **WHEN** an admin requests a template or upload for a type that does not exist
- **THEN** the response is 404 with code `NOT_FOUND`

### Requirement: File acceptance limits
The system SHALL accept only `.xlsx` or `.csv` files of at most 10 MB and at most 10,000 data rows with the required columns present.

#### Scenario: Unsupported file type
- **WHEN** an admin uploads a `.pdf`, `.xls` or other unsupported file
- **THEN** the response is 422 with code `FILE_REJECTED` and a reason, and no upload record is created

#### Scenario: Too many rows
- **WHEN** an uploaded file has more than 10,000 data rows
- **THEN** the response is 422 with code `FILE_REJECTED` stating the limit

#### Scenario: Missing required column
- **WHEN** the header row lacks a required column
- **THEN** the response is 422 with code `FILE_REJECTED` naming the missing columns

#### Scenario: Empty file
- **WHEN** the file has a header but no data rows
- **THEN** the response is 422 with code `FILE_REJECTED`

### Requirement: Flexible header matching
Header names SHALL be matched ignoring case, spaces, underscores and hyphens, and SHALL also accept the documented alias names.

#### Scenario: Header variations
- **WHEN** a file uses `Loan ID`, `client_loan_id` or `CLIENT_LOAN_ID`
- **THEN** all are recognised as the loan id column

### Requirement: Upload review without writing data
An upload SHALL parse and classify every row as New, Updated or Error and store the results, without changing the target data tables.

#### Scenario: Review of a valid file
- **WHEN** an admin uploads a valid loan file with 100 rows of which 20 loan ids already exist
- **THEN** an upload record with status `Reviewed` shows 80 New, 20 Updated and 0 Error rows, and the loans table is unchanged

#### Scenario: Review of a file with errors
- **WHEN** a file has rows with problems
- **THEN** each failing row is stored as Error with its row number and every issue found in that row

### Requirement: Row validation rules
Each row SHALL be checked for required values, numeric amounts at or above zero with at most two decimals, whole-number counts, valid dates, valid email, 10-digit mobile, 6-digit pincode, Y/N flags, duplicate loan ids within the file (for file types where the loan id identifies one row), and — for `collateral` and `additional` files — that the loan id already exists in the loans table.

#### Scenario: Required value missing
- **WHEN** a row has an empty `PRODUCT`
- **THEN** the row is an Error with an issue naming `PRODUCT` as required

#### Scenario: Bad number
- **WHEN** a row has `TOTAL_FEES_DUE` of `abc` or `-5` or `10.256`
- **THEN** the row is an Error naming the column and the problem

#### Scenario: Date formats
- **WHEN** a date cell is `31-12-2025` or a real Excel date
- **THEN** it is accepted, and `2025-13-45` or `31/12/25` is an Error

#### Scenario: Duplicate loan id in the file
- **WHEN** the same loan id appears on rows 4 and 9 of a `loan` or `additional` file
- **THEN** both rows are Errors mentioning the other row number

#### Scenario: Indian grouping and currency symbols
- **WHEN** an amount is written as `₹1,25,000.50`
- **THEN** it is read as 125000.50

#### Scenario: Loan id must already exist
- **WHEN** a `collateral` or `additional` row's loan id is not in the loans table
- **THEN** the row is an Error with the issue "Loan not found; upload loan data first"

### Requirement: Import
Importing a reviewed upload SHALL write all non-error rows in a single transaction, inserting new loans and updating existing ones by loan id, and SHALL skip Error rows.

#### Scenario: Successful import
- **WHEN** an admin imports a `Reviewed` upload with 80 New, 20 Updated and 5 Error rows
- **THEN** 80 loans are inserted, 20 are updated, the 5 error rows are skipped, the upload becomes `Imported` with those counts, and the loans reference the upload

#### Scenario: Importing twice
- **WHEN** an admin imports an upload that is already `Imported`
- **THEN** the response is 409 with code `INVALID_STATE` and nothing changes

#### Scenario: Failure rolls back
- **WHEN** a database error occurs part-way through an import
- **THEN** no loans from that upload are written, the upload stays `Reviewed`, and the response is 500 with a safe message

#### Scenario: Data changed since review
- **WHEN** a loan became existing between review and import
- **THEN** the import treats it as an update and records the true New and Updated counts

### Requirement: Review listing and error report
The system SHALL let admins page through an upload's rows filtered by result, and download all Error rows as CSV.

#### Scenario: Errors only
- **WHEN** an admin calls `GET /uploads/:id/rows?result=Error`
- **THEN** only error rows are returned, each with row number, loan id and issue text

#### Scenario: Error CSV
- **WHEN** an admin calls `GET /uploads/:id/errors.csv`
- **THEN** a CSV with columns row, loan_id and issue is returned, with cells that start with `=`, `+`, `-` or `@` neutralised

### Requirement: Upload history
The system SHALL list uploads newest first with type, file name, time, uploader, row counts and status.

#### Scenario: History after import
- **WHEN** an admin calls `GET /uploads`
- **THEN** each upload shows total, new, updated and failed rows and its status

### Requirement: Uploads are audited
Creating a review and completing an import SHALL each write an audit entry in the same transaction as the change.

#### Scenario: Import audit
- **WHEN** an import completes
- **THEN** an entry `UPLOAD_IMPORTED` exists with the admin as actor, the upload id as entity and the row counts as `after`

### Requirement: Dummy data generator
The repository SHALL provide a deterministic generator for realistic fake loan, collateral and additional-data files, including a valid file, a CSV copy of the loan file, and a file with seeded errors for each type.

#### Scenario: Reproducible output
- **WHEN** the generator runs twice with default settings
- **THEN** both runs produce identical row data, and the valid files pass review with 0 errors

#### Scenario: Error file
- **WHEN** an error file is reviewed
- **THEN** it reports the documented set of seeded problems with the expected row numbers

#### Scenario: Collateral and additional reference generated loans
- **WHEN** the generated collateral and additional-data files are reviewed after the generated loan file has been imported
- **THEN** every valid row's loan id matches a loan id in the generated loan file

### Requirement: Data upload screens
The client SHALL provide a Data management page with upload history and a three-step upload screen: download template, upload file, review and import.

#### Scenario: Review before import
- **WHEN** an admin uploads a file with errors
- **THEN** the screen shows totals, a table filterable to errors only, an error report download, and an Import button that imports only the valid rows

# Spec Delta

## MODIFIED Requirements

### Requirement: Downloadable template
The system SHALL provide an `.xlsx` template for each supported file type (`loan`, `collateral`, `additional`) with the exact column headers, plus an instructions sheet marking required columns and one example row.

#### Scenario: Loan template
- **WHEN** an admin requests `GET /uploads/template/loan`
- **THEN** an `.xlsx` file is returned whose first sheet has the loan headers in row 1 and whose instructions sheet lists the required columns

#### Scenario: Unknown file type
- **WHEN** an admin requests a template or upload for a type that does not exist
- **THEN** the response is 404 with code `NOT_FOUND`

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

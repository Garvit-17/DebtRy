# additional-data Specification

## Purpose

Stores collections and hardship context for a loan — guarantor, last contact, legal status, previous settlements, remarks — that helps an approver judge a settlement request.

## Requirements

### Requirement: Additional data record
Each loan SHALL have at most one additional-data record, storing guarantor name and mobile, last contact date, contact outcome, legal case status, previous-settlement flag, customer hardship reason and free-text remarks.

#### Scenario: One row per loan
- **WHEN** a loan's additional data is imported
- **THEN** exactly one additional-data record exists for that loan id

### Requirement: Additional data requires an existing loan
An additional-data row SHALL be rejected unless its loan id already exists in the loans table.

#### Scenario: Unknown loan id
- **WHEN** an additional-data file has a row whose loan id was never uploaded as loan data
- **THEN** the row is an Error with the issue "Loan not found; upload loan data first", and nothing is written for that row

### Requirement: Additional data upsert by loan id
Importing an additional-data file SHALL insert a new record for a loan id that has none and update the existing record for a loan id that already has one, and SHALL reject duplicate loan ids within the same file.

#### Scenario: New and updated
- **WHEN** an additional-data file has one row for a loan with no existing record and one row for a loan that already has one
- **THEN** the first import's row is New and the second is Updated, and both end up as the single stored record for their loan id

#### Scenario: Duplicate loan id in file
- **WHEN** the same loan id appears on two rows of an additional-data file
- **THEN** both rows are Errors mentioning the other row number, and neither is imported

### Requirement: Additional data row validation
`previous_settlement_flag` SHALL accept `Y/N/Yes/No/TRUE/FALSE`, `last_contact_date` SHALL be a valid date when present, and text fields SHALL be trimmed.

#### Scenario: Bad flag value
- **WHEN** a row has `previous_settlement_flag` of `maybe`
- **THEN** the row is an Error naming the column

### Requirement: Additional data template
The system SHALL provide a downloadable `.xlsx` template for the additional-data file with its columns and required markers.

#### Scenario: Download template
- **WHEN** an admin requests `GET /uploads/template/additional`
- **THEN** an `.xlsx` file is returned with the additional-data columns in row 1

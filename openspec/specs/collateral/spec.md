# collateral Specification

## Purpose

Stores the assets securing each loan, brought in by upload, so approvers can weigh collateral value against the proposed waiver.

## Requirements

### Requirement: Collateral record
Each collateral record SHALL belong to one loan and store its type, description, registration number, original and current market value, valuation date, ownership, repossession and legal charge status.

#### Scenario: Several collaterals per loan
- **WHEN** a loan has two collateral rows in an uploaded file
- **THEN** both are stored against that loan and both are returned with the loan's detail

### Requirement: Collateral requires an existing loan
A collateral row SHALL be rejected unless its loan id already exists in the loans table.

#### Scenario: Unknown loan id
- **WHEN** a collateral file has a row whose loan id was never uploaded as loan data
- **THEN** the row is an Error with the issue "Loan not found; upload loan data first", and nothing is written for that row

### Requirement: Collateral row validation
Numeric collateral values SHALL be at or above zero, the valuation date SHALL be a valid date when present, and text fields SHALL be trimmed of surrounding whitespace.

#### Scenario: Negative value
- **WHEN** a row has `current_market_value` of `-100`
- **THEN** the row is an Error naming the column

#### Scenario: Multiple rows per loan allowed
- **WHEN** a collateral file has two rows for the same loan id, each otherwise valid
- **THEN** neither row is flagged as a duplicate error

### Requirement: Collateral import replaces per loan
Importing a collateral file SHALL replace all of a loan's existing collateral rows with the uploaded ones, for every loan id present among the file's valid rows, in one transaction.

#### Scenario: Re-upload replaces
- **WHEN** a loan already has 2 stored collaterals and a new collateral file is imported with 1 valid row for that loan id
- **THEN** after import the loan has exactly 1 collateral, matching the uploaded row

#### Scenario: Other loans untouched
- **WHEN** a collateral file only contains rows for loan A
- **THEN** loan B's existing collaterals are unchanged after import

### Requirement: Collateral template
The system SHALL provide a downloadable `.xlsx` template for the collateral file with its columns and required markers.

#### Scenario: Download template
- **WHEN** an admin requests `GET /uploads/template/collateral`
- **THEN** an `.xlsx` file is returned with the collateral columns in row 1

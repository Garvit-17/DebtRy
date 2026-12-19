# loans Specification

## Purpose

Stores the loan accounts brought in by uploads and lets makers and admins browse and inspect them, with customer contact data protected in lists.

## Requirements

### Requirement: Loan record
Each loan SHALL be identified by its client loan id and store loan, dues, customer, address and organisation details, with money kept exact to two decimals.

#### Scenario: Exact amounts
- **WHEN** a loan with principal outstanding `125000.50` is imported and fetched
- **THEN** the API returns `"125000.50"` as a string with no rounding error

### Requirement: Loan access
Only users with role `maker` or `admin` SHALL read loans.

#### Scenario: Checker blocked
- **WHEN** a checker calls `GET /loans`
- **THEN** the response is 403 with code `FORBIDDEN`

### Requirement: Loan list
The system SHALL list loans with pagination, search by loan id, customer name or mobile, and filters for product, city and NPA status.

#### Scenario: Search by name
- **WHEN** a maker calls `GET /loans?search=sharma`
- **THEN** only loans whose customer name or loan id contains "sharma" are returned with a total count

#### Scenario: Combined filters
- **WHEN** a caller filters by product and city
- **THEN** only loans matching both are returned

### Requirement: Mobile masking in lists
List responses SHALL mask the customer mobile number for makers, showing only the first two and last two digits.

#### Scenario: Maker list
- **WHEN** a maker lists loans
- **THEN** a mobile of `9876543210` appears as `98******10`

#### Scenario: Admin list
- **WHEN** an admin lists loans
- **THEN** the full mobile number is shown

### Requirement: Loan detail
The system SHALL return one loan with all stored fields, the full mobile number, its collateral records, its additional-data record (if any) and an `openCaseId` that is null while no case exists.

#### Scenario: Fetch detail
- **WHEN** a maker calls `GET /loans/:id` for an existing loan
- **THEN** the full record is returned including the unmasked mobile, its collaterals array and its additional-data object

#### Scenario: No collateral or additional data yet
- **WHEN** a loan has never had a collateral or additional-data file imported for it
- **THEN** its detail response shows an empty collaterals array and `null` additional data

#### Scenario: Unknown loan
- **WHEN** the loan id does not exist
- **THEN** the response is 404 with code `NOT_FOUND`

### Requirement: Loans screen
The client SHALL provide a read-only Loans page for makers and admins with search, filters, pagination and a detail view.

#### Scenario: Browse imported loans
- **WHEN** a maker opens the Loans page after an import
- **THEN** imported loans appear with masked mobiles and can be filtered by product and city

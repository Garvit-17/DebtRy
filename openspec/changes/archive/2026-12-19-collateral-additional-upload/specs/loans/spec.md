# Spec Delta

## MODIFIED Requirements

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

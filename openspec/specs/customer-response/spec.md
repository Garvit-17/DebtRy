# Customer Response Specification

## Purpose

Lets a maker share an approved settlement offer with the customer and record whether the customer accepted or rejected it.

## Requirements

### Requirement: Sharing an approved offer
`POST /cases/:id/share` SHALL be allowed only for the case's creator, only when the case's status is `Approved`, and SHALL set the case's status to `Consent`. Any other caller or status SHALL be rejected.

#### Scenario: Maker shares an approved case
- **WHEN** the case's creator calls `POST /cases/:id/share` on a case whose status is `Approved`
- **THEN** the case's status becomes `Consent`

#### Scenario: Cannot share a case that is not Approved
- **WHEN** a maker calls `POST /cases/:id/share` on a case whose status is not `Approved`
- **THEN** the response is 409 with code `INVALID_STATE`

#### Scenario: Only the creator may share
- **WHEN** a maker who did not create the case calls `POST /cases/:id/share`
- **THEN** the response is 403

### Requirement: Sharing notifies with a masked mobile number
Sharing an offer SHALL log a notification addressed to the customer with their mobile number masked, keeping only its first two and last two digits visible.

#### Scenario: Notification masks the mobile number
- **WHEN** a maker shares an offer for a customer whose mobile is `9876543210`
- **THEN** the logged notification's recipient reads `98******10`

### Requirement: Recording the customer's response
`POST /cases/:id/customer-response` SHALL be allowed only for the case's creator and only when the case's status is `Consent`, and SHALL accept `response` of `accepted` or `rejected` with an optional `note`.

#### Scenario: Response requires Consent status
- **WHEN** a maker calls `POST /cases/:id/customer-response` on a case whose status is not `Consent`
- **THEN** the response is 409 with code `INVALID_STATE`

### Requirement: Customer rejection requires a note
A `rejected` response SHALL require a non-empty `note` and SHALL set the case's status to `CustRejected`.

#### Scenario: Rejection without a note is refused
- **WHEN** a maker records `response: "rejected"` with no `note`
- **THEN** the response is 422

#### Scenario: Rejection with a note ends the case
- **WHEN** a maker records `response: "rejected"` with a note
- **THEN** the case's status becomes `CustRejected`

### Requirement: Customer acceptance creates the settlement ledger
An `accepted` response SHALL, in the same transaction, create the case's settlement ledger entry and one instalment per payment-plan item, and set the case's status to `InLedger`.

#### Scenario: Acceptance moves the case into the ledger
- **WHEN** a maker records `response: "accepted"` on a case in `Consent`
- **THEN** the case's status becomes `InLedger`
- **AND** a ledger entry exists for the case with one instalment per payment-plan item, each `unpaid`

### Requirement: Every customer-response action is audited
Sharing an offer and recording a customer response SHALL each write an audit entry recording the case's status before and after the call.

#### Scenario: Audit entry for acceptance
- **WHEN** a maker records an `accepted` response
- **THEN** an audit entry is written recording `Consent` as the before status and `InLedger` as the after status

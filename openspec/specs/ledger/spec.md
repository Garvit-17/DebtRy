# Ledger Specification

## Purpose

Tracks a customer-accepted settlement through its instalments and payments until it is fully paid, and closes the case once it is.

## Requirements

### Requirement: Listing and viewing the ledger
`GET /ledger` SHALL return ledger entries filterable by status and by a search term, scoped the same way as case listing (a maker sees entries for cases they created, an admin sees all). `GET /ledger/:id` SHALL return one entry with its instalments and its full payment history.

#### Scenario: Ledger list is filterable by status
- **WHEN** a maker calls `GET /ledger?status=Overdue`
- **THEN** only entries whose computed status is `Overdue` are returned

#### Scenario: Ledger detail includes instalments and payments
- **WHEN** a maker calls `GET /ledger/:id`
- **THEN** the response includes the entry, its instalments in order, and every recorded payment

### Requirement: Recording a payment
`POST /ledger/:id/payments` SHALL accept `payment_date` (not in the future), `amount` (greater than 0), `mode` (one of `cash`, `upi`, `bank_transfer`, `cheque`), `reference_no`, and `remarks`, and SHALL apply the payment to the oldest unpaid instalment first, spilling into later instalments as needed.

#### Scenario: Payment date cannot be in the future
- **WHEN** a maker records a payment with `payment_date` after today
- **THEN** the response is 422

#### Scenario: Payment spills into the next instalment
- **WHEN** the first unpaid instalment is for ₹10,000 and a payment of ₹15,000 is recorded
- **THEN** the first instalment becomes `paid` and ₹5,000 is applied to the next instalment

### Requirement: A payment cannot overpay the ledger
The sum of all recorded payments SHALL never exceed the ledger's total settlement amount.

#### Scenario: Overpayment is rejected
- **WHEN** a payment would make the total paid exceed the settlement amount
- **THEN** the response is 422 with code `OVERPAYMENT`
- **AND** no instalment or payment changes are made

### Requirement: Instalment and ledger status
Each instalment's status SHALL be `unpaid`, `partly_paid`, or `paid` based on how much of it has been paid. The ledger's status SHALL be computed on read, not stored: `Not started` when nothing is paid, `Partly paid` when something but not everything is paid, `Overdue` when any unpaid instalment's due date has passed (taking priority over `Partly paid`), and `Fully paid` when every instalment is `paid`.

#### Scenario: Paying exactly one instalment marks it paid
- **WHEN** a payment exactly equal to the first instalment's amount is recorded
- **THEN** that instalment's status becomes `paid` and the ledger's status becomes `Partly paid`

#### Scenario: Past-due unpaid instalment makes the ledger Overdue
- **WHEN** an instalment's due date has passed and it is not yet `paid`
- **THEN** the ledger's status reads `Overdue` even if other instalments have been paid

### Requirement: Full payment closes the ledger and the case
When every instalment becomes `paid`, the ledger's status SHALL read `Fully paid` and the case's status SHALL be set to `Closed` in the same transaction as the triggering payment.

#### Scenario: Last instalment paid closes the case
- **WHEN** a payment causes the final unpaid instalment to become `paid`
- **THEN** the ledger reads `Fully paid` and the case's status becomes `Closed`

### Requirement: Every payment is audited
Recording a payment SHALL write an audit entry recording the amount, the instalments it was applied to, and (when it closes the ledger) the case's status change.

#### Scenario: Audit entry for a payment
- **WHEN** a maker records a payment
- **THEN** an audit entry is written for that payment

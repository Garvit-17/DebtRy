# Notifications Specification

## Purpose

Gives the system one shared way to send a notification, so every outbound message is logged consistently and printed to the console in place of real SMS/email until those are wired up.

## Requirements

### Requirement: Sending a notification logs it
Sending a notification SHALL write one `notifications_log` row recording the channel, recipient, template, and variables used, and SHALL print the same information to the console.

#### Scenario: A sent notification is logged
- **WHEN** the system sends a notification for an offer being shared
- **THEN** a `notifications_log` row is written with that notification's channel, recipient, template, and variables

### Requirement: Offer-shared and payment-received notifications
Sharing an offer with a customer and recording a payment on their ledger SHALL each send a notification to that customer.

#### Scenario: Notification on offer shared
- **WHEN** a maker shares an approved offer with the customer
- **THEN** a notification is sent naming the case id

#### Scenario: Notification on payment received
- **WHEN** a maker records a payment on a ledger
- **THEN** a notification is sent naming the ledger and the amount paid

### Requirement: Due-reminder job
A due-reminders job SHALL find every unpaid instalment whose due date falls within the next 3 days and send a notification for each.

#### Scenario: Instalment due soon gets a reminder
- **WHEN** the due-reminders job runs and an unpaid instalment is due in 2 days
- **THEN** a reminder notification is sent for that instalment

#### Scenario: Instalment due far in the future is not reminded
- **WHEN** the due-reminders job runs and an unpaid instalment is due in 10 days
- **THEN** no reminder notification is sent for that instalment

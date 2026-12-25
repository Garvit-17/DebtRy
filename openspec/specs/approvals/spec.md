# Approvals Specification

## Purpose

Lets a checker see the settlement cases waiting for their decision and act on them (approve, reject, or send back), advancing or ending the case per its approval route.

## Requirements

### Requirement: Pending approvals queue
`GET /approvals/pending` SHALL return, for the calling checker, every case whose status is `Pending` and that has an approval step at the case's current level, for the caller's designation, with status `pending`, newest case first. Non-checker callers SHALL be rejected.

#### Scenario: Checker sees only their own designation's pending cases
- **WHEN** a case's route is `L1 ACM → L2 ZCM`, the case is at level 1, and an ACM checker calls `GET /approvals/pending`
- **THEN** the case appears in the ACM checker's queue and does not appear in a ZCM checker's queue

#### Scenario: Case moves to the next checker once a level completes
- **WHEN** the ACM approves a case at level 1 and the case advances to level 2 (ZCM)
- **THEN** the case now appears in the ZCM checker's queue and no longer appears in any ACM checker's queue

#### Scenario: Non-checker rejected
- **WHEN** a caller whose role is not `checker` calls `GET /approvals/pending`
- **THEN** the response is 403

### Requirement: Decision endpoints share one ordered set of checks
`POST /cases/:id/approve`, `POST /cases/:id/reject`, and `POST /cases/:id/send-back` SHALL each perform these checks in order, stopping at the first failure: the caller is authenticated; the caller's role is `checker`; the case identified by `:id` exists; the case's status is `Pending`; the caller is not the case's creator; the caller has an approval step with status `pending` at the case's current level for their own designation; a `comment` is present when the action requires one.

#### Scenario: Unknown case
- **WHEN** a checker calls any of the three endpoints with a case id that does not exist
- **THEN** the response is 404 with code `NOT_FOUND`

#### Scenario: Case not in Pending status
- **WHEN** a checker calls approve, reject, or send-back on a case whose status is not `Pending` (for example, already `Approved`)
- **THEN** the response is 409 with code `INVALID_STATE`

#### Scenario: Maker who is also a checker cannot approve their own case
- **WHEN** the case's creator, who also holds the `checker` role and has a pending step for the case's current level, calls `POST /cases/:id/approve`
- **THEN** the response is 403 with code `SELF_APPROVAL_NOT_ALLOWED`
- **AND** no approval step changes

#### Scenario: Checker acts out of turn
- **WHEN** a ZCM checker calls an action on a case whose current level is 1 (ACM) and has not yet reached level 2
- **THEN** the response is 403 with code `NOT_YOUR_TURN`

#### Scenario: Checker without any step on the case
- **WHEN** a checker whose designation never appears on the case's route calls an action on it
- **THEN** the response is 403 with code `NOT_YOUR_TURN`

### Requirement: Approving a level
`POST /cases/:id/approve` SHALL mark the caller's own approval step `approved`. For an `AND` level, the level completes only once every step at that level is `approved`. For an `OR` level, the caller's approval immediately completes the level and every other still-`pending` step at that level becomes `skipped`.

#### Scenario: AND level stays pending until everyone approves
- **WHEN** a level has designations ACM and ZCM with approval type `AND`, and the ACM approves
- **THEN** the case stays `Pending` at the same level
- **AND** the ZCM's step is still `pending`

#### Scenario: AND level completes once the last approver approves
- **WHEN** a level has designations ACM and ZCM with approval type `AND`, the ACM has already approved, and the ZCM approves
- **THEN** the level is complete

#### Scenario: OR level completes on the first approval
- **WHEN** a level has designations ACM and ZCM with approval type `OR`, and the ACM approves
- **THEN** the level is complete
- **AND** the ZCM's step for that level becomes `skipped`

### Requirement: Completing a level advances or approves the case
Completing a level that is not the route's last level SHALL advance the case to the next level, setting its steps to `pending` and incrementing `current_level`. Completing the route's last level SHALL set the case's status to `Approved`.

#### Scenario: Completing a non-final level advances the case
- **WHEN** a two-level route's level 1 (ACM) completes
- **THEN** the case stays `Pending`, `current_level` becomes 2, and the level-2 steps become `pending`

#### Scenario: Completing the final level approves the case
- **WHEN** a case's route is `L1 ACM → L2 ZCM`, the ACM has already approved, and the ZCM approves
- **THEN** the case's status becomes `Approved`

### Requirement: Rejecting a case
`POST /cases/:id/reject` SHALL require a non-empty `comment`, set the caller's own step to `rejected` with that comment, set every other still-open step on the case to `skipped`, and set the case's status to `Rejected`.

#### Scenario: Reject without a comment
- **WHEN** a checker calls `POST /cases/:id/reject` with no `comment`
- **THEN** the response is 422

#### Scenario: Reject with a comment ends the case
- **WHEN** a checker calls `POST /cases/:id/reject` with a comment
- **THEN** the case's status becomes `Rejected`
- **AND** every other step that was still `pending` or `waiting` becomes `skipped`

### Requirement: Sending a case back for rework
`POST /cases/:id/send-back` SHALL require a non-empty `comment`, set the caller's own step to `sent_back` with that comment, set every other still-open step on the case to `skipped`, and set the case's status to `Rework`.

#### Scenario: Send back without a comment
- **WHEN** a checker calls `POST /cases/:id/send-back` with no `comment`
- **THEN** the response is 422

#### Scenario: Send back with a comment returns the case to the maker
- **WHEN** a checker calls `POST /cases/:id/send-back` with a comment
- **THEN** the case's status becomes `Rework`
- **AND** the maker can later resubmit it, which re-evaluates the route and starts a new revision at level 1

### Requirement: A step cannot be decided twice
Once an approval step has a decision (`approved`, `rejected`, `sent_back`, or `skipped`), it SHALL NOT be changed by a later call.

#### Scenario: Second decision on an already-decided case is rejected
- **WHEN** a case has already reached `Approved`, `Rejected`, or `Rework`
- **AND** a checker calls approve, reject, or send-back on it again
- **THEN** the response is 409 with code `INVALID_STATE` and no step changes

### Requirement: Concurrent decisions on the same case do not corrupt state
Each decision (approve, reject, send-back) SHALL lock the case's row for the duration of its transaction, so that two decisions submitted at nearly the same moment are applied one after the other rather than concurrently.

#### Scenario: Two simultaneous approvals on an OR level
- **WHEN** an `OR` level has designations ACM and ZCM, and both approve at nearly the same instant
- **THEN** exactly one of the two steps ends up `approved` and the other ends up `skipped`

### Requirement: Every decision is audited
Each approve, reject, or send-back call that passes all its checks SHALL write one audit entry (`CASE_APPROVED`, `CASE_REJECTED`, or `CASE_SENT_BACK` respectively) recording the case's status before and after the call, the level decided, and the comment (if any).

#### Scenario: Audit entry matches the decision
- **WHEN** a checker approves a case's final level, moving it from `Pending` to `Approved`
- **THEN** an audit entry `CASE_APPROVED` is written recording `Pending` as the before status and `Approved` as the after status

### Requirement: Maker is notified on a terminal decision
When a decision sets the case to `Approved`, `Rejected`, or `Rework`, the system SHALL log a notification addressed to the case's creator.

#### Scenario: Notification on final approval
- **WHEN** a case's last level is approved
- **THEN** a notification is logged naming the case id and the creator

#### Scenario: Notification on rejection
- **WHEN** a case is rejected
- **THEN** a notification is logged naming the case id and the creator

#### Scenario: Notification on send-back
- **WHEN** a case is sent back for rework
- **THEN** a notification is logged naming the case id and the creator

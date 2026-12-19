# audit-log Specification

## Purpose

Keeps a permanent, tamper-resistant record of every important action so that who did what and when can always be proven.

## Requirements

### Requirement: Audit entry content
Each audit entry SHALL record the actor, an action code, the entity type and id, optional before and after values, and a timestamp.

#### Scenario: User created
- **WHEN** an admin creates a user
- **THEN** an entry `USER_CREATED` exists with the admin as actor, the new user as entity and the stored values as `after`, with no password data

### Requirement: Written in the same transaction
An audit entry for a state change SHALL be committed or rolled back together with that change.

#### Scenario: Action fails after auditing
- **WHEN** a state-changing operation fails after its audit entry was prepared
- **THEN** neither the change nor the audit entry is stored

### Requirement: Append-only storage
The database SHALL reject any UPDATE or DELETE on audit entries.

#### Scenario: Attempt to edit
- **WHEN** an UPDATE or DELETE statement targets the audit log table
- **THEN** the database raises an error and the row is unchanged

### Requirement: Authentication events are audited
Successful and failed logins SHALL be recorded without storing passwords.

#### Scenario: Failed login
- **WHEN** a login fails with a wrong password
- **THEN** a `LOGIN_FAILED` entry is stored with the attempted email and no password

### Requirement: Read audit entries
Admins SHALL be able to list audit entries, newest first, filtered by entity type and entity id, with pagination.

#### Scenario: Non-admin read
- **WHEN** a maker calls `GET /audit`
- **THEN** the response is 403 with code `FORBIDDEN`

#### Scenario: Entity history
- **WHEN** an admin calls `GET /audit?entity_type=USER&entity_id=<id>`
- **THEN** only entries for that user are returned, newest first

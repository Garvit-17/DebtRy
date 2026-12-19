# users Specification

## Purpose

Lets an administrator create and maintain the people who use ClearX, including their role, approval designation and reporting manager.

## Requirements

### Requirement: Admin-only user management
Only users with role `admin` SHALL be able to list, create, update or deactivate users.

#### Scenario: Non-admin blocked
- **WHEN** a maker or checker calls any `/users` endpoint
- **THEN** the response is 403 with code `FORBIDDEN`

### Requirement: List and filter users
The system SHALL list users with optional filters for role, active status and a text search on name, employee id or email, with pagination.

#### Scenario: Filter by role and status
- **WHEN** an admin calls `GET /users?role=checker&status=active`
- **THEN** only active checkers are returned with a total count and page information

### Requirement: Create user
The system SHALL create a user from first name, last name, employee id, mobile, email, password, role, designation and optional reporting manager.

#### Scenario: Create a maker
- **WHEN** an admin submits valid details with role `maker` and no designation
- **THEN** the response is 201 with the new user and no password data

#### Scenario: Duplicate identifiers
- **WHEN** the employee id or email already belongs to another user
- **THEN** the response is 409 with code `DUPLICATE` naming the field

#### Scenario: Weak password
- **WHEN** the password is shorter than 8 characters or lacks a letter or a number
- **THEN** the response is 400 with code `VALIDATION_ERROR` naming the password field

### Requirement: Designation rules
A user with role `checker` SHALL have a designation from ACM, ZCM, NCM, ED or CEO; users with role `maker` or `admin` SHALL NOT have one.

#### Scenario: Checker without designation
- **WHEN** an admin creates a checker with no designation
- **THEN** the response is 400 with code `VALIDATION_ERROR` naming the designation field

#### Scenario: Maker with designation
- **WHEN** an admin creates a maker with designation ACM
- **THEN** the response is 400 with code `VALIDATION_ERROR`

### Requirement: Reporting manager validity
A reporting manager SHALL be an existing, active user other than the user being created or edited.

#### Scenario: Unknown or inactive manager
- **WHEN** the reporting manager id does not exist or is inactive
- **THEN** the response is 400 with code `VALIDATION_ERROR` naming the reporting manager field

### Requirement: Update and deactivate
The system SHALL allow admins to update user details and to deactivate or reactivate users, and SHALL NOT delete users.

#### Scenario: Deactivate a user
- **WHEN** an admin sets another user to inactive
- **THEN** that user can no longer log in and their record remains

#### Scenario: Admin deactivates self
- **WHEN** an admin tries to deactivate their own account
- **THEN** the response is 409 with code `CANNOT_DEACTIVATE_SELF`

### Requirement: Demo seed data
A repeatable seed command SHALL create one admin, two makers and five checkers (one per designation) with fake data.

#### Scenario: Seed twice
- **WHEN** the seed command runs two times
- **THEN** the user count is unchanged after the second run

### Requirement: Users screens
The client SHALL provide a Users list with filters and a Create user form with field-level validation messages, visible only to admins.

#### Scenario: Checker needs designation in the form
- **WHEN** an admin selects role checker
- **THEN** the designation field becomes required, and for other roles it is hidden

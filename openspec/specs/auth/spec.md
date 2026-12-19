# auth Specification

## Purpose

Lets users prove who they are with email and password, and lets the server enforce what each role may do on every request.

## Requirements

### Requirement: Login with email and password
The system SHALL authenticate a user by email and password through `POST /auth/login` and return a signed token and the user profile.

#### Scenario: Successful login
- **WHEN** an active user posts a correct email and password
- **THEN** the response is 200 with `token` and `user` (id, name, email, role, designation) and no password data

#### Scenario: Wrong password or unknown email
- **WHEN** a client posts an unknown email or a wrong password
- **THEN** the response is 401 with code `INVALID_CREDENTIALS` and an identical message for both cases

#### Scenario: Inactive user
- **WHEN** a deactivated user posts correct credentials
- **THEN** the response is 403 with code `USER_INACTIVE` and no token is issued

#### Scenario: Malformed login body
- **WHEN** the email or password is missing or the email is not a valid address
- **THEN** the response is 400 with code `VALIDATION_ERROR`

### Requirement: Token lifetime and claims
Tokens SHALL expire 8 hours after issue and carry the user id, role and designation.

#### Scenario: Expired token
- **WHEN** a request presents a token older than 8 hours
- **THEN** the response is 401 with code `UNAUTHENTICATED`

### Requirement: Authenticated requests
Every endpoint except `/health` and `POST /auth/login` SHALL require a valid bearer token for a currently active user.

#### Scenario: Missing or invalid token
- **WHEN** a request has no token, a malformed token or a token with a bad signature
- **THEN** the response is 401 with code `UNAUTHENTICATED`

#### Scenario: User deactivated after login
- **WHEN** a user whose account was deactivated presents a previously valid token
- **THEN** the response is 401 with code `UNAUTHENTICATED`

### Requirement: Current user endpoint
The system SHALL return the signed-in user's profile from `GET /me`.

#### Scenario: Fetch own profile
- **WHEN** an authenticated user calls `GET /me`
- **THEN** the response contains their id, name, email, role, designation and reporting manager, and never the password hash

### Requirement: Role-based authorisation
The server SHALL check the caller's role on every protected route and reject callers whose role is not allowed.

#### Scenario: Role not allowed
- **WHEN** a maker calls an admin-only endpoint
- **THEN** the response is 403 with code `FORBIDDEN` and nothing is changed

### Requirement: Password storage
Passwords SHALL be stored only as salted one-way hashes and SHALL never appear in any response or log.

#### Scenario: No password leakage
- **WHEN** any user endpoint returns a user record
- **THEN** the record contains no password or hash field

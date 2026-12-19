# platform Specification

## Purpose

Defines the runnable foundation of ClearX: configuration, health reporting, the API error contract, exact money arithmetic and the client shell that every other capability builds on.

## Requirements

### Requirement: Local database environment
The repository SHALL provide a way to run PostgreSQL 16 locally, via Docker Compose with a named volume or via a locally installed PostgreSQL addressed by `DATABASE_URL`.

#### Scenario: Start database with Docker
- **WHEN** a developer runs `docker compose up -d` from the repository root
- **THEN** a PostgreSQL 16 container starts and its data persists across container restarts

#### Scenario: Use a local PostgreSQL without Docker
- **WHEN** a developer follows the README Homebrew instructions and sets `DATABASE_URL`
- **THEN** the API connects to that database with no code changes

### Requirement: Environment-only configuration
The server SHALL read all configuration from environment variables and SHALL refuse to start when `DATABASE_URL` or `JWT_SECRET` is missing.

#### Scenario: Missing required variable
- **WHEN** the server starts without `JWT_SECRET`
- **THEN** it exits with a non-zero code and a message naming the missing variable

#### Scenario: Defaults for optional variables
- **WHEN** `PORT` and `UPLOAD_DIR` are not set
- **THEN** the server uses port 4000 and the `uploads` folder under the server directory

### Requirement: Health endpoint
The system SHALL expose `GET /health` that reports API and database status without authentication.

#### Scenario: Database reachable
- **WHEN** a client calls `GET /health` and the database answers a query
- **THEN** the response is 200 with `{"status":"ok","db":"up"}`

#### Scenario: Database unreachable
- **WHEN** a client calls `GET /health` and the database query fails
- **THEN** the response is 503 with `{"status":"degraded","db":"down"}`

### Requirement: Standard error contract
Every API error response SHALL have the shape `{"error":{"code","message","details"}}` with an appropriate HTTP status, and SHALL NOT expose stack traces or internal messages.

#### Scenario: Unknown route
- **WHEN** a client requests a path that does not exist
- **THEN** the response is 404 with error code `NOT_FOUND`

#### Scenario: Unexpected failure
- **WHEN** a handler throws an unexpected error
- **THEN** the response is 500 with code `INTERNAL_ERROR` and a generic message, and the detail is logged on the server only

#### Scenario: Invalid JSON body
- **WHEN** a client sends malformed JSON
- **THEN** the response is 400 with code `VALIDATION_ERROR`

### Requirement: Exact money arithmetic
The system SHALL represent money in code as integer paise and SHALL convert from and to rupee decimal strings without floating-point error.

#### Scenario: Rupees to paise
- **WHEN** `toPaise("1234.50")` is evaluated
- **THEN** the result is the integer 123450

#### Scenario: Classic float trap
- **WHEN** `addPaise(toPaise("0.10"), toPaise("0.20"))` is converted back with `fromPaise`
- **THEN** the result is exactly `"0.30"`

#### Scenario: Invalid money input
- **WHEN** `toPaise` receives a value with more than two decimal places, a negative sign, or non-numeric text
- **THEN** it throws a validation error

#### Scenario: Percentage calculation
- **WHEN** `pct(2000000, 10000000)` is evaluated for a part and whole in paise
- **THEN** the result is `20` rounded to two decimals, and `pct(x, 0)` returns `0`

### Requirement: Client application shell
The client SHALL provide a layout with a sidebar linking to Policy setup, Case management, Settlement ledger, Users and Data management, each opening a placeholder page.

#### Scenario: Navigate between sections
- **WHEN** a user clicks a sidebar item
- **THEN** the route changes and the matching placeholder page is shown with the item highlighted

#### Scenario: Unknown client route
- **WHEN** a user opens a URL that matches no page
- **THEN** a "Page not found" screen with a link to the home page is shown

### Requirement: Developer quality tooling
The repository SHALL provide commands to run the server and client in development, lint and format the code, and run server tests.

#### Scenario: Run server tests
- **WHEN** a developer runs `npm test` in `/server`
- **THEN** Vitest runs and the money helper and health/error tests pass

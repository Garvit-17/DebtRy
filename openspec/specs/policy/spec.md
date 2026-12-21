# policy Specification

## Purpose

Lets an admin define and version the settlement approval policy that the rule engine runs, and preview the route a draft policy would produce before saving it.

## Requirements

### Requirement: Admin-only policy management
Only users with role `admin` SHALL be able to save a policy, read the active policy, read version history, or preview a route.

#### Scenario: Non-admin blocked
- **WHEN** a maker or checker calls any `/policy` endpoint
- **THEN** the response is 403 with code `FORBIDDEN`

### Requirement: Policy JSON validation
`PUT /policy` SHALL validate `rules_json` and reject it with field-level errors if any rule has an unknown `component`, an unknown condition `field` or `op`, a level with an unknown `designations` entry or an empty `designations` array, or a level number less than 1.

#### Scenario: Unknown designation rejected
- **WHEN** an admin submits a rule whose `then` lists designation `XYZ`
- **THEN** the response is 400 with code `VALIDATION_ERROR` and a field-level error naming the invalid designation

#### Scenario: Empty designations rejected
- **WHEN** a level's `designations` array is empty
- **THEN** the response is 400 with code `VALIDATION_ERROR` naming that level

#### Scenario: Level number below 1 rejected
- **WHEN** a level has `level: 0`
- **THEN** the response is 400 with code `VALIDATION_ERROR` naming that level

### Requirement: Saving a policy creates a new version
`PUT /policy` SHALL, in one transaction, insert a new policy row with `version` one greater than the previous highest version and `is_active = true`, and set the previously active row's `is_active` to `false`; policy rows are never updated or deleted in place.

#### Scenario: Saving twice yields two versions
- **WHEN** an admin saves a valid policy, then saves another valid policy
- **THEN** there are two policy rows, versions 1 and 2, and only version 2 is active

#### Scenario: A rejected save changes nothing
- **WHEN** an admin submits an invalid `rules_json`
- **THEN** no new policy row is created and the previously active version, if any, is unchanged

### Requirement: Reading the active policy and its history
`GET /policy` SHALL return the currently active policy (404 if none has ever been saved); `GET /policy/versions` SHALL list every saved version, newest first, with its version number, `is_active` flag, creator and timestamp.

#### Scenario: No policy saved yet
- **WHEN** an admin calls `GET /policy` before any policy has been saved
- **THEN** the response is 404 with code `NOT_FOUND`

#### Scenario: History after two saves
- **WHEN** an admin calls `GET /policy/versions` after saving two policies
- **THEN** both versions are listed, newest first, with only the second marked active

### Requirement: Policy preview without saving
`POST /policy/preview` SHALL accept a candidate `rules_json` and a sample set of facts (`principal_outstanding`, `interest_due`, `fees_due`, `principal_waiver`, `interest_waiver`, `charges_waiver`, `current_dpd`, `is_npa`), run the rule engine against them, and return the computed route — without creating or changing any policy row.

#### Scenario: Preview does not persist
- **WHEN** an admin calls `POST /policy/preview` with a candidate policy and sample facts
- **THEN** the response shows the computed route and no new policy row exists afterward

#### Scenario: Preview rejects the same way as save
- **WHEN** the candidate `rules_json` fails the same validation `PUT /policy` would apply
- **THEN** the response is 400 with code `VALIDATION_ERROR` and the same field-level errors

### Requirement: Sample policy
The system SHALL provide the prototype's example policy as a ready-to-load starting point, without saving it until the admin explicitly saves.

#### Scenario: Load sample policy
- **WHEN** an admin requests the sample policy
- **THEN** a valid `rules_json` matching the documented example is returned, and no policy row is created or changed

### Requirement: Policy setup screen
The client SHALL provide a Policy setup page with a structured rule editor (component, condition rows with field/operator/value and add/remove, "then" and "else" level editors with a designation multi-select and an AND/OR toggle per level), a free-text policy notes field stored as `source_text`, a Save action that reports the new version number, a version history view, and a test panel that calls the preview endpoint and renders the resulting route as ordered level chips.

#### Scenario: Save shows the new version
- **WHEN** an admin edits the rules and clicks Save
- **THEN** the screen confirms the save and shows the new version number

#### Scenario: Test panel shows the route
- **WHEN** an admin enters sample waiver amounts in the test panel
- **THEN** the panel shows the computed route as level chips (for example "L1: ACM" then "L2: ZCM") without saving anything

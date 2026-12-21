# Proposal

## Why

Case creation (the next change) needs a deterministic way to turn a settlement's waiver amounts into an approval route (who must approve, in what order). Per the build guide, this is "the most important change" in the MVP: the engine's correctness is what every later approval-flow change depends on, and it must be a pure, heavily-tested function before any case ever calls it.

## What Changes

- Add a `policy` capability: admins author approval rules as structured JSON (not free text, unlike the prototype — see design.md), save them, and each save creates a new immutable, versioned, active policy row; previous versions stay readable as history.
- Add a `rule-engine` capability: a pure function `evaluatePolicy(rulesJson, facts)` that evaluates every rule whose component has a waiver greater than zero, merges the matched rules' levels by level number (union designations, AND wins over OR, renumber without gaps, drop a designation repeated at a higher level), and returns the resulting approval route plus which rules matched. No database or network access inside the engine.
- Add `PUT /policy` (admin): Zod-validates `rules_json`, then in one transaction creates a new row with `version = previous + 1`, `is_active = true`, and deactivates the previous active row.
- Add `GET /policy` (active policy) and `GET /policy/versions` (history).
- Add `POST /policy/preview`: runs the engine against a posted `rules_json` and a sample set of facts, returning the computed route without saving anything — used by the client's "test your policy" panel.
- Add a way to load the prototype's example policy as a starting point ("Load sample policy").
- Add a **Policy setup** client page (replacing the current placeholder): a structured rule editor (component, conditions, then/else level editors with designation multi-select and AND/OR), save with version feedback, version history, and a test panel that calls `/policy/preview` and renders the route as level chips.

## Capabilities

### New Capabilities
- `policy`: the versioned, admin-managed approval policy — its JSON shape, storage, versioning and API.
- `rule-engine`: the pure function that evaluates a policy's rules against a settlement's facts and produces an approval route.

### Modified Capabilities
None — this change only adds new capabilities; it does not change the behavior of any existing one. (`settlement-case` consumption of the engine and route is the next change, `case-creation`.)

## Impact

- New Prisma model `Policy` (`policies` table, versioned, `is_active`) and its migration.
- New `server/src/modules/policy/` module (`routes.js`, `schema.js`, `service.js`) for the CRUD/versioning/preview endpoints.
- New `server/src/modules/rule-engine/` module (pure `evaluatePolicy`, no DB) with the 12-row test matrix from the build guide as its primary test file, written before the implementation.
- New client page replacing `client/src/pages/Placeholder.jsx` at `/policy` (already reserved as a real nav item in `client/src/routes.js`, currently unmarked `real`).
- `openspec/project.md` conventions (service/transaction/audit pattern) are followed as-is; no changes needed there.

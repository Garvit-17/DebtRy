# Tasks

## 1. Rule-engine schema and test matrix (tests first)

- [x] 1.1 Implement `rule-engine/schema.js`'s `rulesJsonSchema` (Zod, per design.md decision 2) and write unit tests for it: unknown `component`, unknown condition `field`/`op`, unknown designation, empty `designations`, `level < 1` are all rejected with field-level errors; a valid policy (the sample from mvp-build-guide.md 4.1) passes; verify tests pass
- [x] 1.2 Write `rule-engine/engine.test.js` with the 12-row test matrix from mvp-build-guide.md, one `it` per row, using the concrete policies/facts from specs/rule-engine/spec.md's scenarios (`evaluatePolicy` does not exist yet); confirm every test fails
- [x] 1.3 Implement `rule-engine/engine.js`'s `evaluatePolicy(rulesJson, facts)` per design.md decision 3 (derive `_pct`/`total_*` facts, evaluate `all`/`any` conditions, collect levels per matched rule, merge by level number, dedupe designations keeping the lowest level, renumber); verify all 12 matrix tests pass and the function has no imports from `prisma`/`db`/`lib/db.js`

## 2. Policy data model and migration

- [x] 2.1 Add the `Policy` model to `prisma/schema.prisma` per design.md decision 7, create the migration and apply it to the local database; verify `prisma validate` passes and the `policies` table exists in Postgres

## 3. Policy service (tests first)

- [x] 3.1 Write `policy/policy.test.js` tests for `savePolicy`: saving twice yields versions 1 and 2 with only version 2 active; an invalid `rules_json` creates no new row and leaves the previous active version unchanged; a `POLICY_SAVED` audit entry is written in the same transaction; confirm they fail
- [x] 3.2 Implement `savePolicy(db, actor, { rulesJson, sourceText })` per design.md decision 4; verify tests pass
- [x] 3.3 Write and verify tests for `getActivePolicy` (404-shaped result when none saved) and `listPolicyVersions` (newest first, correct `isActive` flags)
- [x] 3.4 Write and verify tests for `previewPolicy(rulesJson, sampleFacts)`: returns the engine's computed route; rejects the same way `savePolicy` would on invalid `rules_json`; never creates a policy row
- [x] 3.5 Add `policy/sample.js`'s `SAMPLE_POLICY` constant (the architecture.md 4.3 example) and a `getSamplePolicy()` accessor; write and verify a test that it parses against `rulesJsonSchema`

## 4. Policy routes and API verification

- [x] 4.1 Implement `policy/routes.js`: `PUT /policy`, `GET /policy`, `GET /policy/versions`, `POST /policy/preview`, `GET /policy/sample`, all admin-only (mirroring `uploadsRouter`'s role guard); mount at `/policy` in `app.js`; write and verify a supertest covering the 403 for non-admin on each route
- [x] 4.2 Verify end-to-end against the real local Postgres instance: start the server, log in as admin, save a policy (expect version 1), save again (expect version 2, only it active), call `GET /policy/versions`, call `POST /policy/preview` with sample facts from the test matrix and confirm the returned route matches, and confirm an invalid payload returns 400 with code `VALIDATION_ERROR` and field errors

## 5. Client: Policy setup page

- [x] 5.1 Build `client/src/pages/PolicySetup.jsx` per design.md decision 8 (rule list editor: component dropdown, condition rows with field/op/value and add/remove, then/else level editors with designation multi-select and AND/OR toggle; a free-text policy notes field bound to `source_text`; Save button; version history list; test panel calling `/policy/preview`)
- [x] 5.2 Wire it into `App.jsx` at the `/policy` route (replacing `Placeholder`) and mark the `/policy` nav item `real: true` in `client/src/routes.js`
- [x] 5.3 Verify in the browser: load the sample policy, edit a rule, save (see the new version number), reload and see version history, enter sample waiver amounts in the test panel and see the computed route rendered as level chips

## 6. Documentation and final checks

- [x] 6.1 Update README with the policy endpoints and how to use the Policy setup screen, then run `npm test`, `npm run lint`, `npm run build -w client` and `openspec validate policy-and-rule-engine --strict`

## Workflow follow-up

- Archive the change after the checks pass, then ask the user before committing.

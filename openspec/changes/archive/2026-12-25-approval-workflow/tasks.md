# Tasks

## 1. Level resolution and fakeDb row-lock support

- [x] 1.1 Implement `resolveApprove(steps, currentLevel)` and a sibling "skip everything open" resolver for reject/send-back in `server/src/modules/approvals/service.js` (or a small helper file in that module); unit-test AND level (stays incomplete until all approve, completes once the last one does), OR level (completes on first approval, others become `skipped`), and the skip-everything-open behavior.
- [x] 1.2 Add a `lockCase(tx, caseId)` helper that issues `SELECT id FROM settlement_cases WHERE id = <caseId> FOR UPDATE` via `tx.$queryRaw`; extend `server/test/fakeDb.js`'s `$queryRaw` to recognize a `FOR UPDATE` query and return `[]` as a documented no-op; verify existing `cases` tests and a new fakeDb unit check both still pass.

## 2. Pending queue and decision service

- [x] 2.1 Implement `listPending(db, caller)` in `server/src/modules/approvals/service.js`: cases with status `Pending`, a current-revision approval step at the caller's designation with status `pending` at the case's `current_level`, newest first; unit-test the ACM/ZCM visibility-handoff scenario (case appears for ACM at level 1, moves to ZCM-only visibility once level 1 completes).
- [x] 2.2 Implement `decideCase(db, actor, caseId, action, comment)` performing the ordered checks from `specs/approvals/spec.md` (case exists → status `Pending` → not creator → caller has a pending step at the current level for their designation → comment required for reject/send-back) inside a transaction that calls `lockCase` first and re-reads the case and current-revision steps after the lock; unit-test each check's failure (404, `409 INVALID_STATE`, `403 SELF_APPROVAL_NOT_ALLOWED`, `403 NOT_YOUR_TURN`, `422` missing comment) in isolation.
- [x] 2.3 Wire `decideCase`'s approve path to `resolveApprove` and `assertTransition` (AND/OR level completion, level advance, final approval); unit-test: AND level partial approval keeps `Pending` at the same level; OR level approval completes the level and skips the sibling step; completing a non-final level advances `current_level` and sets the next level's rows to `pending`; completing the final level sets the case `Approved`.
- [x] 2.4 Wire `decideCase`'s reject and send-back paths (skip every other open step, set case status via `assertTransition`); unit-test both end states and that a second decision call on an already-decided case returns `409 INVALID_STATE` with no further step changes.
- [x] 2.5 Write the `CASE_APPROVED` / `CASE_REJECTED` / `CASE_SENT_BACK` audit entry (before/after status, level, comment) inside the same transaction as the decision; unit-test the audit row's shape for each of the three actions.
- [x] 2.6 Add `notifyMaker(creator, caseId, event)` (console log only) and call it when a decision results in `Approved`, `Rejected`, or `Rework`; unit-test (spy on console output or an injectable logger) that it fires for all three terminal outcomes and not for a non-final approve.
- [x] 2.7 Unit-test the "two simultaneous decisions" scenario from the build guide (fire two `decideCase` calls on the same OR-level case without awaiting between them) and assert the outcome invariant: exactly one step `approved`, the rest `skipped`, case state consistent — per design.md's documented fakeDb concurrency limitation, this proves decision-outcome correctness, not real lock contention.

## 3. Routes

- [x] 3.1 Create `server/src/modules/approvals/routes.js` exporting `approvalsRouter({ db, config })`: `GET /approvals/pending` (role `checker`), `POST /cases/:id/approve` `{comment?}`, `POST /cases/:id/reject` `{comment}`, `POST /cases/:id/send-back` `{comment}` (role `checker` on all three); mount it in `server/src/app.js` the same way `meRouter` is mounted (no path prefix). Add a Zod schema for the comment-required bodies in `server/src/modules/approvals/schema.js`.
- [x] 3.2 Add `server/src/modules/approvals/routes.test.js` (supertest): role-check matrix across all four endpoints, a full happy-path two-level approval (ACM then ZCM) reaching `Approved`, a reject with and without a comment, a send-back with and without a comment, and the self-approval and out-of-turn 403s. Verify by running `npx vitest run src/modules/approvals/` (all green) and then the full suite `npm test -w server` (no regressions).

## 4. Client: Approval panel

- [x] 4.1 Build `client/src/pages/ApprovalPanel.jsx`: case cards for the caller's pending queue (case id, loan id, customer name, waiver split with percentages, collateral value vs. outstanding, documents, approval-route timeline) with Approve / Send back / Reject buttons; the latter two open a dialog requiring a comment before submitting. Wire to `GET /approvals/pending` and the three decision endpoints.
- [x] 4.2 Add a route for it (`/approvals`) in `client/src/routes.js` and `App.jsx`, visible to `checker` (and `admin`, read-only via the existing case-detail page) — replacing any placeholder.
- [x] 4.3 Verify in-browser via the dev servers, with two logins (one ACM checker, one ZCM checker, from seed data): approve a two-level case end-to-end to `Approved`, confirm the queue handoff between the two checkers, and confirm a reject and a send-back each surface a required-comment dialog and update the case detail page's audit history.

## Workflow follow-up

- Archive the change after the checks pass, then ask the user before committing.

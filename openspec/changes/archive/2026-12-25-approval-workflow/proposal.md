# Proposal

## Why

A settlement case created by a maker (`case-creation`) is priced and routed to an approval route, but nothing can act on it: there is no way for a checker to see cases waiting for their decision, and no way to approve, reject, or send one back. Without this, every case created stays stuck in `Pending` forever.

## What Changes

- Add `GET /approvals/pending`: cases with a `pending` approval step for the calling checker's designation, newest first.
- Add `POST /cases/:id/approve {comment?}`, `POST /cases/:id/reject {comment}`, `POST /cases/:id/send-back {comment}`, each enforcing, in order: authenticated → role is `checker` → case exists → case status is `Pending` → caller is not the case's creator (`403 SELF_APPROVAL_NOT_ALLOWED`) → caller has a `pending` step at the case's current level for their designation (`403 NOT_YOUR_TURN`) → a comment is present when required (`422`).
- Approve: completes the caller's step; for an `AND` level, the level completes only once every row at that level is `approved`; for an `OR` level, the first `approved` row completes the level and the level's other rows become `skipped`. Completing the final level sets the case to `Approved`; completing a non-final level advances `current_level` and sets the next level's rows to `pending`.
- Reject and send-back both require a `comment`, decide only the caller's own row, and set every other still-open row at the case's current level to `skipped`; reject sets the case to `Rejected` (terminal); send-back sets it to `Rework` (the maker can later resubmit via the existing `PUT /cases/:id`).
- Concurrency: an approve/reject/send-back decision locks the case row (`SELECT ... FOR UPDATE`) inside its transaction, so two simultaneous decisions on the same case cannot race.
- Every decision writes an audit row (`CASE_APPROVED`, `CASE_REJECTED`, or `CASE_SENT_BACK`) with the case's before/after status, the level decided, and the comment.
- A case reaching a terminal-for-this-stage outcome (final approve, reject, or send-back) logs a console notification to the maker who created it.
- Add a client **Approval panel** (`/approvals`, checker-visible): a list of pending cases (case id, loan id, customer, waiver summary, current level) that opens a case detail view with the waiver split, payment plan, documents, and approval-route timeline, plus Approve / Send back / Reject actions (send-back and reject open a dialog requiring a comment).

## Capabilities

### New Capabilities
- `approvals`: the checker-facing decision workflow for a settlement case already in `Pending` — who may decide, in what order checks run, how AND/OR levels resolve, and what each decision writes.

### Modified Capabilities
(none — `cases`'s existing status-transition and approval-step requirements already describe the level/AND/OR mechanics this change implements against; this change adds the endpoints and checker-facing behavior that exercise them, not new case-lifecycle requirements)

## Impact

- New module `server/src/modules/approvals/{routes,service,schema,*.test}.js`, mounted in `server/src/app.js`.
- Reuses the existing `cases` module's `assertTransition` (`statusMachine.js`) and the `settlementCase`/`approvalStep` Prisma models and audit helper — no schema migration needed.
- New client page `client/src/pages/ApprovalPanel.jsx`, wired into `client/src/routes.js` and `App.jsx` as `/approvals` (checker-visible, replacing any placeholder).
- `server/test/fakeDb.js` needs a row-lock no-op (fakeDb has no real transactions/locking) so the same service code runs against both fakeDb and Postgres.

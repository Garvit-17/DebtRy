# Design

## Context

`case-creation` (archived) already built `settlement_cases`, `approval_steps`, the `assertTransition(from, action)` status machine (`server/src/modules/cases/statusMachine.js`), and the audit helper. The status machine already defines every transition this change needs: `Pending + level_approved_more_levels → Pending`, `Pending + level_approved_final → Approved`, `Pending + reject → Rejected`, `Pending + send_back → Rework` — nothing in `statusMachine.js` needs to change. This change only adds the endpoints and the level/AND-OR resolution logic that decide *which* of those actions applies and update `approval_steps` accordingly. See `proposal.md` for why.

## Goals / Non-Goals

**Goals:**
- Implement `GET /approvals/pending` and the three decision endpoints with the exact check order from `docs/mvp-build-guide.md` 4.3/Change 6.
- Resolve AND/OR level completion and reject/send-back's "skip everything else open" rule against the `approval_steps` rows written by `case-creation`.
- Guard against two simultaneous decisions on the same case corrupting state.

**Non-Goals:**
- The notifier/`notifications_log` table (Change 7, `customer-response-ledger`) — this change only needs a console-logged notification, not a persisted log.
- Anything after `Approved` (share with customer, consent, ledger) — Change 7.
- Changing `statusMachine.js`'s transition table — it already covers every move this change needs.

## Decisions

**New module, not folded into `cases`.** `server/src/modules/approvals/{routes,service,schema,*.test}.js`, mounted in `app.js` the same way `meRouter` is: `app.use(approvalsRouter({ db, config }))` with no path prefix, since its routes span two URL namespaces (`/approvals/pending` and `/cases/:id/approve|reject|send-back`). Alternative considered: add the three decision routes directly to `cases/routes.js`. Rejected — `cases` is already the maker-facing creation/listing module; checker decisions are a distinct actor and a distinct set of rules (who may call, in what order, what gets written), and the build guide itself gives this a separate capability (`approvals`). The service imports and reuses `cases`'s `assertTransition`, `AppError` helpers, and the `audit` helper directly; it does not duplicate them.

**One service function per endpoint, sharing a common decision core.** `listPending(db, caller)` for the queue; `decideCase(db, actor, caseId, action, comment)` for approve/reject/send-back, where `action` is `'approve' | 'reject' | 'send_back'`. All three routes call `decideCase` with their action; the route layer only maps `action` to the right HTTP semantics (comment required for reject/send-back, not for approve).

**Ordered checks happen inside the transaction, after the row lock, against freshly-read data.** `decideCase` locks the case row first (see below), then re-reads the case and its current-revision approval steps from inside the transaction before running the check order from the spec (case exists → status `Pending` → not creator → caller has a `pending` step at the current level for their designation → comment present when required). Checking against data read *after* the lock, not before, is what makes the lock meaningful: a check made from a pre-lock read could pass against stale state.

**Level resolution is a pure function over the current-revision steps.** `resolveApprove(steps, currentLevel)` takes the case's current-revision approval steps and the level being decided, marks the caller's own row `approved`, and returns whether the level is now complete: for `approval_type = 'AND'`, complete only when every row at that level is `approved`; for `'OR'`, complete as soon as one row is, and every other still-`pending` row at that level becomes `skipped` (never later levels — they are still `waiting` and untouched). Reject/send-back use a sibling function that marks the caller's row and sets every other row with status `pending` or `waiting` (not yet decided, at any level) to `skipped` — once a case is rejected or sent back, nothing else on it can still be acted on.

**Advancing the case reuses `assertTransition`, with the action chosen by the caller's code, not inferred from level completion alone.** After resolving the level, the service picks the status-machine action: `reject` → `'reject'`; `send_back` → `'send_back'`; `approve` with the level incomplete → no case-status change (stays `Pending`, same `current_level`); `approve` with the level complete and more levels remaining → `'level_approved_more_levels'` (increment `current_level`, set the next level's rows from `waiting` to `pending`); `approve` with the level complete and no levels remaining → `'level_approved_final'`. `assertTransition(case.status, action)` is still called for the latter three, both for defense-in-depth and so the 409 `INVALID_STATE` path (a case decided twice) goes through the same single source of truth as everywhere else.

**Row locking: real `SELECT ... FOR UPDATE` in Postgres, a documented no-op in fakeDb.** A small helper, `lockCase(tx, caseId)`, issues `` tx.$queryRaw`SELECT id FROM settlement_cases WHERE id = ${caseId} FOR UPDATE` `` before the case is re-read. `fakeDb.$queryRaw` is extended to recognize this query shape (by the presence of `FOR UPDATE` in the joined SQL) and return `[]` without side effects — fakeDb has no real concurrent transactions (`$transaction` already runs its callback to completion before returning), so there is nothing to lock; the call exists so the same service code path runs unmodified against both backends. This mirrors the project's existing approach to backend-specific limitations in fakeDb (documented in `case-creation`'s design.md for money rounding and the partial-unique-index invariant).

**Notification is a plain `console.log`, not a new table.** `notifyMaker(creator, caseId, event)` prints a line (e.g. `[notify] STL-00001 final-approved → maker <id>`) and returns nothing persisted. Change 7 introduces the real `notifier.send(...)` + `notifications_log` table; this change does not anticipate that shape to avoid building a persistence layer for something not yet speced.

**Client:** a new `ApprovalPanel.jsx` page at `/approvals`, listed in the nav for `checker` (and `admin`, read-only via the existing case-detail page, for consistency with how `cases` is role-gated) — mirrors `CaseList.jsx`'s table-plus-detail-drawer shape already established, but its own page since the queue content (designation-scoped, no status filter) and actions (Approve/Send back/Reject) differ enough from `CaseList`/`CreateCase` to not share a component.

## Risks / Trade-offs

- **fakeDb cannot exercise a genuine race.** Its `$transaction` runs synchronously to completion with no interleaving, so a unit test that fires two `decideCase` calls "simultaneously" (e.g. via `Promise.all`) will in practice run them one after another in the order the fake's event loop happens to schedule them — it proves the *logic* (one `approved` + rest `skipped` on an OR level, no double-decision) is correct, not that the lock prevents a real race. The lock itself is only meaningfully tested by manual/real-Postgres verification (same pattern used for `case-creation`'s partial-unique-index verification). → Mitigation: the automated test asserts the *outcome* invariant (exactly one approved, others skipped, no corruption) regardless of ordering, which is what the build guide's scenario actually asks for; the row lock is verified by design review and, if needed, a manual two-terminal `curl` check during implementation, not by an automated concurrency test.
- **`decideCase` re-reading case + steps inside the transaction adds one extra round trip per decision.** Negligible at MVP scale (single admin-managed Postgres, no high-concurrency approval traffic expected); not worth optimizing away.

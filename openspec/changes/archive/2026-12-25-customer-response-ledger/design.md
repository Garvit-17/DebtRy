# Design

## Context

An `Approved` case has no path forward today: `assertTransition` in `server/src/modules/cases/statusMachine.js` already defines `share_with_customer` (Approved→Consent), `customer_accept` (Consent→Accepted), and `customer_reject` (Consent→CustRejected) — these were added when the status machine was built but have no service or route behind them yet. Nothing exists for the settlement ledger: no Prisma models, no `notifications_log`, no `notifier` helper. See proposal.md for the business motivation.

## Goals / Non-Goals

**Goals:**
- Wire the three already-defined status-machine transitions above to real endpoints, plus the one missing transition (`Accepted` → `InLedger`).
- Create the ledger and payment data model and the spill-over/overpayment/closing logic in `server/src/modules/ledger/`.
- Give the system one reusable `notifier.send()` so this change and future ones (real SMS/email, Change 8's demo) log notifications the same way.

**Non-Goals:**
- Real SMS/email delivery — the notifier only logs to the console and `notifications_log`, as it does for approvals today.
- A UI or endpoint for creating a `manual`-source ledger entry (the `source` enum includes it per architecture.md 6.5 for future use, but nothing in this change creates one).
- Scheduling the due-reminders job — this change ships the script; cron/scheduling is out of scope for local MVP.

## Decisions

**Module layout.** Two new server modules, `server/src/modules/customer-response/{routes,service,schema,*.test}.js` and `server/src/modules/ledger/{routes,service,schema,*.test}.js`, plus a new shared `server/src/lib/notifier.js` (alongside `lib/audit.js`, `lib/money.js`) since every module that sends a notification needs it, not just these two.

**Reusing `assertTransition`.** `customer-response`'s service calls the existing `share_with_customer`, `customer_accept`, and `customer_reject` transitions unchanged, and adds exactly one new row to the `TRANSITIONS` table in `cases/statusMachine.js`: `{ from: 'Accepted', action: 'move_to_ledger', to: 'InLedger' }`. The `cases` capability's requirement ("a single function that checks legal transitions") already covers this addition — no change to that spec.

**Accepted is never persisted as a resting status.** The build guide (4.3) says acceptance moves the case to `Accepted` "then immediately" `InLedger`, in the same transaction as ledger creation. The service calls `assertTransition(caseRow.status, 'customer_accept')` and then `assertTransition('Accepted', 'move_to_ledger')` to validate both moves are legal, but writes the case row directly to `InLedger` — `Accepted` is never written to the database. The one audit entry for this call records `Consent` as `before` and `InLedger` as `after`, matching the spec's scenario.

**Route mounting.** `customerResponseRouter` is mounted in `app.js` with no path prefix, exactly like `approvalsRouter` — it serves `/cases/:id/share` and `/cases/:id/customer-response`, which overlap `casesRouter`'s `/cases` prefix. Per approval-workflow's design.md, a blanket `router.use(authenticate(...))` on a router that is mounted (or shares a prefix) with other unmatched-route traffic incorrectly returns 401 instead of letting it fall through to the 404 handler — this bit `approvalsRouter` once already. `customerResponseRouter` applies `authenticate` and `requireRole('maker')` per-route, the same fix. `ledgerRouter` is the only router mounted at `/ledger`, so `router.use(authenticate(...))` there is safe and matches `casesRouter`'s own pattern.

**Ledger data model.** Four new Prisma models, matching architecture.md 6.5 with one deliberate deviation:
- `LedgerEntry` (`case_id` nullable per 6.5, `loan_id`, `source` enum `approval`/`manual`, `settlement_amount`). No stored `status` column: 4.5 says ledger status (`Not started`/`Partly paid`/`Fully paid`/`Overdue`) "is computed on read, not stored" — a stored column would risk drifting from the instalments it's derived from, so the service computes it from the instalment rows every time instead of keeping architecture.md's column literally.
- `LedgerInstalment` (`instalment_no`, `due_date`, `amount`, `paid_amount`, `status` unpaid/partly_paid/paid).
- `Payment` (`payment_date`, `amount`, `applied_to_instalment`, `mode`, `reference_no`, `remarks`, `recorded_by`). `applied_to_instalment` is a single FK per architecture.md's column list, which means a spill-over payment (one user-submitted payment covering more than one instalment) is persisted as **one `Payment` row per instalment it touches**, all sharing the same `payment_date`/`mode`/`reference_no`/`remarks`/`recorded_by` and summing to the amount the maker entered. This keeps the schema's single-FK shape instead of adding a join table.
- `NotificationLog` → `notifications_log` (`channel`, `recipient`, `template`, `vars` jsonb, `created_at`). `channel` is a plain string (not an enum) since the MVP only ever uses `"console"` today but the shape should not need a migration when a real channel is added later.

**Payment application algorithm.** Oldest-unpaid-instalment-first: walk `ledger_instalments` ordered by `instalment_no` where `status != 'paid'`; for each, apply `min(remaining_payment, instalment.amount - instalment.paid_amount)`, update `paid_amount` and `status`, write one `Payment` row for that slice, and continue with what's left of the payment. If the amount remaining after the last unpaid instalment is still > 0, the whole call fails `422 OVERPAYMENT` before any writes commit (computed against a freshly-read snapshot inside the transaction, mirroring `approvals`' lock-then-read pattern — no concurrent-payment row-lock test is required here since 4.5 doesn't ask for one, but the same transaction gives us atomicity for free).

**`notifier.send(tx, { channel, to, template, vars })`.** Takes the transaction client, like `lib/audit.js`'s `audit(tx, {...})`, so a notification's log row commits or rolls back with the state change that triggered it. Writes one `notifications_log` row and `console.log`s the same fields. Reuses `maskMobile`-shaped masking (duplicated from `modules/loans/service.js`'s private helper into the `customer-response` service, since the existing one is a module-private, unexported function — not worth promoting to a shared lib for one more caller).

**Due-reminders job.** `server/scripts/due-reminders.js`, following `scripts/generate-sample-data.js`'s standalone-script convention: imports `getPrisma()` from `lib/db.js`, queries unpaid instalments with `due_date` in the next 3 days, and calls `notifier.send` for each (outside of any request transaction — it's a cron-style batch job, run via `npm run job:due-reminders`, not an HTTP endpoint).

**Client.** `CaseDetail.jsx` gains two actions, gated by the case's current status and the caller's role: "Share with customer" (status `Approved`, creator only) and "Record customer response" (status `Consent`, creator only) — the latter opens a dialog with an accept/reject choice and a note field (required for reject, following the same required-comment `Modal` pattern `ApprovalPanel.jsx` already uses for reject/send-back). Two new pages, `client/src/pages/LedgerList.jsx` (filters + search + table, following `CaseList.jsx`'s shape) and `client/src/pages/LedgerDetail.jsx` (entry summary, instalment table, payment history, a "Record payment" dialog), replace the `/ledger` placeholder in `routes.js` (`real: true`) and are wired into `App.jsx` the same way `/cases` and `/approvals` are. Per 4.7 ("admin: read-only everywhere else"), the ledger nav item adds `admin` to its `roles` alongside `maker`; the client hides the "Record payment" button for a non-maker caller, and the server's `requireRole('maker')` on `POST /ledger/:id/payments` is the actual enforcement.

## Risks / Trade-offs

- **Computed-on-read `Overdue` status costs a query-time comparison against "today" for every list/detail call.** Accepted: the ledger is small in the MVP (one entry per case) and this avoids a background job to keep a stored status in sync.
- **One payment splitting into several `Payment` rows** makes "total paid" a sum across possibly-many rows sharing the same `payment_date`/`mode`/`reference_no` rather than one row per user action. Accepted: it matches architecture.md's `payments` table shape (`applied_to_instalment` singular) without introducing a new join table, and the audit log still records the single maker-facing action as one entry even though it writes multiple ledger rows.
- **No row lock on ledger payments** (unlike `approvals`' `lockCase`): two simultaneous payments on the same ledger could both read the same "remaining amount" and both succeed, together overpaying it. Not mitigated in this change — 4.5 and the build guide's test-scenario table don't ask for a concurrency test here the way Change 6 did for approvals, and the local MVP doesn't expect concurrent payment recording. Flagged here rather than silently matched to `approvals`' pattern.

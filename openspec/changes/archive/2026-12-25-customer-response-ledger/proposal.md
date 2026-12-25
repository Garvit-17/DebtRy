# Proposal

## Why

An `Approved` case has no way to reach a customer, record what they decided, or track whether they actually pay. Without this change the settlement workflow stops at internal sign-off: there is no settlement ledger, no instalment tracking, and no notification trail for the maker or the customer.

## What Changes

- `POST /cases/:id/share` (maker, case status `Approved`) moves the case to `Consent` and logs an "offer shared" notification with the customer's mobile number masked.
- `POST /cases/:id/customer-response` records the customer's answer: `rejected` (status `CustRejected`, requires a note) or `accepted` (status `Accepted`, then in the same transaction creates the settlement ledger entry and instalments and sets the case to `InLedger`).
- `GET /ledger` (filterable list) and `GET /ledger/:id` (entry, instalments, payment history) expose the settlement ledger.
- `POST /ledger/:id/payments {payment_date, amount, mode, reference_no, remarks}` records a payment, applies it to the oldest unpaid instalment first and spills into later ones, rejects an amount that would overpay (`422 OVERPAYMENT`), and closes the ledger and the case once every instalment is `paid`.
- Ledger status `Overdue` is computed on read (any unpaid instalment past its due date), never stored.
- A shared `notifier.send({channel, to, template, vars})` helper writes a `notifications_log` row and logs to the console; used for offer-shared, payment-received, and a new `npm run job:due-reminders` script that logs instalments due in the next 3 days.
- **Client:** Case detail gains "Share with customer" and "Record customer response" actions; a new Settlement ledger page (list + detail with instalment table, payment history, and a Record payment dialog) replaces the current placeholder.
- All of the above writes an audit entry in the same transaction as the state change.

## Capabilities

### New Capabilities
- `customer-response`: the maker-facing step of sharing an approved offer with the customer and recording whether they accepted or rejected it.
- `ledger`: the settlement ledger created once a customer accepts — instalments, payments, spill-over allocation, and the computed-on-read ledger/case closing status.
- `notifications`: the shared `notifier` helper and the `notifications_log` audit trail of what was sent, used by this change and reusable by later ones.

### Modified Capabilities
(none — the `cases` capability's existing "single function that checks legal transitions" requirement already covers adding new legal moves to that table; no requirement text changes.)

## Impact

- New server module `server/src/modules/customer-response/` (share + customer-response endpoints and service) and `server/src/modules/ledger/` (ledger + payments endpoints and service).
- New shared `server/src/lib/notifier.js` and a `notifications_log` Prisma model/migration.
- New Prisma models: `LedgerEntry`, `LedgerInstalment`, `Payment`, `NotificationLog`; extends `server/src/modules/cases/statusMachine.js`'s transition table with `share_with_customer`, `customer_accept`, `customer_reject`, and `move_to_ledger`, `fully_paid` (already present).
- New script `server/scripts/due-reminders.js` wired to `npm run job:due-reminders`.
- Client: `client/src/pages/CaseDetail.jsx` gains two actions; a new `client/src/pages/LedgerList.jsx` and `client/src/pages/LedgerDetail.jsx` replace the `/ledger` placeholder in `client/src/routes.js` and `client/src/App.jsx`.
- Reuses the existing `server/src/lib/money.js` paise helpers, `lib/audit.js`, `lib/errors.js`, and the `assertTransition`/transaction-and-audit pattern from `cases` and `approvals`.

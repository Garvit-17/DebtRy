import { AppError } from '../../lib/errors.js';

// `from: null` means "no case yet" (the initial submit).
const TRANSITIONS = [
  { from: null, action: 'submit', to: 'Pending' },
  { from: 'Pending', action: 'level_approved_more_levels', to: 'Pending' },
  { from: 'Pending', action: 'level_approved_final', to: 'Approved' },
  { from: 'Pending', action: 'reject', to: 'Rejected' },
  { from: 'Pending', action: 'send_back', to: 'Rework' },
  { from: 'Rework', action: 'resubmit', to: 'Pending' },
  { from: 'Approved', action: 'share_with_customer', to: 'Consent' },
  { from: 'Consent', action: 'customer_accept', to: 'Accepted' },
  { from: 'Consent', action: 'customer_reject', to: 'CustRejected' },
  { from: 'Accepted', action: 'move_to_ledger', to: 'InLedger' },
  { from: 'InLedger', action: 'fully_paid', to: 'Closed' },
];

// Returns the destination status for a legal `(from, action)` move, or throws
// 409 INVALID_STATE. The single source of truth for the case status table.
export function assertTransition(from, action) {
  const match = TRANSITIONS.find((t) => t.from === from && t.action === action);
  if (!match) {
    throw new AppError(
      409,
      'INVALID_STATE',
      `Cannot "${action}" a case in status "${from ?? '(none)'}"`,
    );
  }
  return match.to;
}

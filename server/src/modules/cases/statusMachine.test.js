import { describe, it, expect } from 'vitest';
import { assertTransition } from './statusMachine.js';

describe('assertTransition', () => {
  const legal = [
    [null, 'submit', 'Pending'],
    ['Pending', 'level_approved_more_levels', 'Pending'],
    ['Pending', 'level_approved_final', 'Approved'],
    ['Pending', 'reject', 'Rejected'],
    ['Pending', 'send_back', 'Rework'],
    ['Rework', 'resubmit', 'Pending'],
    ['Approved', 'share_with_customer', 'Consent'],
    ['Consent', 'customer_accept', 'Accepted'],
    ['Consent', 'customer_reject', 'CustRejected'],
    ['Accepted', 'move_to_ledger', 'InLedger'],
    ['InLedger', 'fully_paid', 'Closed'],
  ];

  it.each(legal)('allows %s --%s--> %s', (from, action, to) => {
    expect(assertTransition(from, action)).toBe(to);
  });

  it('rejects an action not legal from the current status', () => {
    expect(() => assertTransition('Pending', 'customer_accept')).toThrowError(
      expect.objectContaining({ status: 409, code: 'INVALID_STATE' }),
    );
  });

  it('rejects an action other than move_to_ledger from Accepted', () => {
    expect(() => assertTransition('Accepted', 'customer_accept')).toThrowError(
      expect.objectContaining({ status: 409, code: 'INVALID_STATE' }),
    );
  });

  it('rejects any action from a terminal status', () => {
    expect(() => assertTransition('Closed', 'submit')).toThrowError(
      expect.objectContaining({ status: 409, code: 'INVALID_STATE' }),
    );
  });

  it('rejects an unknown action', () => {
    expect(() => assertTransition('Pending', 'teleport')).toThrowError(
      expect.objectContaining({ status: 409, code: 'INVALID_STATE' }),
    );
  });

  it('rejects submit when a status is already present', () => {
    expect(() => assertTransition('Rework', 'submit')).toThrowError(
      expect.objectContaining({ status: 409, code: 'INVALID_STATE' }),
    );
  });
});

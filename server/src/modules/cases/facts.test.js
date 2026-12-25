import { describe, it, expect } from 'vitest';
import { loanToFacts, toPaise } from './facts.js';

describe('loanToFacts', () => {
  const loan = {
    totalPrincipalOutstanding: '100000.00',
    totalInterestDue: '5000.00',
    totalFeesDue: '1000.00',
    currentDpd: 45,
    isNpa: true,
  };
  const waivers = { principal: 15000, interest: 0, charges: 0 };

  it('maps loan + waiver amounts to the rule-engine fact shape', () => {
    expect(loanToFacts(loan, waivers)).toEqual({
      principal_outstanding: 100000,
      interest_due: 5000,
      fees_due: 1000,
      principal_waiver: 15000,
      interest_waiver: 0,
      charges_waiver: 0,
      current_dpd: 45,
      is_npa: true,
    });
  });
});

describe('toPaise', () => {
  it('rounds a decimal amount to integer paise', () => {
    expect(toPaise(1234.5)).toBe(123450);
    expect(toPaise('1234.50')).toBe(123450);
  });

  it('rounds down sub-paise fractions', () => {
    expect(toPaise(0.004)).toBe(0);
  });

  it('handles 0', () => {
    expect(toPaise(0)).toBe(0);
  });
});

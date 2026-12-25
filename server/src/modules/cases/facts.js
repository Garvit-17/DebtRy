// Maps a Loan row + the per-component waiver amounts into the rule-engine's fact shape.
export function loanToFacts(loan, waivers) {
  return {
    principal_outstanding: Number(loan.totalPrincipalOutstanding),
    interest_due: Number(loan.totalInterestDue),
    fees_due: Number(loan.totalFeesDue),
    principal_waiver: Number(waivers.principal),
    interest_waiver: Number(waivers.interest),
    charges_waiver: Number(waivers.charges),
    current_dpd: Number(loan.currentDpd),
    is_npa: Boolean(loan.isNpa),
  };
}

// Converts a Decimal-ish money value to integer paise, for exact comparisons
// without float arithmetic on money.
export function toPaise(amount) {
  return Math.round(Number(amount) * 100);
}

// Rounds a money value to 2 decimals. A real Postgres Decimal(14,2) column does
// this on write regardless, but fakeDb stores plain JS numbers, so sums of two
// loan figures (e.g. 181460.89 + 21841.37 + 1065.48) need rounding here too to
// avoid a trailing float artifact (204367.74000000002) in tests and dev previews.
export function round2(amount) {
  return Math.round(Number(amount) * 100) / 100;
}

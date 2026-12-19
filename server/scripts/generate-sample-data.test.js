import { describe, it, expect } from 'vitest';
import {
  buildLoanRows,
  buildCollateralRows,
  buildAdditionalRows,
  PRODUCTS,
  CITIES,
} from './generate-sample-data.js';

describe('buildLoanRows', () => {
  it('is deterministic across runs', () => {
    const a = buildLoanRows(100);
    const b = buildLoanRows(100);
    expect(a).toEqual(b);
  });

  it('produces 100 rows with unique loan ids', () => {
    const rows = buildLoanRows(100);
    expect(rows).toHaveLength(100);
    const ids = new Set(rows.map((r) => r.CLIENT_LOAN_ID));
    expect(ids.size).toBe(100);
  });

  it('fills every required column', () => {
    const required = [
      'CLIENT_LOAN_ID', 'PRODUCT', 'CURRENT_DPD', 'TOTAL_PRINCIPAL_OUTSTANDING',
      'TOTAL_INTEREST_DUE', 'TOTAL_FEES_DUE', 'CUSTOMER_NAME', 'MOBILE_NUMBER',
    ];
    for (const row of buildLoanRows(20)) {
      for (const col of required) {
        expect(row[col], `${col} on ${row.CLIENT_LOAN_ID}`).toBeTruthy();
      }
    }
  });

  it('keeps amounts internally consistent', () => {
    for (const row of buildLoanRows(50)) {
      const sum = row.TOTAL_PRINCIPAL_OUTSTANDING + row.TOTAL_INTEREST_DUE + row.TOTAL_FEES_DUE;
      expect(row.total_outstanding).toBeCloseTo(sum, 2);
      expect(row.IS_NPA).toBe(row.CURRENT_DPD >= 90 ? 'Y' : 'N');
      expect(row.NO_OF_EMIS_PAID + row.NO_OF_EMIS_UNPAID).toBe(row.NO_OF_INSTALLMENTS);
    }
  });

  it('uses fake-looking contact details and real cities/products', () => {
    for (const row of buildLoanRows(30)) {
      expect(row.MOBILE_NUMBER).toMatch(/^90000\d{5}$/);
      expect(row.EMAIL).toMatch(/@example\.test$/);
      expect(PRODUCTS).toContain(row.PRODUCT);
      expect(CITIES.map((c) => c.city)).toContain(row.CITY);
      expect(row.PINCODE).toMatch(/^\d{6}$/);
    }
  });
});

describe('buildCollateralRows', () => {
  it('is deterministic across runs', () => {
    const loans = buildLoanRows(100);
    const a = buildCollateralRows(loans);
    const b = buildCollateralRows(loans);
    expect(a).toEqual(b);
  });

  it('every row references a loan id that exists in the loan rows', () => {
    const loans = buildLoanRows(100);
    const loanIds = new Set(loans.map((r) => r.CLIENT_LOAN_ID));
    const rows = buildCollateralRows(loans);
    for (const row of rows) {
      expect(loanIds.has(row.loan_id), row.loan_id).toBe(true);
    }
  });

  it('covers roughly 60 of the 100 loans, with 1-2 rows each', () => {
    const loans = buildLoanRows(100);
    const rows = buildCollateralRows(loans);
    const byLoan = new Map();
    for (const row of rows) {
      byLoan.set(row.loan_id, (byLoan.get(row.loan_id) ?? 0) + 1);
    }
    expect(byLoan.size).toBeGreaterThanOrEqual(50);
    expect(byLoan.size).toBeLessThanOrEqual(70);
    for (const count of byLoan.values()) {
      expect(count).toBeGreaterThanOrEqual(1);
      expect(count).toBeLessThanOrEqual(2);
    }
  });

  it('has internally consistent, non-negative values and a valid date', () => {
    const loans = buildLoanRows(100);
    for (const row of buildCollateralRows(loans)) {
      expect(row.collateral_type).toBeTruthy();
      expect(Number(row.original_value)).toBeGreaterThanOrEqual(0);
      expect(Number(row.current_market_value)).toBeGreaterThanOrEqual(0);
      expect(Number(row.current_market_value)).toBeLessThanOrEqual(Number(row.original_value));
      expect(row.valuation_date).toMatch(/^\d{2}-\d{2}-\d{4}$/);
    }
  });
});

describe('buildAdditionalRows', () => {
  it('is deterministic across runs', () => {
    const loans = buildLoanRows(100);
    const a = buildAdditionalRows(loans);
    const b = buildAdditionalRows(loans);
    expect(a).toEqual(b);
  });

  it('produces exactly one row per covered loan, referencing real loan ids', () => {
    const loans = buildLoanRows(100);
    const loanIds = new Set(loans.map((r) => r.CLIENT_LOAN_ID));
    const rows = buildAdditionalRows(loans);
    const ids = rows.map((r) => r.loan_id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) expect(loanIds.has(id), id).toBe(true);
  });

  it('covers roughly 40 of the 100 loans', () => {
    const loans = buildLoanRows(100);
    const rows = buildAdditionalRows(loans);
    expect(rows.length).toBeGreaterThanOrEqual(30);
    expect(rows.length).toBeLessThanOrEqual(50);
  });

  it('has a valid mobile number, flag and date on every row', () => {
    const loans = buildLoanRows(100);
    for (const row of buildAdditionalRows(loans)) {
      expect(row.guarantor_mobile).toMatch(/^\d{10}$/);
      expect(['Y', 'N']).toContain(row.previous_settlement_flag);
      expect(row.last_contact_date).toMatch(/^\d{2}-\d{2}-\d{4}$/);
    }
  });
});

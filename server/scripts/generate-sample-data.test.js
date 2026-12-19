import { describe, it, expect } from 'vitest';
import { buildLoanRows, PRODUCTS, CITIES } from './generate-sample-data.js';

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

import { describe, it, expect } from 'vitest';
import { matchHeaders, processRows, toDbFields } from './core.js';
import { loanUploadConfig } from './types/loan.js';

const config = {
  keyColumn: 'CLIENT_LOAN_ID',
  uniqueInFile: true,
  columns: [
    {
      key: 'CLIENT_LOAN_ID',
      header: 'CLIENT_LOAN_ID',
      aliases: ['loan_id'],
      required: true,
      type: 'text',
    },
    { key: 'PRODUCT', header: 'PRODUCT', aliases: ['product'], required: true, type: 'text' },
    {
      key: 'TOTAL_FEES_DUE',
      header: 'TOTAL_FEES_DUE',
      aliases: ['fees_due'],
      required: true,
      type: 'money',
    },
  ],
};

describe('matchHeaders', () => {
  it('matches headers ignoring case, spaces, underscores and hyphens', () => {
    const r = matchHeaders(['Client Loan Id', 'product', 'TOTAL-FEES-DUE'], config);
    expect(r.missing).toEqual([]);
    expect(Object.keys(r.headerToKey)).toHaveLength(3);
  });

  it('accepts documented aliases', () => {
    const r = matchHeaders(['loan_id', 'product', 'fees_due'], config);
    expect(r.missing).toEqual([]);
  });

  it('reports missing required columns', () => {
    const r = matchHeaders(['CLIENT_LOAN_ID'], config);
    expect(r.missing).toEqual(['PRODUCT', 'TOTAL_FEES_DUE']);
  });
});

describe('processRows', () => {
  const run = (rows, existingIds = new Set()) => {
    const { headerToKey } = matchHeaders(['CLIENT_LOAN_ID', 'PRODUCT', 'TOTAL_FEES_DUE'], config);
    return processRows(rows, config, headerToKey, existingIds);
  };

  it('classifies New vs Updated by existing ids', () => {
    const rows = [
      { rowNo: 2, cells: { CLIENT_LOAN_ID: 'A', PRODUCT: 'P', TOTAL_FEES_DUE: 100 } },
      { rowNo: 3, cells: { CLIENT_LOAN_ID: 'B', PRODUCT: 'P', TOTAL_FEES_DUE: 100 } },
    ];
    const result = run(rows, new Set(['A']));
    expect(result.map((r) => r.result)).toEqual(['Updated', 'New']);
  });

  it('collects every issue in a row, not just the first', () => {
    const rows = [{ rowNo: 2, cells: { CLIENT_LOAN_ID: '', PRODUCT: '', TOTAL_FEES_DUE: 'x' } }];
    const result = run(rows);
    expect(result[0].result).toBe('Error');
    expect(result[0].issue).toMatch(/CLIENT_LOAN_ID/);
    expect(result[0].issue).toMatch(/PRODUCT/);
    expect(result[0].issue).toMatch(/TOTAL_FEES_DUE/);
  });

  it('flags duplicate keys within the file, cross-referencing the other row', () => {
    const rows = [
      { rowNo: 2, cells: { CLIENT_LOAN_ID: 'A', PRODUCT: 'P', TOTAL_FEES_DUE: 100 } },
      { rowNo: 5, cells: { CLIENT_LOAN_ID: 'A', PRODUCT: 'P', TOTAL_FEES_DUE: 100 } },
    ];
    const result = run(rows);
    expect(result.every((r) => r.result === 'Error')).toBe(true);
    expect(result[0].issue).toMatch(/row 5/);
    expect(result[1].issue).toMatch(/row 2/);
  });

  it('stores the parsed payload for a good row', () => {
    const rows = [
      { rowNo: 2, cells: { CLIENT_LOAN_ID: 'A', PRODUCT: 'P', TOTAL_FEES_DUE: '1,000.50' } },
    ];
    const result = run(rows);
    expect(result[0].payload.TOTAL_FEES_DUE).toBe('1000.50');
  });
});

describe('toDbFields', () => {
  it('maps every payload key that has a dbField to its Prisma field name', () => {
    const payload = {
      CLIENT_LOAN_ID: 'LN1',
      PRODUCT: 'Personal Loan',
      TOTAL_FEES_DUE: '100.00',
      MOBILE_NUMBER: '9000000001',
    };
    const fields = toDbFields(loanUploadConfig, payload);
    expect(fields).toEqual({
      loanId: 'LN1',
      product: 'Personal Loan',
      totalFeesDue: '100.00',
      mobile: '9000000001',
    });
  });

  it('skips columns with no dbField (architecture extras not in the Loan table)', () => {
    const fields = toDbFields(loanUploadConfig, { tenure: 36, PRODUCT: 'Home Loan' });
    expect(fields).toEqual({ product: 'Home Loan' });
  });

  it('skips payload keys the column list does not describe', () => {
    const fields = toDbFields(loanUploadConfig, { PRODUCT: 'Home Loan', UNKNOWN_KEY: 'x' });
    expect(fields).toEqual({ product: 'Home Loan' });
  });
});

describe('processRows mustExistIn', () => {
  const mustExistConfig = {
    ...config,
    uniqueInFile: false,
    mustExistIn: 'loan',
  };

  const run = (rows, existingLoanIds) => {
    const { headerToKey } = matchHeaders(
      ['CLIENT_LOAN_ID', 'PRODUCT', 'TOTAL_FEES_DUE'],
      mustExistConfig,
    );
    return processRows(rows, mustExistConfig, headerToKey, new Set(), existingLoanIds);
  };

  it('errors when the key is not in the supplied existing-loan-ids set', () => {
    const rows = [{ rowNo: 2, cells: { CLIENT_LOAN_ID: 'GHOST', PRODUCT: 'P', TOTAL_FEES_DUE: 1 } }];
    const result = run(rows, new Set(['A']));
    expect(result[0].result).toBe('Error');
    expect(result[0].issue).toMatch(/Loan not found; upload loan data first/);
  });

  it('accepts a row whose key is in the existing-loan-ids set', () => {
    const rows = [{ rowNo: 2, cells: { CLIENT_LOAN_ID: 'A', PRODUCT: 'P', TOTAL_FEES_DUE: 1 } }];
    const result = run(rows, new Set(['A']));
    expect(result[0].result).toBe('New');
  });

  it('allows repeated keys across rows without flagging a duplicate when uniqueInFile is false', () => {
    const rows = [
      { rowNo: 2, cells: { CLIENT_LOAN_ID: 'A', PRODUCT: 'P', TOTAL_FEES_DUE: 1 } },
      { rowNo: 3, cells: { CLIENT_LOAN_ID: 'A', PRODUCT: 'P', TOTAL_FEES_DUE: 2 } },
    ];
    const result = run(rows, new Set(['A']));
    expect(result.every((r) => r.result === 'New')).toBe(true);
    expect(result.every((r) => r.issue === null)).toBe(true);
  });
});

import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { readRows } from '../../../lib/excel.js';
import { matchHeaders, processRows } from '../core.js';
import { loanUploadConfig } from './loan.js';
import { ERROR_NOTES } from '../../../../scripts/generate-sample-data.js';

const dataDir = path.join(import.meta.dirname, '../../../../../sample-data');

async function review(fileName, existingIds = new Set()) {
  const buf = fs.readFileSync(path.join(dataDir, fileName));
  const { headers, rows } = await readRows(buf, fileName);
  const { headerToKey, missing } = matchHeaders(headers, loanUploadConfig);
  expect(missing).toEqual([]);
  return processRows(rows, loanUploadConfig, headerToKey, existingIds);
}

describe('loan upload config against the generated sample files', () => {
  it('loans_valid_100.xlsx reviews with 0 errors, all New', async () => {
    const result = await review('loans_valid_100.xlsx');
    expect(result).toHaveLength(100);
    expect(result.filter((r) => r.result === 'Error')).toHaveLength(0);
    expect(result.every((r) => r.result === 'New')).toBe(true);
  });

  it('loans_valid_100.csv matches the xlsx result', async () => {
    const result = await review('loans_valid_100.csv');
    expect(result.filter((r) => r.result === 'Error')).toHaveLength(0);
    expect(result).toHaveLength(100);
  });

  it('an existing loan id is classified Updated', async () => {
    const result = await review('loans_valid_100.xlsx', new Set(['LN000001']));
    expect(result[0].result).toBe('Updated');
    expect(result[1].result).toBe('New');
  });

  it('loans_with_errors.xlsx reports exactly the documented errors', async () => {
    const result = await review('loans_with_errors.xlsx');
    const errorRows = result.filter((r) => r.result === 'Error').map((r) => r.rowNo);
    const expectedRows = ERROR_NOTES.map((e) => e.row);
    expect(errorRows.sort()).toEqual(expectedRows.sort());
    expect(result).toHaveLength(12);
  });
});

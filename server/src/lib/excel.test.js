import { describe, it, expect } from 'vitest';
import ExcelJS from 'exceljs';
import { readRows } from './excel.js';

async function xlsxBuffer(headers, rows) {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('S');
  ws.addRow(headers);
  for (const r of rows) ws.addRow(r);
  return wb.xlsx.writeBuffer();
}

describe('readRows (xlsx)', () => {
  it('reads headers and rows, using spreadsheet row numbers', async () => {
    const buf = await xlsxBuffer(
      ['A', 'B'],
      [
        ['x', 1],
        ['y', 2],
      ],
    );
    const { headers, rows } = await readRows(buf, 'file.xlsx');
    expect(headers).toEqual(['A', 'B']);
    expect(rows).toEqual([
      { rowNo: 2, cells: { A: 'x', B: 1 } },
      { rowNo: 3, cells: { A: 'y', B: 2 } },
    ]);
  });

  it('skips fully empty trailing rows', async () => {
    const buf = await xlsxBuffer(['A'], [['x'], [''], [null]]);
    const { rows } = await readRows(buf, 'file.xlsx');
    expect(rows).toHaveLength(1);
  });

  it('reads a real Excel date cell as a Date', async () => {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('S');
    ws.addRow(['D']);
    const row = ws.addRow([new Date(Date.UTC(2025, 0, 15))]);
    row.getCell(1).numFmt = 'dd-mm-yyyy';
    const buf = await wb.xlsx.writeBuffer();
    const { rows } = await readRows(buf, 'file.xlsx');
    expect(rows[0].cells.D).toBeInstanceOf(Date);
  });

  it('rejects more than the given row limit', async () => {
    const buf = await xlsxBuffer(
      ['A'],
      Array.from({ length: 5 }, (_, i) => [i]),
    );
    await expect(readRows(buf, 'file.xlsx', { maxRows: 3 })).rejects.toThrow(/row/i);
  });
});

describe('readRows (csv)', () => {
  it('reads a csv buffer', async () => {
    const buf = Buffer.from('A,B\nx,1\ny,2\n');
    const { headers, rows } = await readRows(buf, 'file.csv');
    expect(headers).toEqual(['A', 'B']);
    expect(rows.map((r) => r.cells.A)).toEqual(['x', 'y']);
  });

  it('keeps a DD-MM-YYYY date cell as the original string, not auto-converted to a Date', async () => {
    // exceljs's CSV reader defaults to also matching MM-DD-YYYY, which would
    // silently swap month/day for any day <= 12 (e.g. "01-06-2024" -> 6 Jan,
    // not 1 June). Our own `date` parser (parsers.js) must see the raw string.
    const buf = Buffer.from('D\n01-06-2024\n');
    const { rows } = await readRows(buf, 'file.csv');
    expect(rows[0].cells.D).toBe('01-06-2024');
  });
});

describe('readRows (unsupported)', () => {
  it('rejects .xls and other types', async () => {
    await expect(readRows(Buffer.from(''), 'file.xls')).rejects.toThrow(/xlsx/i);
    await expect(readRows(Buffer.from(''), 'file.pdf')).rejects.toThrow();
  });
});

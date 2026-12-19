import ExcelJS from 'exceljs';
import { Readable } from 'node:stream';

// Reads an uploaded .xlsx or .csv buffer into { headers, rows }.
// rows[i].rowNo is the SPREADSHEET row number (header = row 1), for user-facing error messages.
// .xls (legacy binary) is rejected: exceljs cannot parse that format.
export async function readRows(buffer, fileName, { maxRows = 10000 } = {}) {
  const ext = (fileName.split('.').pop() || '').toLowerCase();
  if (!['xlsx', 'csv'].includes(ext)) {
    if (ext === 'xls')
      throw new Error('The old .xls format is not supported. Please save as .xlsx.');
    throw new Error(`Unsupported file type: .${ext}`);
  }

  const wb = new ExcelJS.Workbook();
  let worksheet;
  if (ext === 'xlsx') {
    await wb.xlsx.load(buffer);
    worksheet = wb.worksheets[0];
  } else {
    worksheet = await wb.csv.read(bufferToStream(buffer));
  }
  if (!worksheet) throw new Error('No readable sheet found in file');

  const headerRow = worksheet.getRow(1);
  const headers = [];
  headerRow.eachCell({ includeEmpty: false }, (cell) => {
    headers.push(String(cell.value ?? '').trim());
  });
  if (headers.length === 0) throw new Error('File has no header row');

  const rows = [];
  worksheet.eachRow((row, rowNo) => {
    if (rowNo === 1) return;
    const cells = {};
    let hasValue = false;
    headers.forEach((h, i) => {
      const cell = row.getCell(i + 1);
      const value = cellValue(cell);
      if (value !== null && value !== undefined && value !== '') hasValue = true;
      cells[h] = value;
    });
    if (!hasValue) return; // skip fully empty rows
    rows.push({ rowNo, cells });
  });

  if (rows.length > maxRows) {
    throw new Error(`File has more than ${maxRows} data rows`);
  }
  if (rows.length === 0) throw new Error('File has no data rows');

  return { headers, rows };
}

function cellValue(cell) {
  const v = cell.value;
  if (v && typeof v === 'object' && 'result' in v) return v.result; // formula cell
  if (v && typeof v === 'object' && v instanceof Date) return v;
  if (v && typeof v === 'object' && 'text' in v) return v.text; // rich text
  return v;
}

function bufferToStream(buffer) {
  return Readable.from(buffer);
}

import ExcelJS from 'exceljs';

// Builds a downloadable .xlsx template: data sheet with headers + one example row,
// plus an instructions sheet marking required columns.
export async function buildTemplate(config) {
  const wb = new ExcelJS.Workbook();
  const data = wb.addWorksheet(config.label ?? config.type);
  const headers = config.columns.map((c) => c.header);
  data.addRow(headers);
  data.addRow(config.columns.map((c) => c.example ?? ''));

  const instructions = wb.addWorksheet('Instructions');
  instructions.addRow(['Column', 'Required', 'Type']);
  for (const c of config.columns) {
    instructions.addRow([c.header, c.required ? 'Yes' : 'No', c.type]);
  }
  return wb.xlsx.writeBuffer();
}

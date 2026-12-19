// Deterministic fake loan data generator (no real customer data). Same seed -> same output.
import ExcelJS from 'exceljs';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SEED = 20261219;

// mulberry32: small, fast, seedable PRNG.
function mulberry32(seed) {
  let a = seed;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const PRODUCTS = ['Personal Loan', 'Two Wheeler Loan', 'Business Loan', 'Home Loan'];
const SUB_PRODUCTS = {
  'Personal Loan': ['Salaried', 'Self-employed'],
  'Two Wheeler Loan': ['New', 'Used'],
  'Business Loan': ['Working Capital', 'Term Loan'],
  'Home Loan': ['Purchase', 'Construction'],
};
export const CITIES = [
  { city: 'Mumbai', state: 'Maharashtra', pincode: '400001' },
  { city: 'Pune', state: 'Maharashtra', pincode: '411001' },
  { city: 'Bengaluru', state: 'Karnataka', pincode: '560001' },
  { city: 'Chennai', state: 'Tamil Nadu', pincode: '600001' },
  { city: 'Jaipur', state: 'Rajasthan', pincode: '302001' },
];
const FIRST_NAMES = ['Aarav', 'Vihaan', 'Isha', 'Diya', 'Kabir', 'Anaya', 'Rohan', 'Meera', 'Arjun', 'Priya'];
const LAST_NAMES = ['Sharma', 'Verma', 'Iyer', 'Reddy', 'Khan', 'Gupta', 'Nair', 'Patel', 'Singh', 'Rao'];

const round2 = (n) => Math.round(n * 100) / 100;
const pick = (rng, arr) => arr[Math.floor(rng() * arr.length)];
const pad = (n, len) => String(n).padStart(len, '0');
const fmtDate = (d) => `${pad(d.getDate(), 2)}-${pad(d.getMonth() + 1, 2)}-${d.getFullYear()}`;

export function buildLoanRows(count = 100) {
  const rng = mulberry32(SEED);
  const rows = [];
  for (let i = 1; i <= count; i++) {
    const first = pick(rng, FIRST_NAMES);
    const last = pick(rng, LAST_NAMES);
    const product = pick(rng, PRODUCTS);
    const subProduct = pick(rng, SUB_PRODUCTS[product]);
    const loc = pick(rng, CITIES);
    const dpd = Math.floor(rng() * 150);
    const installments = 12 + Math.floor(rng() * 36);
    const paid = Math.min(installments, Math.floor(rng() * installments));
    const unpaid = installments - paid;
    const principalOutstanding = round2(50000 + rng() * 450000);
    const interestDue = round2(principalOutstanding * (0.08 + rng() * 0.05));
    const feesDue = round2(500 + rng() * 2000);
    const totalOutstanding = round2(principalOutstanding + interestDue + feesDue);
    const loanAmount = round2(principalOutstanding * (1.2 + rng() * 0.3));
    const emiAmount = round2(loanAmount / installments);
    const emiDate = new Date(2024, Math.floor(rng() * 12), 1 + Math.floor(rng() * 28));

    rows.push({
      CLIENT_LOAN_ID: `LN${pad(i, 6)}`,
      LOAN_AMOUNT: loanAmount,
      EMI_AMOUNT: emiAmount,
      PRODUCT: product,
      SUB_PRODUCT: subProduct,
      NUMBER_OF_PAID_INSTALLMENTS: paid,
      EARLIEST_UNPAID_EMI_DATE: fmtDate(emiDate),
      TOTAL_DUE: totalOutstanding,
      TOTAL_PRINCIPAL_DUE: principalOutstanding,
      TOTAL_INTEREST_DUE: interestDue,
      TOTAL_FEES_DUE: feesDue,
      CURRENT_DPD: dpd,
      CUSTOMER_ID: `CUST${pad(i, 6)}`,
      CUSTOMER_NAME: `${first} ${last}`,
      FIRST_NAME: first,
      LAST_NAME: last,
      MOBILE_NUMBER: `90000${pad(i, 5)}`,
      EMAIL: `${first.toLowerCase()}.${last.toLowerCase()}${i}@example.test`,
      PREFERRED_LANGUAGE: 'English',
      LINE_1: `${100 + i}, ${pick(rng, ['MG Road', 'Station Road', 'Park Street'])}`,
      LANDMARK: 'Near Bus Stand',
      PINCODE: loc.pincode,
      CITY: loc.city,
      STATE: loc.state,
      FINANCIER_ID: 'CLEARX',
      TOTAL_PRINCIPAL_OUTSTANDING: principalOutstanding,
      FORECLOSURE_AMOUNT: round2(totalOutstanding * 1.02),
      COLLECTABLE_EMI_AMOUNT: emiAmount,
      NO_OF_INSTALLMENTS: installments,
      IS_NPA: dpd >= 90 ? 'Y' : 'N',
      NO_OF_EMIS_PAID: paid,
      NO_OF_EMIS_UNPAID: unpaid,
      upcoming_emi_amount: emiAmount,
      overdue_emi_amount: round2(emiAmount * Math.min(unpaid, 3)),
      overdue_accrued_interest: round2(interestDue * 0.3),
      overdue_charges: round2(feesDue * 0.5),
      no_of_emis_overdue: Math.min(unpaid, 3),
      latest_payment_date: fmtDate(new Date(2025, 10, 1 + (i % 28))),
      total_outstanding: totalOutstanding,
    });
  }
  return rows;
}

const COLLATERAL_TYPES = ['Vehicle', 'Residential Property', 'Commercial Property', 'Gold'];
const OWNERSHIP_STATUSES = ['Self-owned', 'Co-owned', 'Family-owned'];
const REPOSSESSION_STATUSES = ['Not repossessed', 'Repossessed', 'In process'];
const LEGAL_CHARGE_STATUSES = ['Registered', 'Pending', 'Not applicable'];
const CONTACT_OUTCOMES = ['Promised to pay', 'No response', 'Refused', 'Disputed', 'Requested callback'];
const LEGAL_CASE_STATUSES = ['None', 'Notice sent', 'Filed', 'In court'];
const HARDSHIP_REASONS = ['Job loss', 'Medical emergency', 'Business loss', 'None'];

// Picks `count` loans deterministically from the same rng stream used to build their rows,
// so the fixture always references real loan ids without a second, independent seed.
function pickLoans(rng, loanRows, count) {
  const pool = [...loanRows];
  const picked = [];
  for (let i = 0; i < count && pool.length > 0; i++) {
    const idx = Math.floor(rng() * pool.length);
    picked.push(pool.splice(idx, 1)[0]);
  }
  return picked;
}

export function buildCollateralRows(loanRows) {
  const rng = mulberry32(SEED + 1);
  const covered = pickLoans(rng, loanRows, Math.round(loanRows.length * 0.6));
  const rows = [];
  for (const loan of covered) {
    const rowCount = rng() < 0.5 ? 1 : 2;
    for (let i = 0; i < rowCount; i++) {
      const originalValue = round2(100000 + rng() * 900000);
      const depreciation = 0.6 + rng() * 0.35;
      const valuationDate = new Date(2024, Math.floor(rng() * 12), 1 + Math.floor(rng() * 28));
      rows.push({
        loan_id: loan.CLIENT_LOAN_ID,
        collateral_type: pick(rng, COLLATERAL_TYPES),
        description: `${pick(rng, COLLATERAL_TYPES)} pledged against ${loan.CLIENT_LOAN_ID}`,
        registration_no: `REG${pad(Math.floor(rng() * 1e6), 6)}`,
        original_value: originalValue,
        current_market_value: round2(originalValue * depreciation),
        valuation_date: fmtDate(valuationDate),
        ownership_status: pick(rng, OWNERSHIP_STATUSES),
        repossession_status: pick(rng, REPOSSESSION_STATUSES),
        legal_charge_status: pick(rng, LEGAL_CHARGE_STATUSES),
      });
    }
  }
  return rows;
}

export function buildAdditionalRows(loanRows) {
  const rng = mulberry32(SEED + 2);
  const covered = pickLoans(rng, loanRows, Math.round(loanRows.length * 0.4));
  const rows = [];
  for (const loan of covered) {
    const contactDate = new Date(2025, Math.floor(rng() * 12), 1 + Math.floor(rng() * 28));
    const hasSettled = rng() < 0.3;
    rows.push({
      loan_id: loan.CLIENT_LOAN_ID,
      guarantor_name: `${pick(rng, FIRST_NAMES)} ${pick(rng, LAST_NAMES)}`,
      guarantor_mobile: `91000${pad(Math.floor(rng() * 100000), 5)}`,
      last_contact_date: fmtDate(contactDate),
      contact_outcome: pick(rng, CONTACT_OUTCOMES),
      legal_case_status: pick(rng, LEGAL_CASE_STATUSES),
      previous_settlement_flag: hasSettled ? 'Y' : 'N',
      customer_hardship_reason: pick(rng, HARDSHIP_REASONS),
      remarks: `Guarantor contacted re: ${loan.CLIENT_LOAN_ID}`,
    });
  }
  return rows;
}

const COLLATERAL_HEADERS = [
  'loan_id', 'collateral_type', 'description', 'registration_no', 'original_value',
  'current_market_value', 'valuation_date', 'ownership_status', 'repossession_status',
  'legal_charge_status',
];

const ADDITIONAL_HEADERS = [
  'loan_id', 'guarantor_name', 'guarantor_mobile', 'last_contact_date', 'contact_outcome',
  'legal_case_status', 'previous_settlement_flag', 'customer_hardship_reason', 'remarks',
];

const HEADERS = [
  'CLIENT_LOAN_ID', 'LOAN_AMOUNT', 'EMI_AMOUNT', 'PRODUCT', 'SUB_PRODUCT',
  'NUMBER_OF_PAID_INSTALLMENTS', 'EARLIEST_UNPAID_EMI_DATE', 'TOTAL_DUE', 'TOTAL_PRINCIPAL_DUE',
  'TOTAL_INTEREST_DUE', 'TOTAL_FEES_DUE', 'CURRENT_DPD', 'CUSTOMER_ID', 'CUSTOMER_NAME',
  'FIRST_NAME', 'LAST_NAME', 'MOBILE_NUMBER', 'EMAIL', 'PREFERRED_LANGUAGE', 'LINE_1',
  'LANDMARK', 'PINCODE', 'CITY', 'STATE', 'FINANCIER_ID', 'TOTAL_PRINCIPAL_OUTSTANDING',
  'FORECLOSURE_AMOUNT', 'COLLECTABLE_EMI_AMOUNT', 'NO_OF_INSTALLMENTS', 'IS_NPA',
  'NO_OF_EMIS_PAID', 'NO_OF_EMIS_UNPAID', 'upcoming_emi_amount', 'overdue_emi_amount',
  'overdue_accrued_interest', 'overdue_charges', 'no_of_emis_overdue', 'latest_payment_date',
  'total_outstanding',
];

async function writeXlsx(rows, filePath, headers = HEADERS, sheetName = 'Data') {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet(sheetName);
  ws.addRow(headers);
  for (const row of rows) ws.addRow(headers.map((h) => row[h] ?? ''));
  await wb.xlsx.writeFile(filePath);
}

function writeCsv(rows, filePath, headers = HEADERS) {
  const esc = (v) => {
    const s = String(v ?? '');
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const lines = [headers.join(',')];
  for (const row of rows) lines.push(headers.map((h) => esc(row[h])).join(','));
  fs.writeFileSync(filePath, lines.join('\n') + '\n');
}

// Seeded problems for the error file, by 1-based data row (row 2 = first data row on the sheet).
const ERROR_NOTES = [
  { row: 2, field: 'PRODUCT', note: 'PRODUCT is blank (required column missing)' },
  { row: 3, field: 'TOTAL_FEES_DUE', note: 'TOTAL_FEES_DUE is negative (-500)' },
  { row: 4, field: 'EARLIEST_UNPAID_EMI_DATE', note: 'Date is not a real calendar date (31-02-2025)' },
  { row: 5, field: 'CLIENT_LOAN_ID', note: 'Duplicate of row 6 (same loan id as LN000006)' },
  { row: 6, field: 'CLIENT_LOAN_ID', note: 'Duplicate of row 5' },
  { row: 7, field: 'MOBILE_NUMBER', note: 'Mobile number has only 8 digits' },
  { row: 8, field: 'TOTAL_PRINCIPAL_OUTSTANDING', note: 'Text instead of a number ("N/A")' },
  { row: 9, field: 'CUSTOMER_NAME', note: 'CUSTOMER_NAME is blank (required column missing)' },
];

function buildErrorRows() {
  const rows = buildLoanRows(12);
  rows[0].PRODUCT = '';
  rows[1].TOTAL_FEES_DUE = -500;
  rows[2].EARLIEST_UNPAID_EMI_DATE = '31-02-2025';
  rows[3].CLIENT_LOAN_ID = rows[4].CLIENT_LOAN_ID; // row 5 duplicates row 6's id
  rows[5].MOBILE_NUMBER = '12345678';
  rows[6].TOTAL_PRINCIPAL_OUTSTANDING = 'N/A';
  rows[7].CUSTOMER_NAME = '';
  return rows;
}

// Seeded problems for the collateral error file (1-based data row).
const COLLATERAL_ERROR_NOTES = [
  { row: 2, field: 'loan_id', note: 'loan_id does not exist (GHOST001); upload loan data first' },
  { row: 3, field: 'current_market_value', note: 'current_market_value is negative (-1000)' },
];

function buildCollateralErrorRows(loanRows) {
  const rows = buildCollateralRows(loanRows).slice(0, 10);
  rows[0] = { ...rows[0], loan_id: 'GHOST001' };
  rows[1] = { ...rows[1], current_market_value: -1000 };
  return rows;
}

// Seeded problems for the additional-data error file (1-based data row).
const ADDITIONAL_ERROR_NOTES = [
  { row: 2, field: 'loan_id', note: 'loan_id does not exist (GHOST002); upload loan data first' },
  { row: 4, field: 'loan_id', note: 'Duplicate of row 5 (same loan id)' },
  { row: 5, field: 'loan_id', note: 'Duplicate of row 4' },
];

function buildAdditionalErrorRows(loanRows) {
  const rows = buildAdditionalRows(loanRows).slice(0, 10);
  rows[0] = { ...rows[0], loan_id: 'GHOST002' };
  rows[2] = { ...rows[2], loan_id: rows[3].loan_id }; // row 4 duplicates row 5's id
  return rows;
}

export async function generate(outDir = path.join(__dirname, '..', '..', 'sample-data')) {
  fs.mkdirSync(outDir, { recursive: true });
  const valid = buildLoanRows(100);
  await writeXlsx(valid, path.join(outDir, 'loans_valid_100.xlsx'));
  writeCsv(valid, path.join(outDir, 'loans_valid_100.csv'));
  await writeXlsx(buildErrorRows(), path.join(outDir, 'loans_with_errors.xlsx'));

  const collateralValid = buildCollateralRows(valid);
  await writeXlsx(collateralValid, path.join(outDir, 'collateral_valid.xlsx'), COLLATERAL_HEADERS, 'Collateral');
  await writeXlsx(
    buildCollateralErrorRows(valid),
    path.join(outDir, 'collateral_with_errors.xlsx'),
    COLLATERAL_HEADERS,
    'Collateral',
  );

  const additionalValid = buildAdditionalRows(valid);
  await writeXlsx(additionalValid, path.join(outDir, 'additional_valid.xlsx'), ADDITIONAL_HEADERS, 'Additional');
  await writeXlsx(
    buildAdditionalErrorRows(valid),
    path.join(outDir, 'additional_with_errors.xlsx'),
    ADDITIONAL_HEADERS,
    'Additional',
  );

  const readme = [
    '# Sample data (fake, generated)',
    '',
    'Generated by `npm run sample-data -w server`. Deterministic: re-running produces identical files.',
    'No real customer data: mobiles follow 90000xxxxx/91000xxxxx and emails end in @example.test.',
    '',
    '## loans_valid_100.xlsx / .csv',
    '100 internally-consistent loans. Reviewing this file should show 100 New rows and 0 errors.',
    '',
    '## loans_with_errors.xlsx',
    '12 rows with these seeded problems:',
    '',
    ...ERROR_NOTES.map((e) => `- Row ${e.row}: ${e.note}`),
    '',
    '## collateral_valid.xlsx',
    `${collateralValid.length} collateral rows across ~60 of the 100 loans (1-2 rows per loan). Upload loans_valid_100 first, then review this file: expect ${collateralValid.length} New rows and 0 errors.`,
    '',
    '## collateral_with_errors.xlsx',
    '10 rows with these seeded problems:',
    '',
    ...COLLATERAL_ERROR_NOTES.map((e) => `- Row ${e.row}: ${e.note}`),
    '',
    '## additional_valid.xlsx',
    `${additionalValid.length} additional-data rows across ~40 of the 100 loans (one row per loan). Upload loans_valid_100 first, then review this file: expect ${additionalValid.length} New rows and 0 errors.`,
    '',
    '## additional_with_errors.xlsx',
    '10 rows with these seeded problems:',
    '',
    ...ADDITIONAL_ERROR_NOTES.map((e) => `- Row ${e.row}: ${e.note}`),
    '',
  ].join('\n');
  fs.writeFileSync(path.join(outDir, 'README.md'), readme);
  return { outDir };
}

export { buildErrorRows, ERROR_NOTES, COLLATERAL_ERROR_NOTES, ADDITIONAL_ERROR_NOTES };

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { outDir } = await generate();
  console.log(`Sample data written to ${outDir}`);
}

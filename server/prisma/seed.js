// Demo data: demo users, 100 fake loans (+ collateral/additional data), a sample policy,
// and 6 sample settlement cases spanning a spread of statuses. Safe to run many times.
// All demo users share one weak password, so this refuses to run in production.
import { PrismaClient } from '@prisma/client';
import { hashPassword } from '../src/lib/password.js';
import { buildLoanRows, buildCollateralRows, buildAdditionalRows } from '../scripts/generate-sample-data.js';
import { loanUploadConfig } from '../src/modules/import-framework/types/loan.js';
import { collateralUploadConfig } from '../src/modules/import-framework/types/collateral.js';
import { additionalUploadConfig } from '../src/modules/import-framework/types/additional.js';
import { toDbFields } from '../src/modules/import-framework/core.js';
import { SAMPLE_POLICY } from '../src/modules/policy/sample.js';
import { savePolicy } from '../src/modules/policy/service.js';
import { createCase } from '../src/modules/cases/service.js';
import { decideCase } from '../src/modules/approvals/service.js';
import { shareWithCustomer, recordCustomerResponse } from '../src/modules/customer-response/service.js';
import { recordPayment } from '../src/modules/ledger/service.js';

if (process.env.NODE_ENV === 'production') {
  console.error('Refusing to seed demo users when NODE_ENV=production');
  process.exit(1);
}

export const DEMO_PASSWORD = 'Passw0rd1';

const USERS = [
  {
    email: 'admin@clearx.test',
    employeeId: 'ADM001',
    firstName: 'Anita',
    lastName: 'Admin',
    role: 'admin',
  },
  {
    email: 'maker1@clearx.test',
    employeeId: 'MKR001',
    firstName: 'Maya',
    lastName: 'Maker',
    role: 'maker',
  },
  {
    email: 'maker2@clearx.test',
    employeeId: 'MKR002',
    firstName: 'Manish',
    lastName: 'Maker',
    role: 'maker',
  },
  {
    email: 'acm@clearx.test',
    employeeId: 'CHK001',
    firstName: 'Arun',
    lastName: 'Area',
    role: 'checker',
    designation: 'ACM',
    manager: 'zcm@clearx.test',
  },
  {
    email: 'zcm@clearx.test',
    employeeId: 'CHK002',
    firstName: 'Zoya',
    lastName: 'Zonal',
    role: 'checker',
    designation: 'ZCM',
    manager: 'ncm@clearx.test',
  },
  {
    email: 'ncm@clearx.test',
    employeeId: 'CHK003',
    firstName: 'Nikhil',
    lastName: 'National',
    role: 'checker',
    designation: 'NCM',
    manager: 'ed@clearx.test',
  },
  {
    email: 'ed@clearx.test',
    employeeId: 'CHK004',
    firstName: 'Esha',
    lastName: 'Director',
    role: 'checker',
    designation: 'ED',
    manager: 'ceo@clearx.test',
  },
  {
    email: 'ceo@clearx.test',
    employeeId: 'CHK005',
    firstName: 'Chetan',
    lastName: 'Chief',
    role: 'checker',
    designation: 'CEO',
  },
];

// "DD-MM-YYYY" (generate-sample-data.js's fmtDate output) -> Date, for @db.Date columns.
function parseDMY(s) {
  if (!s) return null;
  const [d, m, y] = s.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

const ynToBool = (s) => s === 'Y';

const DEMO_LOAN_COUNT = 100;
// 8-digit ids (LN00000001..LN00000100), distinct from the 6-digit LN000001-style ids
// generate-sample-data.js's own `npm run sample-data` writes into upload fixtures, so
// uploading those fixtures during a demo never collides with the seeded loans.
const demoLoanId = (i) => `LN${String(i).padStart(8, '0')}`;

async function seedLoansCollateralAdditional(prisma) {
  const loanRows = buildLoanRows(DEMO_LOAN_COUNT).map((row, idx) => ({
    ...row,
    CLIENT_LOAN_ID: demoLoanId(idx + 1),
  }));

  for (const row of loanRows) {
    const fields = toDbFields(loanUploadConfig, row);
    fields.earliestUnpaidEmiDate = parseDMY(row.EARLIEST_UNPAID_EMI_DATE);
    fields.latestPaymentDate = parseDMY(row.latest_payment_date);
    fields.isNpa = ynToBool(row.IS_NPA);
    await prisma.loan.upsert({ where: { loanId: fields.loanId }, update: fields, create: fields });
  }

  // Collateral has no natural unique key per loan (a loan can have several rows), so
  // re-seeding replaces each seeded loan's collateral set rather than accumulating duplicates.
  const loanIds = loanRows.map((r) => r.CLIENT_LOAN_ID);
  await prisma.collateral.deleteMany({ where: { loanId: { in: loanIds } } });
  const collateralRows = buildCollateralRows(loanRows);
  for (const row of collateralRows) {
    const fields = toDbFields(collateralUploadConfig, row);
    fields.valuationDate = parseDMY(row.valuation_date);
    await prisma.collateral.create({ data: fields });
  }

  const additionalRows = buildAdditionalRows(loanRows);
  for (const row of additionalRows) {
    const fields = toDbFields(additionalUploadConfig, row);
    fields.lastContactDate = parseDMY(row.last_contact_date);
    fields.previousSettlementFlag = ynToBool(row.previous_settlement_flag);
    await prisma.additionalData.upsert({ where: { loanId: fields.loanId }, update: fields, create: fields });
  }

  return { loanCount: loanRows.length, collateralCount: collateralRows.length, additionalCount: additionalRows.length };
}

// The prototype's example rule (architecture.md 4.3) plus one interest and one charges rule,
// per mvp-build-guide.md 4.6. Left untouched on re-seed if a policy is already active, so
// seeding never silently changes the active policy for a demo in progress.
async function seedPolicy(prisma, adminActor) {
  const existingActive = await prisma.policy.findFirst({ where: { isActive: true } });
  if (existingActive) return existingActive;

  const rules = [
    ...SAMPLE_POLICY.rules,
    {
      name: 'Interest waiver',
      component: 'interest',
      when: { all: [{ field: 'interest_waiver_pct', op: '<=', value: 50 }] },
      then: [{ level: 1, designations: ['ACM'], type: 'AND' }],
      else: [{ level: 1, designations: ['ZCM'], type: 'AND' }],
    },
    {
      name: 'Charges waiver',
      component: 'charges',
      when: { all: [{ field: 'charges_waiver_pct', op: '<=', value: 100 }] },
      then: [{ level: 1, designations: ['ACM'], type: 'AND' }],
    },
  ];

  return savePolicy(prisma, adminActor, {
    rulesJson: { rules },
    sourceText: 'Seeded sample policy (principal/interest/charges waiver rules)',
  });
}

function futureDate(daysAhead) {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() + daysAhead);
  return d;
}

const SAMPLE_CASE_LOANS = [
  { loanId: 'LN-CASE-PEND-L1', customerName: 'Priya Pending', mobile: '9811100001' },
  { loanId: 'LN-CASE-PEND-L2', customerName: 'Rohit Pending', mobile: '9811100002' },
  { loanId: 'LN-CASE-REWORK', customerName: 'Anjali Rework', mobile: '9811100003' },
  { loanId: 'LN-CASE-APPROVED', customerName: 'Vikram Approved', mobile: '9811100004' },
  { loanId: 'LN-CASE-CONSENT', customerName: 'Sneha Consent', mobile: '9811100005' },
  { loanId: 'LN-CASE-LEDGER', customerName: 'Karan Ledger', mobile: '9811100006' },
];

// A 15% principal waiver matches the sample policy's "then" branch (<=20000 and <=20%),
// so every sample case gets the same 2-level ACM-then-ZCM route.
const SAMPLE_CASE_WAIVERS = { principal: 15000, interest: 0, charges: 0 };
const SAMPLE_CASE_FINAL_SETTLEMENT = 96000; // 100000 + 10000 + 1000 - 15000

async function ensureSampleLoans(prisma) {
  for (const loan of SAMPLE_CASE_LOANS) {
    await prisma.loan.upsert({
      where: { loanId: loan.loanId },
      update: {},
      create: {
        loanId: loan.loanId,
        product: 'Personal Loan',
        totalPrincipalOutstanding: 100000,
        totalInterestDue: 10000,
        totalFeesDue: 1000,
        currentDpd: 45,
        customerName: loan.customerName,
        mobile: loan.mobile,
      },
    });
  }
}

async function seedSampleCases(prisma) {
  await ensureSampleLoans(prisma);

  const maker = await prisma.user.findUnique({ where: { email: 'maker1@clearx.test' } });
  const acm = await prisma.user.findUnique({ where: { email: 'acm@clearx.test' } });
  const zcm = await prisma.user.findUnique({ where: { email: 'zcm@clearx.test' } });

  async function createSampleCase(loanId) {
    return createCase(prisma, maker, {
      loan_id: loanId,
      waivers: SAMPLE_CASE_WAIVERS,
      payment_plan: [{ due_date: futureDate(10), amount: SAMPLE_CASE_FINAL_SETTLEMENT }],
    });
  }

  let created = 0;

  // 1. Pending, awaiting level 1 (ACM)
  if (!(await prisma.settlementCase.findFirst({ where: { loanId: 'LN-CASE-PEND-L1' } }))) {
    await createSampleCase('LN-CASE-PEND-L1');
    created += 1;
  }

  // 2. Pending, awaiting level 2 (ZCM) - ACM has already approved
  if (!(await prisma.settlementCase.findFirst({ where: { loanId: 'LN-CASE-PEND-L2' } }))) {
    const c = await createSampleCase('LN-CASE-PEND-L2');
    await decideCase(prisma, acm, c.id, 'approve', undefined);
    created += 1;
  }

  // 3. Rework - sent back by ACM
  if (!(await prisma.settlementCase.findFirst({ where: { loanId: 'LN-CASE-REWORK' } }))) {
    const c = await createSampleCase('LN-CASE-REWORK');
    await decideCase(prisma, acm, c.id, 'send_back', 'Please attach updated income proof');
    created += 1;
  }

  // 4. Approved - both levels approved
  if (!(await prisma.settlementCase.findFirst({ where: { loanId: 'LN-CASE-APPROVED' } }))) {
    const c = await createSampleCase('LN-CASE-APPROVED');
    await decideCase(prisma, acm, c.id, 'approve', undefined);
    await decideCase(prisma, zcm, c.id, 'approve', undefined);
    created += 1;
  }

  // 5. Consent - approved, then shared with the customer
  if (!(await prisma.settlementCase.findFirst({ where: { loanId: 'LN-CASE-CONSENT' } }))) {
    const c = await createSampleCase('LN-CASE-CONSENT');
    await decideCase(prisma, acm, c.id, 'approve', undefined);
    await decideCase(prisma, zcm, c.id, 'approve', undefined);
    await shareWithCustomer(prisma, maker, c.id);
    created += 1;
  }

  // 6. InLedger with one (partial) payment recorded
  let ledgerCase = await prisma.settlementCase.findFirst({ where: { loanId: 'LN-CASE-LEDGER' } });
  if (!ledgerCase) {
    ledgerCase = await createCase(prisma, maker, {
      loan_id: 'LN-CASE-LEDGER',
      waivers: SAMPLE_CASE_WAIVERS,
      payment_plan: [
        { due_date: futureDate(10), amount: SAMPLE_CASE_FINAL_SETTLEMENT / 2 },
        { due_date: futureDate(20), amount: SAMPLE_CASE_FINAL_SETTLEMENT / 2 },
      ],
    });
    await decideCase(prisma, acm, ledgerCase.id, 'approve', undefined);
    await decideCase(prisma, zcm, ledgerCase.id, 'approve', undefined);
    await shareWithCustomer(prisma, maker, ledgerCase.id);
    await recordCustomerResponse(prisma, maker, ledgerCase.id, { response: 'accepted' });
    created += 1;
  }
  const ledger = await prisma.ledgerEntry.findFirst({ where: { caseId: ledgerCase.id } });
  if (ledger && (await prisma.payment.count({ where: { ledgerId: ledger.id } })) === 0) {
    await recordPayment(prisma, maker, ledger.id, {
      payment_date: new Date().toISOString().slice(0, 10),
      amount: 20000,
      mode: 'cash',
    });
  }

  return { created, total: SAMPLE_CASE_LOANS.length };
}

const prisma = new PrismaClient();
try {
  const passwordHash = await hashPassword(DEMO_PASSWORD);
  const ids = {};
  for (const entry of USERS) {
    const u = { ...entry };
    delete u.manager; // only used in the second pass
    const data = { ...u, designation: u.designation ?? null, mobile: '9000000000', isActive: true };
    const row = await prisma.user.upsert({
      where: { email: u.email },
      update: { ...data }, // keeps existing password hash: re-seeding never resets it
      create: { ...data, passwordHash },
    });
    ids[u.email] = row.id;
  }
  // second pass: reporting chain ACM -> ZCM -> NCM -> ED -> CEO
  for (const u of USERS.filter((x) => x.manager)) {
    await prisma.user.update({
      where: { email: u.email },
      data: { reportingManagerId: ids[u.manager] },
    });
  }
  const totalUsers = await prisma.user.count();

  const loanSummary = await seedLoansCollateralAdditional(prisma);

  const admin = await prisma.user.findUnique({ where: { email: 'admin@clearx.test' } });
  await seedPolicy(prisma, admin);

  const caseSummary = await seedSampleCases(prisma);

  console.log(
    `Seed done. ${USERS.length} demo users ensured (${totalUsers} total), ` +
      `${loanSummary.loanCount} demo loans (collateral for ${loanSummary.collateralCount} rows, ` +
      `additional data for ${loanSummary.additionalCount} rows), ` +
      `${caseSummary.created} new sample case(s) created (${caseSummary.total} total expected).`,
  );
} finally {
  await prisma.$disconnect();
}

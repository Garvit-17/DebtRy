import { AppError } from '../../lib/errors.js';

// Keeps the first two and last two digits of a 10-digit mobile; leaves anything else alone.
function maskMobile(mobile) {
  if (!mobile || mobile.length !== 10) return mobile;
  return `${mobile.slice(0, 2)}${'*'.repeat(6)}${mobile.slice(-2)}`;
}

const toStr = (v) => (v === null || v === undefined ? null : v.toString());

function toApiLoan(loan, { maskedMobile, openCaseId = null }) {
  return {
    ...loan,
    mobile: maskedMobile ? maskMobile(loan.mobile) : loan.mobile,
    loanAmount: toStr(loan.loanAmount),
    emiAmount: toStr(loan.emiAmount),
    totalDue: toStr(loan.totalDue),
    totalPrincipalDue: toStr(loan.totalPrincipalDue),
    totalInterestDue: toStr(loan.totalInterestDue),
    totalFeesDue: toStr(loan.totalFeesDue),
    totalPrincipalOutstanding: toStr(loan.totalPrincipalOutstanding),
    foreclosureAmount: toStr(loan.foreclosureAmount),
    collectableEmiAmount: toStr(loan.collectableEmiAmount),
    upcomingEmiAmount: toStr(loan.upcomingEmiAmount),
    overdueEmiAmount: toStr(loan.overdueEmiAmount),
    overdueAccruedInterest: toStr(loan.overdueAccruedInterest),
    overdueCharges: toStr(loan.overdueCharges),
    totalOutstanding: toStr(loan.totalOutstanding),
    openCaseId,
  };
}

function toApiCollateral(c) {
  return {
    ...c,
    originalValue: toStr(c.originalValue),
    currentMarketValue: toStr(c.currentMarketValue),
  };
}

export async function listLoans(db, caller, { search, product, city, isNpa, page, pageSize }) {
  const where = {};
  if (product) where.product = product;
  if (city) where.city = city;
  if (isNpa !== undefined) where.isNpa = isNpa;
  if (search) {
    where.OR = [
      { loanId: { contains: search } },
      { customerName: { contains: search } },
      { mobile: { contains: search } },
    ];
  }
  const [items, total] = await Promise.all([
    db.loan.findMany({
      where,
      orderBy: [{ createdAt: 'desc' }],
      skip: (page - 1) * pageSize,
      take: pageSize,
    }),
    db.loan.count({ where }),
  ]);
  const maskedMobile = caller.role === 'maker';
  return { items: items.map((l) => toApiLoan(l, { maskedMobile })), total, page, pageSize };
}

const OPEN_CASE_STATUSES_EXCLUDED = ['Rejected', 'CustRejected', 'Closed'];

export async function getLoan(db, loanId) {
  const loan = await db.loan.findUnique({ where: { loanId } });
  if (!loan) throw new AppError(404, 'NOT_FOUND', 'Loan not found');
  const [collaterals, additionalData, cases] = await Promise.all([
    db.collateral.findMany({ where: { loanId } }),
    db.additionalData.findUnique({ where: { loanId } }),
    db.settlementCase.findMany({ where: { loanId } }),
  ]);
  const openCase = cases.find((c) => !OPEN_CASE_STATUSES_EXCLUDED.includes(c.status));
  return {
    ...toApiLoan(loan, { maskedMobile: false, openCaseId: openCase?.id ?? null }),
    collaterals: collaterals.map(toApiCollateral),
    additionalData: additionalData ?? null,
  };
}

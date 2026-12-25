import { describe, it, expect, beforeEach } from 'vitest';
import { createFakeDb } from '../../../test/fakeDb.js';
import { createCase } from '../cases/service.js';
import { recordCustomerResponse } from '../customer-response/service.js';
import { listLedger, getLedger, recordPayment, computeLedgerStatus } from './service.js';

const LOAN = {
  loanId: 'L-1',
  product: 'Personal Loan',
  currentDpd: 10,
  isNpa: false,
  totalPrincipalOutstanding: '100000.00',
  totalInterestDue: '5000.00',
  totalFeesDue: '1000.00',
  customerName: 'Jane Doe',
  mobile: '9876543210',
};

const OR_POLICY = {
  rules: [
    {
      name: 'OR route',
      component: 'principal',
      when: { all: [{ field: 'principal_waiver', op: '>', value: 0 }] },
      then: [{ level: 1, designations: ['ACM'], type: 'OR' }],
    },
  ],
};

function futureDate(daysFromNow) {
  const d = new Date();
  d.setDate(d.getDate() + daysFromNow);
  return d.toISOString().slice(0, 10);
}
function pastDate(daysAgo) {
  const d = new Date();
  d.setDate(d.getDate() - daysAgo);
  return d.toISOString().slice(0, 10);
}

let db, maker, otherMaker, admin;

async function makeUser(overrides) {
  return db.user.create({
    data: {
      firstName: 'U',
      lastName: 'Ser',
      mobile: '9000000000',
      email: `${overrides.employeeId}@x.test`,
      passwordHash: 'x',
      ...overrides,
    },
  });
}

beforeEach(async () => {
  db = createFakeDb();
  maker = await makeUser({ employeeId: 'MKR1', role: 'maker' });
  otherMaker = await makeUser({ employeeId: 'MKR2', role: 'maker' });
  admin = await makeUser({ employeeId: 'ADM1', role: 'admin' });
  await db.loan.create({ data: LOAN });
  await db.policy.create({ data: { version: 1, isActive: true, rulesJson: OR_POLICY, createdBy: maker.id } });
});

async function createLedgerEntry(paymentPlan, { dueInPast = false } = {}) {
  const created = await createCase(db, maker, {
    loan_id: 'L-1',
    waivers: { principal: 15000, interest: 0, charges: 0 },
    payment_plan: paymentPlan,
  });
  await db.settlementCase.update({ where: { id: created.id }, data: { status: 'Consent' } });
  await recordCustomerResponse(db, maker, created.id, { response: 'accepted' });
  const [ledger] = await db.ledgerEntry.findMany({ where: { caseId: created.id } });
  if (dueInPast) {
    const instalments = await db.ledgerInstalment.findMany({ where: { ledgerId: ledger.id } });
    for (const i of instalments) {
      await db.ledgerInstalment.update({ where: { id: i.id }, data: { dueDate: new Date(pastDate(1)) } });
    }
  }
  return { caseId: created.id, ledgerId: ledger.id };
}

describe('computeLedgerStatus', () => {
  it('reads Not started when nothing is paid', () => {
    const status = computeLedgerStatus([{ status: 'unpaid', dueDate: futureDate(5) }]);
    expect(status).toBe('Not started');
  });

  it('reads Partly paid when something but not everything is paid', () => {
    const status = computeLedgerStatus([
      { status: 'paid', dueDate: futureDate(5) },
      { status: 'unpaid', dueDate: futureDate(10) },
    ]);
    expect(status).toBe('Partly paid');
  });

  it('reads Fully paid when every instalment is paid', () => {
    const status = computeLedgerStatus([{ status: 'paid', dueDate: pastDate(1) }]);
    expect(status).toBe('Fully paid');
  });

  it('reads Overdue, taking priority over Partly paid', () => {
    const status = computeLedgerStatus([
      { status: 'paid', dueDate: pastDate(5) },
      { status: 'unpaid', dueDate: pastDate(1) },
    ]);
    expect(status).toBe('Overdue');
  });
});

describe('listLedger / getLedger scoping', () => {
  it('shows the maker their own entry and hides another maker\u2019s', async () => {
    const { ledgerId } = await createLedgerEntry([{ due_date: futureDate(10), amount: 91000 }]);
    const own = await listLedger(db, maker, {});
    expect(own.items.map((e) => e.id)).toContain(ledgerId);
    const other = await listLedger(db, otherMaker, {});
    expect(other.items.map((e) => e.id)).not.toContain(ledgerId);
  });

  it('shows admin every entry', async () => {
    const { ledgerId } = await createLedgerEntry([{ due_date: futureDate(10), amount: 91000 }]);
    const all = await listLedger(db, admin, {});
    expect(all.items.map((e) => e.id)).toContain(ledgerId);
  });

  it('filters by computed status', async () => {
    const { ledgerId } = await createLedgerEntry([{ due_date: futureDate(10), amount: 91000 }]);
    const notStarted = await listLedger(db, maker, { status: 'Not started' });
    expect(notStarted.items.map((e) => e.id)).toContain(ledgerId);
    const fullyPaid = await listLedger(db, maker, { status: 'Fully paid' });
    expect(fullyPaid.items.map((e) => e.id)).not.toContain(ledgerId);
  });

  it('getLedger returns instalments and payments, 403s for a non-owner maker', async () => {
    const { ledgerId } = await createLedgerEntry([{ due_date: futureDate(10), amount: 91000 }]);
    const entry = await getLedger(db, maker, ledgerId);
    expect(entry.instalments).toHaveLength(1);
    expect(entry.payments).toHaveLength(0);
    await expect(getLedger(db, otherMaker, ledgerId)).rejects.toMatchObject({ status: 403 });
  });
});

describe('recordPayment', () => {
  it('rejects a future payment date with 422', async () => {
    const { ledgerId } = await createLedgerEntry([{ due_date: futureDate(10), amount: 91000 }]);
    await expect(
      recordPayment(db, maker, ledgerId, {
        payment_date: futureDate(5),
        amount: 1000,
        mode: 'cash',
      }),
    ).rejects.toMatchObject({ status: 422 });
  });

  it('paying exactly the first instalment marks it paid and the ledger Partly paid', async () => {
    const { ledgerId } = await createLedgerEntry([
      { due_date: futureDate(10), amount: 50000 },
      { due_date: futureDate(20), amount: 41000 },
    ]);
    const entry = await recordPayment(db, maker, ledgerId, {
      payment_date: new Date().toISOString().slice(0, 10),
      amount: 50000,
      mode: 'upi',
      reference_no: 'REF1',
    });
    expect(entry.status).toBe('Partly paid');
    expect(entry.instalments[0].status).toBe('paid');
    expect(entry.instalments[1].status).toBe('unpaid');
  });

  it('a partial payment marks the instalment partly_paid', async () => {
    const { ledgerId } = await createLedgerEntry([{ due_date: futureDate(10), amount: 91000 }]);
    const entry = await recordPayment(db, maker, ledgerId, {
      payment_date: new Date().toISOString().slice(0, 10),
      amount: 30000,
      mode: 'cash',
    });
    expect(entry.instalments[0].status).toBe('partly_paid');
    expect(Number(entry.instalments[0].paidAmount)).toBe(30000);
  });

  it('a payment larger than the first instalment spills into the next', async () => {
    const { ledgerId } = await createLedgerEntry([
      { due_date: futureDate(10), amount: 10000 },
      { due_date: futureDate(20), amount: 81000 },
    ]);
    const entry = await recordPayment(db, maker, ledgerId, {
      payment_date: new Date().toISOString().slice(0, 10),
      amount: 15000,
      mode: 'bank_transfer',
    });
    expect(entry.instalments[0].status).toBe('paid');
    expect(entry.instalments[1].status).toBe('partly_paid');
    expect(Number(entry.instalments[1].paidAmount)).toBe(5000);
    expect(entry.payments).toHaveLength(2);
  });

  it('rejects an overpayment with 422 OVERPAYMENT and makes no changes', async () => {
    const { ledgerId } = await createLedgerEntry([{ due_date: futureDate(10), amount: 91000 }]);
    await expect(
      recordPayment(db, maker, ledgerId, {
        payment_date: new Date().toISOString().slice(0, 10),
        amount: 91000.01,
        mode: 'cash',
      }),
    ).rejects.toMatchObject({ status: 422, code: 'OVERPAYMENT' });

    const entry = await getLedger(db, maker, ledgerId);
    expect(entry.instalments[0].status).toBe('unpaid');
    expect(entry.payments).toHaveLength(0);
  });

  it('paying the last rupee closes the ledger and the case', async () => {
    const { caseId, ledgerId } = await createLedgerEntry([{ due_date: futureDate(10), amount: 91000 }]);
    const entry = await recordPayment(db, maker, ledgerId, {
      payment_date: new Date().toISOString().slice(0, 10),
      amount: 91000,
      mode: 'cheque',
    });
    expect(entry.status).toBe('Fully paid');
    const caseRow = await db.settlementCase.findUnique({ where: { id: caseId } });
    expect(caseRow.status).toBe('Closed');
  });

  it('an unpaid instalment past its due date reads Overdue', async () => {
    const { ledgerId } = await createLedgerEntry([{ due_date: futureDate(10), amount: 91000 }], {
      dueInPast: true,
    });
    const entry = await getLedger(db, maker, ledgerId);
    expect(entry.status).toBe('Overdue');
  });

  it('sends a payment-received notification', async () => {
    const { ledgerId } = await createLedgerEntry([{ due_date: futureDate(10), amount: 91000 }]);
    await recordPayment(db, maker, ledgerId, {
      payment_date: new Date().toISOString().slice(0, 10),
      amount: 10000,
      mode: 'cash',
    });
    const rows = await db.notificationLog.findMany({ where: { template: 'payment_received' } });
    expect(rows).toHaveLength(1);
  });

  it('writes a PAYMENT_RECORDED audit entry', async () => {
    const { ledgerId } = await createLedgerEntry([{ due_date: futureDate(10), amount: 91000 }]);
    await recordPayment(db, maker, ledgerId, {
      payment_date: new Date().toISOString().slice(0, 10),
      amount: 10000,
      mode: 'cash',
    });
    const [entryLog] = await db.auditLog.findMany({
      where: { entityType: 'LEDGER', entityId: ledgerId, action: 'PAYMENT_RECORDED' },
    });
    expect(entryLog).toBeTruthy();
  });
});

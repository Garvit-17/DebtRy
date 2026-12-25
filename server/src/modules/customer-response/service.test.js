import { describe, it, expect, beforeEach } from 'vitest';
import { createFakeDb } from '../../../test/fakeDb.js';
import { createCase } from '../cases/service.js';
import { shareWithCustomer, recordCustomerResponse } from './service.js';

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

let db, maker, otherMaker;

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
  await db.loan.create({ data: LOAN });
  await db.policy.create({ data: { version: 1, isActive: true, rulesJson: OR_POLICY, createdBy: maker.id } });
});

async function createApprovedCase() {
  const created = await createCase(db, maker, {
    loan_id: 'L-1',
    waivers: { principal: 15000, interest: 0, charges: 0 },
    payment_plan: [{ due_date: futureDate(10), amount: 91000 }],
  });
  await db.settlementCase.update({ where: { id: created.id }, data: { status: 'Approved' } });
  return created;
}

describe('shareWithCustomer', () => {
  it('moves an Approved case to Consent', async () => {
    const created = await createApprovedCase();
    const updated = await shareWithCustomer(db, maker, created.id);
    expect(updated.status).toBe('Consent');
  });

  it('rejects a non-Approved case with 409 INVALID_STATE', async () => {
    const created = await createCase(db, maker, {
      loan_id: 'L-1',
      waivers: { principal: 15000, interest: 0, charges: 0 },
      payment_plan: [{ due_date: futureDate(10), amount: 91000 }],
    });
    await expect(shareWithCustomer(db, maker, created.id)).rejects.toMatchObject({
      status: 409,
      code: 'INVALID_STATE',
    });
  });

  it('rejects a caller who did not create the case with 403', async () => {
    const created = await createApprovedCase();
    await expect(shareWithCustomer(db, otherMaker, created.id)).rejects.toMatchObject({ status: 403 });
  });

  it('logs a notification with the mobile number masked', async () => {
    const created = await createApprovedCase();
    await shareWithCustomer(db, maker, created.id);
    const rows = await db.notificationLog.findMany({});
    expect(rows).toHaveLength(1);
    expect(rows[0].recipient).toBe('98******10');
    expect(rows[0].template).toBe('offer_shared');
  });

  it('writes a CASE_SHARED audit entry', async () => {
    const created = await createApprovedCase();
    await shareWithCustomer(db, maker, created.id);
    const [entry] = await db.auditLog.findMany({ where: { entityType: 'CASE', entityId: created.id, action: 'CASE_SHARED' } });
    expect(entry.beforeJson).toMatchObject({ status: 'Approved' });
    expect(entry.afterJson).toMatchObject({ status: 'Consent' });
  });
});

async function createConsentCase() {
  const created = await createCase(db, maker, {
    loan_id: 'L-1',
    waivers: { principal: 15000, interest: 0, charges: 0 },
    payment_plan: [{ due_date: futureDate(10), amount: 91000 }],
  });
  await db.settlementCase.update({ where: { id: created.id }, data: { status: 'Consent' } });
  return created;
}

describe('recordCustomerResponse', () => {
  it('rejects a response on a case that is not in Consent with 409 INVALID_STATE', async () => {
    const created = await createCase(db, maker, {
      loan_id: 'L-1',
      waivers: { principal: 15000, interest: 0, charges: 0 },
      payment_plan: [{ due_date: futureDate(10), amount: 91000 }],
    });
    await expect(
      recordCustomerResponse(db, maker, created.id, { response: 'accepted' }),
    ).rejects.toMatchObject({ status: 409, code: 'INVALID_STATE' });
  });

  it('requires a note to reject, 422 without one', async () => {
    const created = await createConsentCase();
    await expect(
      recordCustomerResponse(db, maker, created.id, { response: 'rejected' }),
    ).rejects.toMatchObject({ status: 422 });
  });

  it('rejects with a note sets CustRejected', async () => {
    const created = await createConsentCase();
    const updated = await recordCustomerResponse(db, maker, created.id, {
      response: 'rejected',
      note: 'Customer could not be reached',
    });
    expect(updated.status).toBe('CustRejected');
  });

  it('accepting creates the ledger entry and instalments and sets InLedger', async () => {
    const created = await createConsentCase();
    const updated = await recordCustomerResponse(db, maker, created.id, { response: 'accepted' });
    expect(updated.status).toBe('InLedger');

    const [ledger] = await db.ledgerEntry.findMany({ where: { caseId: created.id } });
    expect(ledger).toBeTruthy();
    expect(Number(ledger.settlementAmount)).toBe(91000);

    const instalments = await db.ledgerInstalment.findMany({ where: { ledgerId: ledger.id } });
    expect(instalments).toHaveLength(1);
    expect(instalments[0]).toMatchObject({ instalmentNo: 1, status: 'unpaid', amount: 91000 });
  });

  it('writes a CASE_CUSTOMER_ACCEPTED audit entry recording Consent -> InLedger', async () => {
    const created = await createConsentCase();
    await recordCustomerResponse(db, maker, created.id, { response: 'accepted' });
    const [entry] = await db.auditLog.findMany({
      where: { entityType: 'CASE', entityId: created.id, action: 'CASE_CUSTOMER_ACCEPTED' },
    });
    expect(entry.beforeJson).toMatchObject({ status: 'Consent' });
    expect(entry.afterJson).toMatchObject({ status: 'InLedger' });
  });
});

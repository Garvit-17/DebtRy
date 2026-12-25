import { describe, it, expect, beforeEach } from 'vitest';
import request from 'supertest';
import { createApp } from '../../app.js';
import { createFakeDb } from '../../../test/fakeDb.js';
import { signToken } from '../../middleware/auth.js';

const config = { CLIENT_ORIGIN: 'http://localhost:5173', JWT_SECRET: 'test-secret' };
const as = (t) => ({ Authorization: `Bearer ${t}` });

function futureDate(daysFromNow) {
  const d = new Date();
  d.setDate(d.getDate() + daysFromNow);
  return d.toISOString().slice(0, 10);
}
const today = () => new Date().toISOString().slice(0, 10);

const OR_POLICY = {
  rules: [
    {
      name: 'route',
      component: 'principal',
      when: { all: [{ field: 'principal_waiver', op: '>', value: 0 }] },
      then: [{ level: 1, designations: ['ACM'], type: 'OR' }],
    },
  ],
};

let db, app, maker, otherMaker, checker, makerToken, otherMakerToken, checkerToken;

beforeEach(async () => {
  db = createFakeDb();
  app = createApp({ config, db, checkDb: async () => {} });
  const base = { firstName: 'F', lastName: 'L', mobile: '9876543210', passwordHash: 'x' };

  maker = await db.user.create({ data: { ...base, email: 'm@x.test', employeeId: 'M', role: 'maker' } });
  otherMaker = await db.user.create({ data: { ...base, email: 'm2@x.test', employeeId: 'M2', role: 'maker' } });
  checker = await db.user.create({
    data: { ...base, email: 'acm@x.test', employeeId: 'ACM', role: 'checker', designation: 'ACM' },
  });

  makerToken = signToken(maker, 'test-secret');
  otherMakerToken = signToken(otherMaker, 'test-secret');
  checkerToken = signToken(checker, 'test-secret');

  await db.loan.create({
    data: {
      loanId: 'L-1',
      product: 'Personal Loan',
      currentDpd: 10,
      isNpa: false,
      totalPrincipalOutstanding: '100000.00',
      totalInterestDue: '5000.00',
      totalFeesDue: '1000.00',
      customerName: 'Jane Doe',
      mobile: '9876543210',
    },
  });
  await db.policy.create({ data: { version: 1, isActive: true, rulesJson: OR_POLICY, createdBy: maker.id } });
});

async function createLedgerEntry() {
  const res = await request(app)
    .post('/cases')
    .set(as(makerToken))
    .send({
      loan_id: 'L-1',
      waivers: { principal: 15000, interest: 0, charges: 0 },
      payment_plan: [{ due_date: futureDate(10), amount: 91000 }],
    });
  const caseId = res.body.case.id;
  await db.settlementCase.update({ where: { id: caseId }, data: { status: 'Consent' } });
  await request(app).post(`/cases/${caseId}/customer-response`).set(as(makerToken)).send({ response: 'accepted' });
  const [ledger] = await db.ledgerEntry.findMany({ where: { caseId } });
  return ledger.id;
}

describe('ledger routes', () => {
  it('requires auth', async () => {
    const res = await request(app).get('/ledger');
    expect(res.status).toBe(401);
  });

  it('requires maker or admin, not checker', async () => {
    const res = await request(app).get('/ledger').set(as(checkerToken));
    expect(res.status).toBe(403);
  });

  it('GET /ledger lists the maker\u2019s own entries', async () => {
    const ledgerId = await createLedgerEntry();
    const res = await request(app).get('/ledger').set(as(makerToken));
    expect(res.status).toBe(200);
    expect(res.body.items.map((e) => e.id)).toContain(ledgerId);

    const otherRes = await request(app).get('/ledger').set(as(otherMakerToken));
    expect(otherRes.body.items.map((e) => e.id)).not.toContain(ledgerId);
  });

  it('GET /ledger/:id returns the entry with instalments', async () => {
    const ledgerId = await createLedgerEntry();
    const res = await request(app).get(`/ledger/${ledgerId}`).set(as(makerToken));
    expect(res.status).toBe(200);
    expect(res.body.entry.instalments).toHaveLength(1);
  });

  it('POST /ledger/:id/payments requires maker role, not just admin', async () => {
    const ledgerId = await createLedgerEntry();
    const res = await request(app)
      .post(`/ledger/${ledgerId}/payments`)
      .set(as(checkerToken))
      .send({ payment_date: today(), amount: 1000, mode: 'cash' });
    expect(res.status).toBe(403);
  });

  it('records a full payment and closes the case', async () => {
    const ledgerId = await createLedgerEntry();
    const res = await request(app)
      .post(`/ledger/${ledgerId}/payments`)
      .set(as(makerToken))
      .send({ payment_date: today(), amount: 91000, mode: 'upi', reference_no: 'REF1' });
    expect(res.status).toBe(200);
    expect(res.body.entry.status).toBe('Fully paid');
  });

  it('rejects an overpayment with 422 OVERPAYMENT', async () => {
    const ledgerId = await createLedgerEntry();
    const res = await request(app)
      .post(`/ledger/${ledgerId}/payments`)
      .set(as(makerToken))
      .send({ payment_date: today(), amount: 999999, mode: 'cash' });
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('OVERPAYMENT');
  });
});

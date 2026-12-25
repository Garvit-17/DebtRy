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

let db, app, maker, otherMaker, makerToken, otherMakerToken;

beforeEach(async () => {
  db = createFakeDb();
  app = createApp({ config, db, checkDb: async () => {} });
  const base = { firstName: 'F', lastName: 'L', mobile: '9876543210', passwordHash: 'x' };

  maker = await db.user.create({ data: { ...base, email: 'm@x.test', employeeId: 'M', role: 'maker' } });
  otherMaker = await db.user.create({ data: { ...base, email: 'm2@x.test', employeeId: 'M2', role: 'maker' } });
  await db.user.create({
    data: { ...base, email: 'acm@x.test', employeeId: 'ACM', role: 'checker', designation: 'ACM' },
  });

  makerToken = signToken(maker, 'test-secret');
  otherMakerToken = signToken(otherMaker, 'test-secret');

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

async function createApprovedCase() {
  const res = await request(app)
    .post('/cases')
    .set(as(makerToken))
    .send({
      loan_id: 'L-1',
      waivers: { principal: 15000, interest: 0, charges: 0 },
      payment_plan: [{ due_date: futureDate(10), amount: 91000 }],
    });
  const caseId = res.body.case.id;
  await db.settlementCase.update({ where: { id: caseId }, data: { status: 'Approved' } });
  return caseId;
}

describe('POST /cases/:id/share', () => {
  it('requires the maker role', async () => {
    const caseId = await createApprovedCase();
    const checker = await db.user.findUnique({ where: { email: 'acm@x.test' } });
    const checkerToken = signToken(checker, 'test-secret');
    const res = await request(app).post(`/cases/${caseId}/share`).set(as(checkerToken));
    expect(res.status).toBe(403);
  });

  it('401s without a token', async () => {
    const caseId = await createApprovedCase();
    const res = await request(app).post(`/cases/${caseId}/share`);
    expect(res.status).toBe(401);
  });

  it('moves an Approved case to Consent for its creator', async () => {
    const caseId = await createApprovedCase();
    const res = await request(app).post(`/cases/${caseId}/share`).set(as(makerToken));
    expect(res.status).toBe(200);
    expect(res.body.case.status).toBe('Consent');
  });

  it('403s for a maker who did not create the case', async () => {
    const caseId = await createApprovedCase();
    const res = await request(app).post(`/cases/${caseId}/share`).set(as(otherMakerToken));
    expect(res.status).toBe(403);
  });

  it('409s when the case is not Approved', async () => {
    const res = await request(app)
      .post('/cases')
      .set(as(makerToken))
      .send({
        loan_id: 'L-1',
        waivers: { principal: 15000, interest: 0, charges: 0 },
        payment_plan: [{ due_date: futureDate(10), amount: 91000 }],
      });
    const shareRes = await request(app).post(`/cases/${res.body.case.id}/share`).set(as(makerToken));
    expect(shareRes.status).toBe(409);
    expect(shareRes.body.error.code).toBe('INVALID_STATE');
  });
});

describe('POST /cases/:id/customer-response', () => {
  async function createConsentCase() {
    const caseId = await createApprovedCase();
    await request(app).post(`/cases/${caseId}/share`).set(as(makerToken));
    return caseId;
  }

  it('422s a rejection with no note', async () => {
    const caseId = await createConsentCase();
    const res = await request(app)
      .post(`/cases/${caseId}/customer-response`)
      .set(as(makerToken))
      .send({ response: 'rejected' });
    expect(res.status).toBe(422);
  });

  it('accepts a rejection with a note and sets CustRejected', async () => {
    const caseId = await createConsentCase();
    const res = await request(app)
      .post(`/cases/${caseId}/customer-response`)
      .set(as(makerToken))
      .send({ response: 'rejected', note: 'Not interested' });
    expect(res.status).toBe(200);
    expect(res.body.case.status).toBe('CustRejected');
  });

  it('accepting the offer creates the ledger and sets InLedger', async () => {
    const caseId = await createConsentCase();
    const res = await request(app)
      .post(`/cases/${caseId}/customer-response`)
      .set(as(makerToken))
      .send({ response: 'accepted' });
    expect(res.status).toBe(200);
    expect(res.body.case.status).toBe('InLedger');

    const [ledger] = await db.ledgerEntry.findMany({ where: { caseId } });
    expect(ledger).toBeTruthy();
  });

  it('requires the maker role', async () => {
    const caseId = await createConsentCase();
    const checker = await db.user.findUnique({ where: { email: 'acm@x.test' } });
    const checkerToken = signToken(checker, 'test-secret');
    const res = await request(app)
      .post(`/cases/${caseId}/customer-response`)
      .set(as(checkerToken))
      .send({ response: 'accepted' });
    expect(res.status).toBe(403);
  });
});

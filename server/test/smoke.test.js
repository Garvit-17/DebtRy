import { describe, it, expect, beforeEach } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { createFakeDb } from './fakeDb.js';
import { signToken } from '../src/middleware/auth.js';

const config = { CLIENT_ORIGIN: 'http://localhost:5173', JWT_SECRET: 'test-secret' };
const as = (t) => ({ Authorization: `Bearer ${t}` });

function futureDate(daysFromNow) {
  const d = new Date();
  d.setDate(d.getDate() + daysFromNow);
  return d.toISOString().slice(0, 10);
}

// Unconditionally routes any principal waiver through ACM then ZCM, so the happy path
// exercises a real 2-level approval chain.
const TWO_LEVEL_POLICY = {
  rules: [
    {
      name: 'Principal waiver route',
      component: 'principal',
      when: { all: [{ field: 'principal_waiver', op: '>', value: 0 }] },
      then: [
        { level: 1, designations: ['ACM'], type: 'AND' },
        { level: 2, designations: ['ZCM'], type: 'AND' },
      ],
    },
  ],
};

let db, app, adminToken, makerToken, acmToken, zcmToken;

beforeEach(async () => {
  db = createFakeDb();
  app = createApp({ config, db, checkDb: async () => {} });
  const base = { firstName: 'F', lastName: 'L', mobile: '9876543210', passwordHash: 'x' };

  const admin = await db.user.create({
    data: { ...base, email: 'admin@x.test', employeeId: 'ADM', role: 'admin' },
  });
  const maker = await db.user.create({
    data: { ...base, email: 'maker@x.test', employeeId: 'MKR', role: 'maker' },
  });
  const acm = await db.user.create({
    data: { ...base, email: 'acm@x.test', employeeId: 'ACM', role: 'checker', designation: 'ACM' },
  });
  const zcm = await db.user.create({
    data: { ...base, email: 'zcm@x.test', employeeId: 'ZCM', role: 'checker', designation: 'ZCM' },
  });

  adminToken = signToken(admin, 'test-secret');
  makerToken = signToken(maker, 'test-secret');
  acmToken = signToken(acm, 'test-secret');
  zcmToken = signToken(zcm, 'test-secret');

  await db.loan.create({
    data: {
      loanId: 'SMOKE-LN-1',
      product: 'Personal Loan',
      currentDpd: 45,
      isNpa: false,
      totalPrincipalOutstanding: '100000.00',
      totalInterestDue: '10000.00',
      totalFeesDue: '1000.00',
      customerName: 'Smoke Test Customer',
      mobile: '9876543210',
    },
  });
});

describe('end-to-end happy path', () => {
  it('creates, approves, shares, accepts, and fully pays a settlement case', async () => {
    // 1. Admin sets an active policy requiring a 2-level approval route.
    const policyRes = await request(app)
      .put('/policy')
      .set(as(adminToken))
      .send({ rules_json: TWO_LEVEL_POLICY, source_text: 'Smoke test policy' });
    expect(policyRes.status).toBe(200);

    // 2. Maker creates a case with a waiver sized to require both ACM and ZCM approval.
    const createRes = await request(app)
      .post('/cases')
      .set(as(makerToken))
      .send({
        loan_id: 'SMOKE-LN-1',
        waivers: { principal: 15000, interest: 0, charges: 0 },
        payment_plan: [{ due_date: futureDate(10), amount: 96000 }],
      });
    expect(createRes.status).toBe(201);
    const caseId = createRes.body.case.id;
    expect(createRes.body.case.status).toBe('Pending');

    // 3. ACM approves at level 1.
    const acmApproveRes = await request(app).post(`/cases/${caseId}/approve`).set(as(acmToken));
    expect(acmApproveRes.status).toBe(200);
    expect(acmApproveRes.body.case.status).toBe('Pending');
    expect(acmApproveRes.body.case.currentLevel).toBe(2);

    // 4. ZCM approves at level 2, completing the approval chain.
    const zcmApproveRes = await request(app).post(`/cases/${caseId}/approve`).set(as(zcmToken));
    expect(zcmApproveRes.status).toBe(200);
    expect(zcmApproveRes.body.case.status).toBe('Approved');

    // 5. Maker shares the offer with the customer.
    const shareRes = await request(app).post(`/cases/${caseId}/share`).set(as(makerToken));
    expect(shareRes.status).toBe(200);
    expect(shareRes.body.case.status).toBe('Consent');

    // 6. The customer accepts, which opens a ledger entry.
    const responseRes = await request(app)
      .post(`/cases/${caseId}/customer-response`)
      .set(as(makerToken))
      .send({ response: 'accepted' });
    expect(responseRes.status).toBe(200);
    expect(responseRes.body.case.status).toBe('InLedger');

    const ledger = await db.ledgerEntry.findFirst({ where: { caseId } });
    expect(ledger).toBeTruthy();

    // 7. Maker records payments against the ledger until it is fully paid.
    const paymentRes = await request(app)
      .post(`/ledger/${ledger.id}/payments`)
      .set(as(makerToken))
      .send({ payment_date: new Date().toISOString().slice(0, 10), amount: 96000, mode: 'cash' });
    expect(paymentRes.status).toBe(200);

    // 8. The case closes once the ledger is fully paid.
    const finalCaseRes = await request(app).get(`/cases/${caseId}`).set(as(makerToken));
    expect(finalCaseRes.status).toBe(200);
    expect(finalCaseRes.body.case.status).toBe('Closed');
  });
});

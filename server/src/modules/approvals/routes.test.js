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

// L1: ACM or ZCM (OR), L2: NCM (AND) — exercises the full two-level happy path.
const TWO_LEVEL_POLICY = {
  rules: [
    {
      name: 'route',
      component: 'principal',
      when: { all: [{ field: 'principal_waiver', op: '>', value: 0 }] },
      then: [
        { level: 1, designations: ['ACM', 'ZCM'], type: 'OR' },
        { level: 2, designations: ['NCM'], type: 'AND' },
      ],
    },
  ],
};

let db, app, maker, acm, zcm, ncm, makerToken, acmToken, zcmToken, ncmToken, adminToken;

beforeEach(async () => {
  db = createFakeDb();
  app = createApp({ config, db, checkDb: async () => {} });
  const base = { firstName: 'F', lastName: 'L', mobile: '9999999999', passwordHash: 'x' };

  maker = await db.user.create({ data: { ...base, email: 'm@x.test', employeeId: 'M', role: 'maker' } });
  acm = await db.user.create({
    data: { ...base, email: 'acm@x.test', employeeId: 'ACM', role: 'checker', designation: 'ACM' },
  });
  zcm = await db.user.create({
    data: { ...base, email: 'zcm@x.test', employeeId: 'ZCM', role: 'checker', designation: 'ZCM' },
  });
  ncm = await db.user.create({
    data: { ...base, email: 'ncm@x.test', employeeId: 'NCM', role: 'checker', designation: 'NCM' },
  });
  const admin = await db.user.create({ data: { ...base, email: 'a@x.test', employeeId: 'A', role: 'admin' } });

  makerToken = signToken(maker, 'test-secret');
  acmToken = signToken(acm, 'test-secret');
  zcmToken = signToken(zcm, 'test-secret');
  ncmToken = signToken(ncm, 'test-secret');
  adminToken = signToken(admin, 'test-secret');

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
      mobile: '9999999999',
    },
  });
  await db.policy.create({
    data: { version: 1, isActive: true, rulesJson: TWO_LEVEL_POLICY, createdBy: maker.id },
  });
});

async function createSampleCase() {
  const res = await request(app)
    .post('/cases')
    .set(as(makerToken))
    .send({
      loan_id: 'L-1',
      waivers: { principal: 15000, interest: 0, charges: 0 },
      payment_plan: [{ due_date: futureDate(10), amount: 91000 }],
    });
  return res.body.case;
}

describe('role checks', () => {
  it('GET /approvals/pending requires checker', async () => {
    expect((await request(app).get('/approvals/pending').set(as(makerToken))).status).toBe(403);
    expect((await request(app).get('/approvals/pending').set(as(adminToken))).status).toBe(403);
    expect((await request(app).get('/approvals/pending').set(as(acmToken))).status).toBe(200);
  });

  it('decision endpoints require checker', async () => {
    const created = await createSampleCase();
    for (const action of ['approve', 'reject', 'send-back']) {
      const body = action === 'approve' ? {} : { comment: 'x' };
      const res = await request(app).post(`/cases/${created.id}/${action}`).set(as(makerToken)).send(body);
      expect(res.status).toBe(403);
    }
  });

  it('rejects an unauthenticated caller', async () => {
    const res = await request(app).get('/approvals/pending');
    expect(res.status).toBe(401);
  });
});

describe('happy path: two-level approval reaches Approved', () => {
  it('ACM (OR level) approves, then NCM approves the final level', async () => {
    const created = await createSampleCase();

    const pendingForAcm = await request(app).get('/approvals/pending').set(as(acmToken));
    expect(pendingForAcm.body.cases.map((c) => c.id)).toContain(created.id);
    const pendingForZcm = await request(app).get('/approvals/pending').set(as(zcmToken));
    expect(pendingForZcm.body.cases.map((c) => c.id)).toContain(created.id);

    const approve1 = await request(app).post(`/cases/${created.id}/approve`).set(as(acmToken)).send({});
    expect(approve1.status).toBe(200);
    expect(approve1.body.case.status).toBe('Pending');
    expect(approve1.body.case.currentLevel).toBe(2);

    const pendingForZcmAfter = await request(app).get('/approvals/pending').set(as(zcmToken));
    expect(pendingForZcmAfter.body.cases.map((c) => c.id)).not.toContain(created.id);

    const pendingForNcm = await request(app).get('/approvals/pending').set(as(ncmToken));
    expect(pendingForNcm.body.cases.map((c) => c.id)).toContain(created.id);

    const approve2 = await request(app).post(`/cases/${created.id}/approve`).set(as(ncmToken)).send({});
    expect(approve2.status).toBe(200);
    expect(approve2.body.case.status).toBe('Approved');
  });
});

describe('reject', () => {
  it('without a comment is 422', async () => {
    const created = await createSampleCase();
    const res = await request(app).post(`/cases/${created.id}/reject`).set(as(acmToken)).send({});
    expect(res.status).toBe(422);
  });

  it('with a comment rejects the case', async () => {
    const created = await createSampleCase();
    const res = await request(app)
      .post(`/cases/${created.id}/reject`)
      .set(as(acmToken))
      .send({ comment: 'not acceptable' });
    expect(res.status).toBe(200);
    expect(res.body.case.status).toBe('Rejected');
  });
});

describe('send-back', () => {
  it('without a comment is 422', async () => {
    const created = await createSampleCase();
    const res = await request(app).post(`/cases/${created.id}/send-back`).set(as(acmToken)).send({});
    expect(res.status).toBe(422);
  });

  it('with a comment sends the case to Rework', async () => {
    const created = await createSampleCase();
    const res = await request(app)
      .post(`/cases/${created.id}/send-back`)
      .set(as(acmToken))
      .send({ comment: 'need more docs' });
    expect(res.status).toBe(200);
    expect(res.body.case.status).toBe('Rework');
  });
});

describe('self-approval and out-of-turn', () => {
  it('a maker who also checks their own case gets SELF_APPROVAL_NOT_ALLOWED', async () => {
    const created = await createSampleCase();
    await db.settlementCase.update({ where: { id: created.id }, data: { createdBy: acm.id } });
    const res = await request(app).post(`/cases/${created.id}/approve`).set(as(acmToken)).send({});
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('SELF_APPROVAL_NOT_ALLOWED');
  });

  it('a checker at the wrong level gets NOT_YOUR_TURN', async () => {
    const created = await createSampleCase();
    const res = await request(app).post(`/cases/${created.id}/approve`).set(as(ncmToken)).send({});
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('NOT_YOUR_TURN');
  });
});

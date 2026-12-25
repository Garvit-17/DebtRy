import { describe, it, expect, beforeEach } from 'vitest';
import request from 'supertest';
import { createApp } from '../../app.js';
import { createFakeDb } from '../../../test/fakeDb.js';
import { signToken } from '../../middleware/auth.js';
import { SAMPLE_POLICY } from '../policy/sample.js';

const config = {
  CLIENT_ORIGIN: 'http://localhost:5173',
  JWT_SECRET: 'test-secret',
  UPLOAD_DIR: '/tmp/clearx-test-uploads',
};
let db, app, makerToken, checkerToken, adminToken, maker;
const as = (t) => ({ Authorization: `Bearer ${t}` });

function futureDate(daysFromNow) {
  const d = new Date();
  d.setDate(d.getDate() + daysFromNow);
  return d.toISOString().slice(0, 10);
}

const validBody = () => ({
  loan_id: 'L-1',
  waivers: { principal: 15000, interest: 0, charges: 0 },
  payment_plan: [{ due_date: futureDate(10), amount: 91000 }],
  maker_remarks: 'hardship',
});

beforeEach(async () => {
  db = createFakeDb();
  app = createApp({ config, db, checkDb: async () => {} });
  const base = { firstName: 'F', lastName: 'L', mobile: '9999999999', passwordHash: 'x' };
  maker = await db.user.create({
    data: { ...base, email: 'm@x.test', employeeId: 'M', role: 'maker' },
  });
  const checker = await db.user.create({
    data: { ...base, email: 'c@x.test', employeeId: 'C', role: 'checker', designation: 'ACM' },
  });
  const admin = await db.user.create({
    data: { ...base, email: 'a@x.test', employeeId: 'A', role: 'admin' },
  });
  makerToken = signToken(maker, 'test-secret');
  checkerToken = signToken(checker, 'test-secret');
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
    data: { version: 1, isActive: true, rulesJson: SAMPLE_POLICY, createdBy: maker.id },
  });
});

describe('role checks', () => {
  it('only a maker can POST /cases', async () => {
    expect((await request(app).post('/cases').set(as(checkerToken)).send(validBody())).status).toBe(403);
    expect((await request(app).post('/cases').set(as(adminToken)).send(validBody())).status).toBe(403);
    expect((await request(app).post('/cases').send(validBody())).status).toBe(401);
  });

  it('maker, checker, and admin can GET /cases', async () => {
    for (const token of [makerToken, checkerToken, adminToken]) {
      expect((await request(app).get('/cases').set(as(token))).status).toBe(200);
    }
  });

  it('maker, checker, and admin can GET /cases/:id', async () => {
    const created = await request(app).post('/cases').set(as(makerToken)).send(validBody());
    for (const token of [makerToken, checkerToken, adminToken]) {
      expect(
        (await request(app).get(`/cases/${created.body.case.id}`).set(as(token))).status,
      ).toBe(200);
    }
  });

  it('only the creator can PUT /cases/:id to resubmit', async () => {
    const created = await request(app).post('/cases').set(as(makerToken)).send(validBody());
    await db.settlementCase.update({ where: { id: created.body.case.id }, data: { status: 'Rework' } });
    expect(
      (await request(app).put(`/cases/${created.body.case.id}`).set(as(checkerToken)).send(validBody()))
        .status,
    ).toBe(403);
    expect(
      (await request(app).put(`/cases/${created.body.case.id}`).set(as(makerToken)).send(validBody()))
        .status,
    ).toBe(200);
  });

  it('only a maker can POST /cases/:id/documents', async () => {
    const created = await request(app).post('/cases').set(as(makerToken)).send(validBody());
    expect(
      (await request(app).post(`/cases/${created.body.case.id}/documents`).set(as(checkerToken)))
        .status,
    ).toBe(403);
  });
});

describe('POST /cases/preview-route', () => {
  it('returns the computed route without persisting anything', async () => {
    const res = await request(app)
      .post('/cases/preview-route')
      .set(as(makerToken))
      .send({ loan_id: 'L-1', waivers: { principal: 15000, interest: 0, charges: 0 } });
    expect(res.status).toBe(200);
    expect(res.body.levels.map((l) => l.designations)).toEqual([['ACM'], ['ZCM']]);
    expect((await request(app).get('/cases').set(as(makerToken))).body.total).toBe(0);
  });
});

describe('POST /cases', () => {
  it('creates a case and returns it with its route', async () => {
    const res = await request(app).post('/cases').set(as(makerToken)).send(validBody());
    expect(res.status).toBe(201);
    expect(res.body.case.id).toBe('STL-00001');
    expect(res.body.case.status).toBe('Pending');
  });

  it('blocks a second open case on the same loan with 409', async () => {
    await request(app).post('/cases').set(as(makerToken)).send(validBody());
    const res = await request(app).post('/cases').set(as(makerToken)).send(validBody());
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('OPEN_CASE_EXISTS');
  });

  it('400s with field details on invalid rules', async () => {
    const res = await request(app)
      .post('/cases')
      .set(as(makerToken))
      .send({ ...validBody(), waivers: { principal: 0, interest: 0, charges: 0 } });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });
});

describe('GET /cases', () => {
  it('a maker only sees their own cases', async () => {
    await request(app).post('/cases').set(as(makerToken)).send(validBody());
    const res = await request(app).get('/cases').set(as(makerToken));
    expect(res.body.total).toBe(1);
  });
});

describe('POST /cases/:id/documents', () => {
  it('attaches a pdf document', async () => {
    const created = await request(app).post('/cases').set(as(makerToken)).send(validBody());
    const res = await request(app)
      .post(`/cases/${created.body.case.id}/documents`)
      .set(as(makerToken))
      .attach('files', Buffer.from('%PDF-1.4'), { filename: 'doc.pdf', contentType: 'application/pdf' });
    expect(res.status).toBe(201);
    expect(res.body.documents).toHaveLength(1);
  });

  it('rejects a disallowed file type', async () => {
    const created = await request(app).post('/cases').set(as(makerToken)).send(validBody());
    const res = await request(app)
      .post(`/cases/${created.body.case.id}/documents`)
      .set(as(makerToken))
      .attach('files', Buffer.from('bad'), { filename: 'doc.exe', contentType: 'application/octet-stream' });
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('FILE_REJECTED');
  });
});

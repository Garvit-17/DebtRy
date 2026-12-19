import { describe, it, expect, beforeEach } from 'vitest';
import request from 'supertest';
import { createApp } from '../../app.js';
import { createFakeDb } from '../../../test/fakeDb.js';
import { signToken } from '../../middleware/auth.js';

const config = { CLIENT_ORIGIN: 'http://localhost:5173', JWT_SECRET: 'test-secret' };
let db, app, adminToken, makerToken, checkerToken;
const as = (t) => ({ Authorization: `Bearer ${t}` });

const loan = (id, over = {}) => ({
  loanId: id,
  product: 'Personal Loan',
  city: 'Mumbai',
  currentDpd: 10,
  isNpa: false,
  totalPrincipalOutstanding: '125000.50',
  totalInterestDue: '1000.00',
  totalFeesDue: '0.00',
  customerName: 'Rohan Sharma',
  mobile: '9876543210',
  ...over,
});

beforeEach(async () => {
  db = createFakeDb();
  app = createApp({ config, db, checkDb: async () => {} });
  const base = { firstName: 'F', lastName: 'L', mobile: '9999999999', passwordHash: 'x' };
  const admin = await db.user.create({
    data: { ...base, email: 'a@x.test', employeeId: 'A', role: 'admin' },
  });
  const maker = await db.user.create({
    data: { ...base, email: 'm@x.test', employeeId: 'M', role: 'maker' },
  });
  const checker = await db.user.create({
    data: { ...base, email: 'c@x.test', employeeId: 'C', role: 'checker', designation: 'ACM' },
  });
  adminToken = signToken(admin, 'test-secret');
  makerToken = signToken(maker, 'test-secret');
  checkerToken = signToken(checker, 'test-secret');
  await db.loan.create({
    data: loan('LN000001', { customerName: 'Rohan Sharma', city: 'Mumbai' }),
  });
  await db.loan.create({
    data: loan('LN000002', { customerName: 'Priya Verma', city: 'Pune', product: 'Business Loan' }),
  });
});

describe('access control', () => {
  it('checker gets 403; 401 without a token', async () => {
    expect((await request(app).get('/loans').set(as(checkerToken))).status).toBe(403);
    expect((await request(app).get('/loans')).status).toBe(401);
  });
});

describe('GET /loans', () => {
  it('searches by name and filters by product/city', async () => {
    const r = await request(app).get('/loans?search=sharma').set(as(makerToken));
    expect(r.body.items.map((l) => l.loanId)).toEqual(['LN000001']);
    const r2 = await request(app).get('/loans?product=Business Loan&city=Pune').set(as(makerToken));
    expect(r2.body.items.map((l) => l.loanId)).toEqual(['LN000002']);
    expect(r2.body.total).toBe(1);
  });

  it('masks mobile for makers, shows full mobile for admins', async () => {
    const asMaker = await request(app).get('/loans').set(as(makerToken));
    expect(asMaker.body.items[0].mobile).toBe('98******10');
    const asAdmin = await request(app).get('/loans').set(as(adminToken));
    expect(asAdmin.body.items.find((l) => l.loanId === 'LN000001').mobile).toBe('9876543210');
  });

  it('returns money as exact decimal strings', async () => {
    const r = await request(app).get('/loans').set(as(adminToken));
    const l = r.body.items.find((x) => x.loanId === 'LN000001');
    expect(l.totalPrincipalOutstanding).toBe('125000.50');
  });
});

describe('GET /loans/:id', () => {
  it('returns the full record with unmasked mobile', async () => {
    const r = await request(app).get('/loans/LN000001').set(as(makerToken));
    expect(r.status).toBe(200);
    expect(r.body.loan.mobile).toBe('9876543210');
    expect(r.body.loan.openCaseId).toBeNull();
  });

  it('404 for an unknown loan', async () => {
    expect((await request(app).get('/loans/NOPE').set(as(makerToken))).status).toBe(404);
  });

  it('includes collaterals and additional data when present', async () => {
    await db.collateral.create({
      data: {
        loanId: 'LN000001',
        collateralType: 'Vehicle',
        currentMarketValue: '400000.50',
      },
    });
    await db.additionalData.create({ data: { loanId: 'LN000001', guarantorName: 'G' } });

    const r = await request(app).get('/loans/LN000001').set(as(makerToken));
    expect(r.body.loan.collaterals).toHaveLength(1);
    expect(r.body.loan.collaterals[0].currentMarketValue).toBe('400000.50');
    expect(r.body.loan.additionalData.guarantorName).toBe('G');
  });

  it('shows an empty collaterals array and null additional data when neither was ever imported', async () => {
    const r = await request(app).get('/loans/LN000002').set(as(makerToken));
    expect(r.body.loan.collaterals).toEqual([]);
    expect(r.body.loan.additionalData).toBeNull();
  });
});

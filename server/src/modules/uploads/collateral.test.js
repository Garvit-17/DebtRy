import { describe, it, expect, beforeEach } from 'vitest';
import request from 'supertest';
import { createApp } from '../../app.js';
import { createFakeDb } from '../../../test/fakeDb.js';
import { signToken } from '../../middleware/auth.js';

const config = {
  CLIENT_ORIGIN: 'http://localhost:5173',
  JWT_SECRET: 'test-secret',
  UPLOAD_DIR: '/tmp/clearx-test-uploads',
};

const HEADER =
  'loan_id,collateral_type,description,registration_no,original_value,current_market_value,valuation_date,ownership_status,repossession_status,legal_charge_status';

function csv(rows) {
  return [HEADER, ...rows].join('\n');
}

let db, app, adminToken;
const as = (t) => ({ Authorization: `Bearer ${t}` });

async function makeLoan(loanId) {
  await db.loan.create({
    data: {
      loanId,
      product: 'x',
      currentDpd: 0,
      totalPrincipalOutstanding: '1',
      totalInterestDue: '1',
      totalFeesDue: '1',
      customerName: 'x',
      mobile: '9999999999',
    },
  });
}

beforeEach(async () => {
  db = createFakeDb();
  app = createApp({ config, db, checkDb: async () => {} });
  const admin = await db.user.create({
    data: {
      firstName: 'F',
      lastName: 'L',
      mobile: '9999999999',
      passwordHash: 'x',
      email: 'a@x.test',
      employeeId: 'A',
      role: 'admin',
    },
  });
  adminToken = signToken(admin, 'test-secret');
});

const upload = (buf, fileName = 'collateral.csv') =>
  request(app).post('/uploads/collateral').set(as(adminToken)).attach('file', buf, fileName);

describe('collateral upload review', () => {
  it('classifies a valid row as New when the loan exists', async () => {
    await makeLoan('LN000001');
    const r = await upload(Buffer.from(csv(['LN000001,Vehicle,Swift,KA01AB1234,500000,400000,01-01-2024,With customer,Not started,Lien'])));
    expect(r.status).toBe(201);
    expect(r.body.upload).toMatchObject({ totalRows: 1, newRows: 1, failedRows: 0 });
  });

  it('errors when the loan id does not exist', async () => {
    const r = await upload(Buffer.from(csv(['GHOST,Vehicle,Swift,KA01AB1234,500000,400000,01-01-2024,With customer,Not started,Lien'])));
    expect(r.body.upload).toMatchObject({ totalRows: 1, failedRows: 1 });
    const rows = await request(app)
      .get(`/uploads/${r.body.upload.id}/rows`)
      .set(as(adminToken));
    expect(rows.body.items[0].issue).toMatch(/Loan not found; upload loan data first/);
  });

  it('errors on a negative current_market_value', async () => {
    await makeLoan('LN000001');
    const r = await upload(Buffer.from(csv(['LN000001,Vehicle,Swift,KA01AB1234,500000,-400000,01-01-2024,With customer,Not started,Lien'])));
    expect(r.body.upload.failedRows).toBe(1);
  });

  it('accepts two rows for the same loan id without flagging a duplicate', async () => {
    await makeLoan('LN000001');
    const r = await upload(
      Buffer.from(
        csv([
          'LN000001,Vehicle,Swift,KA01AB1234,500000,400000,01-01-2024,With customer,Not started,Lien',
          'LN000001,Gold,Jewellery,,50000,45000,01-01-2024,With customer,Not started,None',
        ]),
      ),
    );
    expect(r.body.upload).toMatchObject({ totalRows: 2, newRows: 2, failedRows: 0 });
  });
});

describe('collateral import replaces per loan', () => {
  async function importCsv(rows) {
    await makeLoan('LN000001');
    const r = await upload(Buffer.from(csv(rows)));
    const id = r.body.upload.id;
    await request(app).post(`/uploads/${id}/import`).set(as(adminToken));
    return id;
  }

  it('stores the valid rows against the loan', async () => {
    await importCsv([
      'LN000001,Vehicle,Swift,KA01AB1234,500000,400000,01-01-2024,With customer,Not started,Lien',
      'LN000001,Gold,Jewellery,,50000,45000,01-01-2024,With customer,Not started,None',
    ]);
    expect(db._collaterals).toHaveLength(2);
    expect(db._collaterals.every((c) => c.loanId === 'LN000001')).toBe(true);
  });

  it('re-importing a different file for the same loan replaces its collaterals', async () => {
    await importCsv([
      'LN000001,Vehicle,Swift,KA01AB1234,500000,400000,01-01-2024,With customer,Not started,Lien',
      'LN000001,Gold,Jewellery,,50000,45000,01-01-2024,With customer,Not started,None',
    ]);
    expect(db._collaterals).toHaveLength(2);

    const r = await upload(
      Buffer.from(csv(['LN000001,Property,Plot 42,,900000,850000,01-01-2024,With customer,Not started,None'])),
    );
    await request(app).post(`/uploads/${r.body.upload.id}/import`).set(as(adminToken));

    expect(db._collaterals).toHaveLength(1);
    expect(db._collaterals[0].collateralType).toBe('Property');
  });

  it('does not touch another loan not present in the re-upload', async () => {
    await importCsv([
      'LN000001,Vehicle,Swift,KA01AB1234,500000,400000,01-01-2024,With customer,Not started,Lien',
    ]);
    await makeLoan('LN000002');
    let r = await upload(
      Buffer.from(csv(['LN000002,Gold,Jewellery,,50000,45000,01-01-2024,With customer,Not started,None'])),
    );
    await request(app).post(`/uploads/${r.body.upload.id}/import`).set(as(adminToken));

    expect(db._collaterals).toHaveLength(2);
    expect(db._collaterals.some((c) => c.loanId === 'LN000001')).toBe(true);
  });
});

describe('collateral template', () => {
  it('downloads an xlsx template', async () => {
    const r = await request(app).get('/uploads/template/collateral').set(as(adminToken));
    expect(r.status).toBe(200);
    expect(r.headers['content-type']).toMatch(/spreadsheet/);
  });
});

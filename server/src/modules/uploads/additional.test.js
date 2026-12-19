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
  'loan_id,guarantor_name,guarantor_mobile,last_contact_date,contact_outcome,legal_case_status,previous_settlement_flag,customer_hardship_reason,remarks';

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

const upload = (buf, fileName = 'additional.csv') =>
  request(app).post('/uploads/additional').set(as(adminToken)).attach('file', buf, fileName);

describe('additional-data upload review', () => {
  it('classifies New for a loan with no existing record, Updated for one with one', async () => {
    await makeLoan('LN000001');
    await makeLoan('LN000002');
    await db.additionalData.create({ data: { loanId: 'LN000002', guarantorName: 'Old' } });

    const r = await upload(
      Buffer.from(
        csv([
          'LN000001,Guarantor One,9000000001,01-01-2024,Promised to pay,Notice sent,N,Job loss,Note',
          'LN000002,Guarantor Two,9000000002,02-01-2024,Not reachable,,Y,,',
        ]),
      ),
    );
    expect(r.body.upload).toMatchObject({ totalRows: 2, newRows: 1, updatedRows: 1, failedRows: 0 });
  });

  it('errors when the loan id does not exist', async () => {
    const r = await upload(
      Buffer.from(csv(['GHOST,Guarantor,9000000001,01-01-2024,Promised to pay,,N,,'])),
    );
    expect(r.body.upload).toMatchObject({ totalRows: 1, failedRows: 1 });
    const rows = await request(app).get(`/uploads/${r.body.upload.id}/rows`).set(as(adminToken));
    expect(rows.body.items[0].issue).toMatch(/Loan not found; upload loan data first/);
  });

  it('errors on a duplicate loan id within the file, mentioning the other row', async () => {
    await makeLoan('LN000001');
    const r = await upload(
      Buffer.from(
        csv([
          'LN000001,Guarantor One,9000000001,01-01-2024,Promised to pay,,N,,',
          'LN000001,Guarantor Two,9000000002,02-01-2024,Not reachable,,N,,',
        ]),
      ),
    );
    expect(r.body.upload.failedRows).toBe(2);
    const rows = await request(app).get(`/uploads/${r.body.upload.id}/rows`).set(as(adminToken));
    expect(rows.body.items[0].issue).toMatch(/row 3/);
    expect(rows.body.items[1].issue).toMatch(/row 2/);
  });

  it('errors on a bad previous_settlement_flag value', async () => {
    await makeLoan('LN000001');
    const r = await upload(
      Buffer.from(csv(['LN000001,Guarantor,9000000001,01-01-2024,Promised to pay,,maybe,,'])),
    );
    expect(r.body.upload.failedRows).toBe(1);
  });
});

describe('additional-data import upserts by loan id', () => {
  it('creates a new record and updates an existing one', async () => {
    await makeLoan('LN000001');
    await makeLoan('LN000002');
    await db.additionalData.create({ data: { loanId: 'LN000002', guarantorName: 'Old' } });

    const r = await upload(
      Buffer.from(
        csv([
          'LN000001,Guarantor One,9000000001,01-01-2024,Promised to pay,,N,,',
          'LN000002,Guarantor Two,9000000002,02-01-2024,Not reachable,,Y,,',
        ]),
      ),
    );
    await request(app).post(`/uploads/${r.body.upload.id}/import`).set(as(adminToken));

    expect(db._additionalData).toHaveLength(2);
    const updated = db._additionalData.find((a) => a.loanId === 'LN000002');
    expect(updated.guarantorName).toBe('Guarantor Two');
  });
});

describe('additional-data template', () => {
  it('downloads an xlsx template', async () => {
    const r = await request(app).get('/uploads/template/additional').set(as(adminToken));
    expect(r.status).toBe(200);
    expect(r.headers['content-type']).toMatch(/spreadsheet/);
  });
});

import { describe, it, expect, beforeEach } from 'vitest';
import path from 'node:path';
import request from 'supertest';
import { createApp } from '../../app.js';
import { createFakeDb } from '../../../test/fakeDb.js';
import { signToken } from '../../middleware/auth.js';

const dataDir = path.join(import.meta.dirname, '../../../../sample-data');
const config = {
  CLIENT_ORIGIN: 'http://localhost:5173',
  JWT_SECRET: 'test-secret',
  UPLOAD_DIR: '/tmp/clearx-test-uploads',
};

let db, app, adminToken, makerToken;
const as = (t) => ({ Authorization: `Bearer ${t}` });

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
  adminToken = signToken(admin, 'test-secret');
  makerToken = signToken(maker, 'test-secret');
});

const upload = (token, file, type = 'loan') =>
  request(app).post(`/uploads/${type}`).set(as(token)).attach('file', path.join(dataDir, file));

describe('access control', () => {
  it('non-admin gets 403 on every uploads endpoint', async () => {
    // No file attached: the role check must reject before multer reads any body.
    const postNoFile = await request(app).post('/uploads/loan').set(as(makerToken));
    expect(postNoFile.status).toBe(403);
    expect((await request(app).get('/uploads').set(as(makerToken))).status).toBe(403);
  });

  it('403 still applies when a file is attached (role check runs first)', async () => {
    const r = await upload(makerToken, 'loans_valid_100.xlsx');
    expect(r.status).toBe(403);
  });
});

describe('GET /uploads/template/:type', () => {
  it('returns an xlsx template; 404 for an unknown type', async () => {
    const r = await request(app).get('/uploads/template/loan').set(as(adminToken));
    expect(r.status).toBe(200);
    expect(r.headers['content-type']).toMatch(/spreadsheet/);
    expect((await request(app).get('/uploads/template/nope').set(as(adminToken))).status).toBe(404);
  });
});

describe('POST /uploads/:type (review)', () => {
  it('reviews a valid file: 100 New, 0 errors, loans table untouched', async () => {
    const r = await upload(adminToken, 'loans_valid_100.xlsx');
    expect(r.status).toBe(201);
    expect(r.body.upload).toMatchObject({
      totalRows: 100,
      newRows: 100,
      updatedRows: 0,
      failedRows: 0,
      status: 'Reviewed',
    });
    expect(db._loans).toHaveLength(0);
  });

  it('an existing loan id is classified Updated on re-upload', async () => {
    await db.loan.create({
      data: {
        loanId: 'LN000001',
        product: 'x',
        currentDpd: 0,
        totalPrincipalOutstanding: '1',
        totalInterestDue: '1',
        totalFeesDue: '1',
        customerName: 'x',
        mobile: '9999999999',
      },
    });
    const r = await upload(adminToken, 'loans_valid_100.xlsx');
    expect(r.body.upload).toMatchObject({ newRows: 99, updatedRows: 1 });
  });

  it('reports the seeded errors for loans_with_errors.xlsx', async () => {
    const r = await upload(adminToken, 'loans_with_errors.xlsx');
    expect(r.body.upload.failedRows).toBe(8);
    expect(r.body.upload.totalRows).toBe(12);
  });

  it('404 for an unknown upload type', async () => {
    expect((await upload(adminToken, 'loans_valid_100.xlsx', 'nope')).status).toBe(404);
  });

  it('422 for an unsupported file type', async () => {
    const r = await request(app)
      .post('/uploads/loan')
      .set(as(adminToken))
      .attach('file', Buffer.from('%PDF-1.4'), 'file.pdf');
    expect(r.status).toBe(422);
    expect(r.body.error.code).toBe('FILE_REJECTED');
  });

  it('writes an UPLOAD_CREATED audit entry', async () => {
    await upload(adminToken, 'loans_valid_100.xlsx');
    expect(db._audit.some((a) => a.action === 'UPLOAD_CREATED')).toBe(true);
  });
});

describe('import', () => {
  async function reviewed(file = 'loans_valid_100.xlsx') {
    const r = await upload(adminToken, file);
    return r.body.upload.id;
  }

  it('imports valid rows, skips errors, updates counts and status', async () => {
    const id = await reviewed('loans_with_errors.xlsx');
    const r = await request(app).post(`/uploads/${id}/import`).set(as(adminToken));
    expect(r.status).toBe(200);
    expect(r.body.upload).toMatchObject({ status: 'Imported', newRows: 4, failedRows: 8 });
    expect(db._loans).toHaveLength(4);
  });

  it('inserts new and updates existing loans by loan id', async () => {
    await db.loan.create({
      data: {
        loanId: 'LN000001',
        product: 'old',
        currentDpd: 0,
        totalPrincipalOutstanding: '1',
        totalInterestDue: '1',
        totalFeesDue: '1',
        customerName: 'old',
        mobile: '9999999999',
      },
    });
    const id = await reviewed();
    await request(app).post(`/uploads/${id}/import`).set(as(adminToken));
    expect(db._loans).toHaveLength(100);
    const updated = db._loans.find((l) => l.loanId === 'LN000001');
    expect(updated.product).not.toBe('old');
  });

  it('double import -> 409 INVALID_STATE, nothing changes', async () => {
    const id = await reviewed();
    await request(app).post(`/uploads/${id}/import`).set(as(adminToken));
    const countBefore = db._loans.length;
    const r = await request(app).post(`/uploads/${id}/import`).set(as(adminToken));
    expect(r.status).toBe(409);
    expect(r.body.error.code).toBe('INVALID_STATE');
    expect(db._loans).toHaveLength(countBefore);
  });

  it('writes an UPLOAD_IMPORTED audit entry', async () => {
    const id = await reviewed();
    await request(app).post(`/uploads/${id}/import`).set(as(adminToken));
    expect(db._audit.some((a) => a.action === 'UPLOAD_IMPORTED')).toBe(true);
  });
});

describe('history, rows and error report', () => {
  it('lists history, rows filtered to errors, and a CSV error report', async () => {
    const r = await upload(adminToken, 'loans_with_errors.xlsx');
    const id = r.body.upload.id;
    const history = await request(app).get('/uploads').set(as(adminToken));
    expect(history.body.items[0].id).toBe(id);

    const errRows = await request(app).get(`/uploads/${id}/rows?result=Error`).set(as(adminToken));
    expect(errRows.body.items).toHaveLength(8);
    expect(errRows.body.items.every((row) => row.result === 'Error')).toBe(true);

    const csv = await request(app).get(`/uploads/${id}/errors.csv`).set(as(adminToken));
    expect(csv.headers['content-type']).toMatch(/text\/csv/);
    expect(csv.text.split('\n')[0]).toBe('row,loan_id,issue');
    expect(csv.text.split('\n')).toHaveLength(10); // header + 8 rows + trailing newline
  });
});

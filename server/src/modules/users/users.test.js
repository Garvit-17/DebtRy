import { describe, it, expect, beforeEach } from 'vitest';
import request from 'supertest';
import { createApp } from '../../app.js';
import { createFakeDb } from '../../../test/fakeDb.js';
import { hashPassword } from '../../lib/password.js';
import { signToken } from '../../middleware/auth.js';

const config = { CLIENT_ORIGIN: 'http://localhost:5173', JWT_SECRET: 'test-secret' };

let db, app, admin, maker, checker, adminToken, makerToken, checkerToken;

async function mk(email, employeeId, role, designation = null) {
  return db.user.create({
    data: {
      firstName: 'F' + employeeId,
      lastName: 'L',
      mobile: '9999999999',
      email,
      employeeId,
      role,
      designation,
      passwordHash: await hashPassword('Passw0rd1'),
    },
  });
}

beforeEach(async () => {
  db = createFakeDb();
  app = createApp({ config, db, checkDb: async () => {} });
  admin = await mk('admin@x.test', 'A1', 'admin');
  maker = await mk('maker@x.test', 'M1', 'maker');
  checker = await mk('acm@x.test', 'C1', 'checker', 'ACM');
  adminToken = signToken(admin, 'test-secret');
  makerToken = signToken(maker, 'test-secret');
  checkerToken = signToken(checker, 'test-secret');
});

const as = (token) => ({ Authorization: `Bearer ${token}` });
const body = (over = {}) => ({
  firstName: 'New',
  lastName: 'User',
  employeeId: 'E900',
  mobile: '9876543210',
  email: 'new@x.test',
  password: 'Passw0rd1',
  role: 'maker',
  ...over,
});

describe('access control', () => {
  it('maker and checker get 403 on every /users endpoint', async () => {
    for (const t of [makerToken, checkerToken]) {
      expect((await request(app).get('/users').set(as(t))).status).toBe(403);
      expect((await request(app).post('/users').set(as(t)).send(body())).status).toBe(403);
      expect((await request(app).put(`/users/${maker.id}`).set(as(t)).send({})).status).toBe(403);
    }
  });
  it('401 without a token', async () => {
    expect((await request(app).get('/users')).status).toBe(401);
  });
});

describe('GET /users', () => {
  it('filters by role and status and paginates', async () => {
    await db.user.update({ where: { id: maker.id }, data: { isActive: false } });
    const r1 = await request(app).get('/users?role=checker&status=active').set(as(adminToken));
    expect(r1.status).toBe(200);
    expect(r1.body.items.map((u) => u.email)).toEqual(['acm@x.test']);
    expect(r1.body.total).toBe(1);
    const r2 = await request(app).get('/users?status=inactive').set(as(adminToken));
    expect(r2.body.items.map((u) => u.email)).toEqual(['maker@x.test']);
    const r3 = await request(app).get('/users?page=1&pageSize=2').set(as(adminToken));
    expect(r3.body.items).toHaveLength(2);
    expect(r3.body.total).toBe(3);
  });

  it('searches name, employee id and email; never returns password data', async () => {
    const r = await request(app).get('/users?search=c1').set(as(adminToken));
    expect(r.body.items.map((u) => u.employeeId)).toEqual(['C1']);
    expect(JSON.stringify(r.body)).not.toMatch(/passwordHash|\$2[aby]\$/);
  });

  it('400 on an invalid filter value', async () => {
    expect((await request(app).get('/users?role=boss').set(as(adminToken))).status).toBe(400);
  });
});

describe('POST /users', () => {
  it('creates a maker (201), hashes the password, audits without secrets', async () => {
    const res = await request(app).post('/users').set(as(adminToken)).send(body());
    expect(res.status).toBe(201);
    expect(res.body.user).toMatchObject({ email: 'new@x.test', role: 'maker', designation: null });
    expect(JSON.stringify(res.body)).not.toMatch(/passwordHash|Passw0rd1/);
    const stored = db._users.find((u) => u.email === 'new@x.test');
    expect(stored.passwordHash).not.toBe('Passw0rd1');
    const entry = db._audit.find((a) => a.action === 'USER_CREATED');
    expect(entry).toMatchObject({ actorId: admin.id, entityType: 'USER', entityId: stored.id });
    expect(JSON.stringify([entry.beforeJson, entry.afterJson])).not.toMatch(/Passw0rd1|\$2[aby]\$/);
  });

  it('409 DUPLICATE naming the field for email and employee id', async () => {
    const e = await request(app)
      .post('/users')
      .set(as(adminToken))
      .send(body({ email: 'maker@x.test' }));
    expect(e.status).toBe(409);
    expect(e.body.error.code).toBe('DUPLICATE');
    expect(e.body.error.details[0].path).toBe('email');
    const id = await request(app)
      .post('/users')
      .set(as(adminToken))
      .send(body({ employeeId: 'M1' }));
    expect(id.status).toBe(409);
    expect(id.body.error.details[0].path).toBe('employeeId');
  });

  it('400 for checker without designation and for weak password', async () => {
    const a = await request(app)
      .post('/users')
      .set(as(adminToken))
      .send(body({ role: 'checker' }));
    expect(a.status).toBe(400);
    expect(a.body.error.details.map((d) => d.path)).toContain('designation');
    const b = await request(app)
      .post('/users')
      .set(as(adminToken))
      .send(body({ password: 'weak' }));
    expect(b.status).toBe(400);
    expect(b.body.error.details.map((d) => d.path)).toContain('password');
  });

  it('reporting manager must exist, be active and exist as a user', async () => {
    const ghost = await request(app)
      .post('/users')
      .set(as(adminToken))
      .send(body({ reportingManagerId: 'nope' }));
    expect(ghost.status).toBe(400);
    expect(ghost.body.error.details[0].path).toBe('reportingManagerId');
    await db.user.update({ where: { id: checker.id }, data: { isActive: false } });
    const inactive = await request(app)
      .post('/users')
      .set(as(adminToken))
      .send(body({ reportingManagerId: checker.id }));
    expect(inactive.status).toBe(400);
    const ok = await request(app)
      .post('/users')
      .set(as(adminToken))
      .send(body({ reportingManagerId: admin.id }));
    expect(ok.status).toBe(201);
    expect(ok.body.user.reportingManagerId).toBe(admin.id);
  });

  it('leaves no user and no audit row when creation fails', async () => {
    await request(app)
      .post('/users')
      .set(as(adminToken))
      .send(body({ email: 'maker@x.test' }));
    expect(db._users).toHaveLength(3);
    expect(db._audit.filter((a) => a.action === 'USER_CREATED')).toHaveLength(0);
  });
});

describe('PUT /users/:id', () => {
  it('updates details, audits before/after, and resets password when given', async () => {
    const res = await request(app)
      .put(`/users/${maker.id}`)
      .set(as(adminToken))
      .send({ firstName: 'Renamed', password: 'Newpass123' });
    expect(res.status).toBe(200);
    expect(res.body.user.firstName).toBe('Renamed');
    const entry = db._audit.find((a) => a.action === 'USER_UPDATED');
    expect(entry.beforeJson.firstName).toBe('FM1');
    expect(entry.afterJson.firstName).toBe('Renamed');
    expect(JSON.stringify([entry.beforeJson, entry.afterJson])).not.toMatch(
      /Newpass123|\$2[aby]\$/,
    );
  });

  it('enforces the designation rule on the merged result', async () => {
    const a = await request(app)
      .put(`/users/${maker.id}`)
      .set(as(adminToken))
      .send({ role: 'checker' });
    expect(a.status).toBe(400);
    const b = await request(app)
      .put(`/users/${checker.id}`)
      .set(as(adminToken))
      .send({ role: 'maker' });
    expect(b.status).toBe(400);
    const c = await request(app)
      .put(`/users/${checker.id}`)
      .set(as(adminToken))
      .send({ role: 'maker', designation: null });
    expect(c.status).toBe(200);
  });

  it('deactivates another user (audited) and blocks their login token', async () => {
    const res = await request(app)
      .put(`/users/${maker.id}`)
      .set(as(adminToken))
      .send({ isActive: false });
    expect(res.status).toBe(200);
    expect(db._audit.some((a) => a.action === 'USER_DEACTIVATED')).toBe(true);
    expect((await request(app).get('/me').set(as(makerToken))).status).toBe(401);
    const back = await request(app)
      .put(`/users/${maker.id}`)
      .set(as(adminToken))
      .send({ isActive: true });
    expect(back.status).toBe(200);
    expect(db._audit.some((a) => a.action === 'USER_REACTIVATED')).toBe(true);
  });

  it('409 CANNOT_DEACTIVATE_SELF', async () => {
    const res = await request(app)
      .put(`/users/${admin.id}`)
      .set(as(adminToken))
      .send({ isActive: false });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('CANNOT_DEACTIVATE_SELF');
  });

  it('404 for an unknown user, 409 for duplicate email, manager cannot be self', async () => {
    expect((await request(app).put('/users/nope').set(as(adminToken)).send({})).status).toBe(404);
    const dup = await request(app)
      .put(`/users/${maker.id}`)
      .set(as(adminToken))
      .send({ email: 'acm@x.test' });
    expect(dup.status).toBe(409);
    const self = await request(app)
      .put(`/users/${maker.id}`)
      .set(as(adminToken))
      .send({ reportingManagerId: maker.id });
    expect(self.status).toBe(400);
  });
});

import { describe, it, expect } from 'vitest';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import { createApp } from '../../app.js';
import { createFakeDb } from '../../../test/fakeDb.js';
import { hashPassword } from '../../lib/password.js';

const config = { CLIENT_ORIGIN: 'http://localhost:5173', JWT_SECRET: 'test-secret' };

async function setup() {
  const db = createFakeDb();
  const base = { firstName: 'A', lastName: 'B', mobile: '9999999999', isActive: true };
  const passwordHash = await hashPassword('Passw0rd1');
  await db.user.create({
    data: { ...base, email: 'maker@x.test', employeeId: 'M1', role: 'maker', passwordHash },
  });
  await db.user.create({
    data: {
      ...base,
      email: 'acm@x.test',
      employeeId: 'C1',
      role: 'checker',
      designation: 'ACM',
      passwordHash,
    },
  });
  await db.user.create({
    data: {
      ...base,
      email: 'off@x.test',
      employeeId: 'M2',
      role: 'maker',
      isActive: false,
      passwordHash,
    },
  });
  const app = createApp({ config, db, checkDb: async () => {} });
  return { db, app };
}

const login = (app, email, password) => request(app).post('/auth/login').send({ email, password });

describe('POST /auth/login', () => {
  it('returns a token and the user profile on success', async () => {
    const { app } = await setup();
    const res = await login(app, 'acm@x.test', 'Passw0rd1');
    expect(res.status).toBe(200);
    expect(res.body.user).toMatchObject({
      email: 'acm@x.test',
      role: 'checker',
      designation: 'ACM',
    });
    expect(JSON.stringify(res.body)).not.toMatch(/passwordHash|password_hash|\$2[aby]\$/);
    const claims = jwt.verify(res.body.token, 'test-secret');
    expect(claims).toMatchObject({ role: 'checker', designation: 'ACM' });
    expect(claims.sub).toBe(res.body.user.id);
    expect(claims.exp - claims.iat).toBe(8 * 60 * 60);
  });

  it('is case-insensitive on email', async () => {
    const { app } = await setup();
    const res = await login(app, 'MAKER@X.TEST', 'Passw0rd1');
    expect(res.status).toBe(200);
  });

  it('wrong password and unknown email give the same 401', async () => {
    const { app } = await setup();
    const wrong = await login(app, 'maker@x.test', 'Wrong123');
    const unknown = await login(app, 'nobody@x.test', 'Passw0rd1');
    for (const r of [wrong, unknown]) {
      expect(r.status).toBe(401);
      expect(r.body.error.code).toBe('INVALID_CREDENTIALS');
    }
    expect(wrong.body.error.message).toBe(unknown.body.error.message);
  });

  it('inactive user with correct credentials gets 403 USER_INACTIVE and no token', async () => {
    const { app } = await setup();
    const res = await login(app, 'off@x.test', 'Passw0rd1');
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('USER_INACTIVE');
    expect(res.body.token).toBeUndefined();
  });

  it('inactive user with a wrong password still gets the generic 401', async () => {
    const { app } = await setup();
    const res = await login(app, 'off@x.test', 'Wrong123');
    expect(res.status).toBe(401);
  });

  it('400 on missing or invalid fields', async () => {
    const { app } = await setup();
    for (const body of [{}, { email: 'not-an-email', password: 'x' }, { email: 'a@b.co' }]) {
      const res = await request(app).post('/auth/login').send(body);
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('VALIDATION_ERROR');
    }
  });

  it('audits LOGIN_SUCCESS and LOGIN_FAILED without any password', async () => {
    const { app, db } = await setup();
    await login(app, 'maker@x.test', 'Passw0rd1');
    await login(app, 'maker@x.test', 'Wrong123');
    await login(app, 'nobody@x.test', 'Wrong123');
    const actions = db._audit.map((a) => a.action);
    expect(actions).toEqual(['LOGIN_SUCCESS', 'LOGIN_FAILED', 'LOGIN_FAILED']);
    expect(db._audit[0].actorId).not.toBeNull();
    expect(db._audit[1].actorId).toBeNull();
    expect(db._audit[2].afterJson).toMatchObject({ email: 'nobody@x.test' });
    expect(JSON.stringify(db._audit.map((a) => [a.beforeJson, a.afterJson]))).not.toMatch(
      /Wrong123|Passw0rd1/,
    );
  });
});

describe('GET /me', () => {
  it('returns the signed-in profile without secrets', async () => {
    const { app } = await setup();
    const { body } = await login(app, 'maker@x.test', 'Passw0rd1');
    const res = await request(app).get('/me').set('Authorization', `Bearer ${body.token}`);
    expect(res.status).toBe(200);
    expect(res.body.user).toMatchObject({ email: 'maker@x.test', role: 'maker' });
    expect(JSON.stringify(res.body)).not.toMatch(/passwordHash|\$2[aby]\$/);
  });

  it('401 without a token', async () => {
    const { app } = await setup();
    expect((await request(app).get('/me')).status).toBe(401);
  });

  it('401 after the user is deactivated', async () => {
    const { app, db } = await setup();
    const { body } = await login(app, 'maker@x.test', 'Passw0rd1');
    await db.user.update({ where: { id: body.user.id }, data: { isActive: false } });
    const res = await request(app).get('/me').set('Authorization', `Bearer ${body.token}`);
    expect(res.status).toBe(401);
  });
});

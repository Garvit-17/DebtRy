import { describe, it, expect } from 'vitest';
import express from 'express';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import { authenticate } from './auth.js';
import { requireRole } from './requireRole.js';
import { errorHandler } from './errorHandler.js';
import { createFakeDb } from '../../test/fakeDb.js';

const SECRET = 'test-secret';

async function setup() {
  const db = createFakeDb();
  const maker = await db.user.create({
    data: { email: 'm@x.test', employeeId: 'E1', role: 'maker', passwordHash: 'x' },
  });
  const app = express();
  app.get('/whoami', authenticate({ db, secret: SECRET }), (req, res) => res.json(req.user));
  app.get('/admin-only', authenticate({ db, secret: SECRET }), requireRole('admin'), (_req, res) =>
    res.json({ ok: true }),
  );
  app.use(errorHandler);
  const token = (payload = {}, opts = {}) =>
    jwt.sign({ sub: maker.id, role: 'maker', ...payload }, SECRET, { expiresIn: '1h', ...opts });
  return { db, app, maker, token };
}

describe('authenticate', () => {
  it('401 when the token is missing', async () => {
    const { app } = await setup();
    const res = await request(app).get('/whoami');
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('UNAUTHENTICATED');
  });

  it('401 for a malformed token and for a bad signature', async () => {
    const { app, maker } = await setup();
    const bad = jwt.sign({ sub: maker.id }, 'other-secret');
    for (const h of ['Bearer nonsense', `Bearer ${bad}`, 'Basic abc']) {
      const res = await request(app).get('/whoami').set('Authorization', h);
      expect(res.status).toBe(401);
      expect(res.body.error.code).toBe('UNAUTHENTICATED');
    }
  });

  it('401 when the token is expired', async () => {
    const { app, token } = await setup();
    const res = await request(app)
      .get('/whoami')
      .set('Authorization', `Bearer ${token({}, { expiresIn: '-10s' })}`);
    expect(res.status).toBe(401);
  });

  it('401 when the user no longer exists or is inactive', async () => {
    const { app, db, maker, token } = await setup();
    await db.user.update({ where: { id: maker.id }, data: { isActive: false } });
    const res = await request(app).get('/whoami').set('Authorization', `Bearer ${token()}`);
    expect(res.status).toBe(401);
    const ghost = await request(app)
      .get('/whoami')
      .set('Authorization', `Bearer ${token({ sub: 'missing' })}`);
    expect(ghost.status).toBe(401);
  });

  it('attaches the user (loaded from the database) on success', async () => {
    const { app, token } = await setup();
    const res = await request(app).get('/whoami').set('Authorization', `Bearer ${token()}`);
    expect(res.status).toBe(200);
    expect(res.body.role).toBe('maker');
    expect(res.body).not.toHaveProperty('passwordHash');
  });
});

describe('requireRole', () => {
  it('403 FORBIDDEN when the role is not allowed', async () => {
    const { app, token } = await setup();
    const res = await request(app).get('/admin-only').set('Authorization', `Bearer ${token()}`);
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('FORBIDDEN');
  });
});

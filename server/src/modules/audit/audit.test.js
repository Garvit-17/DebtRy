import { describe, it, expect, beforeEach } from 'vitest';
import request from 'supertest';
import { createApp } from '../../app.js';
import { createFakeDb } from '../../../test/fakeDb.js';
import { signToken } from '../../middleware/auth.js';
import { audit } from '../../lib/audit.js';

const config = { CLIENT_ORIGIN: 'http://localhost:5173', JWT_SECRET: 'test-secret' };
let db, app, adminToken, makerToken, admin, maker;
const as = (t) => ({ Authorization: `Bearer ${t}` });

beforeEach(async () => {
  db = createFakeDb();
  app = createApp({ config, db, checkDb: async () => {} });
  const base = { firstName: 'F', lastName: 'L', mobile: '9999999999', passwordHash: 'x' };
  admin = await db.user.create({
    data: { ...base, email: 'a@x.test', employeeId: 'A', role: 'admin' },
  });
  maker = await db.user.create({
    data: { ...base, email: 'm@x.test', employeeId: 'M', role: 'maker' },
  });
  adminToken = signToken(admin, 'test-secret');
  makerToken = signToken(maker, 'test-secret');
  await audit(db, {
    actorId: admin.id,
    action: 'USER_CREATED',
    entityType: 'USER',
    entityId: 'u1',
  });
  await audit(db, {
    actorId: admin.id,
    action: 'USER_UPDATED',
    entityType: 'USER',
    entityId: 'u1',
  });
  await audit(db, {
    actorId: admin.id,
    action: 'CASE_CREATED',
    entityType: 'CASE',
    entityId: 'STL-1',
  });
});

describe('GET /audit', () => {
  it('403 for non-admins and 401 without a token', async () => {
    expect((await request(app).get('/audit').set(as(makerToken))).status).toBe(403);
    expect((await request(app).get('/audit')).status).toBe(401);
  });

  it('lists newest first with serialisable ids', async () => {
    const res = await request(app).get('/audit').set(as(adminToken));
    expect(res.status).toBe(200);
    expect(res.body.items.map((i) => i.action)).toEqual([
      'CASE_CREATED',
      'USER_UPDATED',
      'USER_CREATED',
    ]);
    expect(res.body.total).toBe(3);
    expect(typeof res.body.items[0].id).toBe('string');
  });

  it('filters by entity type and entity id', async () => {
    const res = await request(app).get('/audit?entity_type=USER&entity_id=u1').set(as(adminToken));
    expect(res.body.items.map((i) => i.action)).toEqual(['USER_UPDATED', 'USER_CREATED']);
  });

  it('paginates', async () => {
    const res = await request(app).get('/audit?page=2&pageSize=2').set(as(adminToken));
    expect(res.body.items).toHaveLength(1);
    expect(res.body.items[0].action).toBe('USER_CREATED');
  });
});

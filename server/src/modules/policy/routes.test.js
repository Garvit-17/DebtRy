import { describe, it, expect, beforeEach } from 'vitest';
import request from 'supertest';
import { createApp } from '../../app.js';
import { createFakeDb } from '../../../test/fakeDb.js';
import { signToken } from '../../middleware/auth.js';

const config = { CLIENT_ORIGIN: 'http://localhost:5173', JWT_SECRET: 'test-secret' };
let db, app, adminToken, makerToken;
const as = (t) => ({ Authorization: `Bearer ${t}` });

const VALID_POLICY = {
  rules: [
    {
      name: 'Principal waiver',
      component: 'principal',
      when: {
        all: [
          { field: 'principal_waiver', op: '<=', value: 20000 },
          { field: 'principal_waiver_pct', op: '<=', value: 20 },
        ],
      },
      then: [
        { level: 1, designations: ['ACM'], type: 'AND' },
        { level: 2, designations: ['ZCM'], type: 'AND' },
      ],
      else: [{ level: 1, designations: ['CEO'], type: 'AND' }],
    },
  ],
};

const sampleFacts = {
  principal_outstanding: 100000,
  interest_due: 50000,
  fees_due: 10000,
  principal_waiver: 15000,
  interest_waiver: 0,
  charges_waiver: 0,
  current_dpd: 0,
  is_npa: false,
};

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

describe('admin-only guard', () => {
  it('blocks a maker from every /policy endpoint', async () => {
    const calls = [
      () => request(app).put('/policy').set(as(makerToken)).send({ rules_json: VALID_POLICY }),
      () => request(app).get('/policy').set(as(makerToken)),
      () => request(app).get('/policy/versions').set(as(makerToken)),
      () =>
        request(app)
          .post('/policy/preview')
          .set(as(makerToken))
          .send({ rules_json: VALID_POLICY, sample: sampleFacts }),
      () => request(app).get('/policy/sample').set(as(makerToken)),
    ];
    for (const call of calls) {
      const r = await call();
      expect(r.status).toBe(403);
      expect(r.body.error.code).toBe('FORBIDDEN');
    }
  });
});

describe('PUT /policy', () => {
  it('saves a policy and returns its version', async () => {
    const r = await request(app)
      .put('/policy')
      .set(as(adminToken))
      .send({ rules_json: VALID_POLICY, source_text: 'draft notes' });
    expect(r.status).toBe(200);
    expect(r.body.policy.version).toBe(1);
    expect(r.body.policy.isActive).toBe(true);
  });

  it('rejects an invalid policy with field-level errors', async () => {
    const bad = { rules: [{ ...VALID_POLICY.rules[0], component: 'late_fee' }] };
    const r = await request(app).put('/policy').set(as(adminToken)).send({ rules_json: bad });
    expect(r.status).toBe(400);
    expect(r.body.error.code).toBe('VALIDATION_ERROR');
    expect(r.body.error.details.length).toBeGreaterThan(0);
  });
});

describe('GET /policy and /policy/versions', () => {
  it('404s before any policy is saved, then returns it after saving twice', async () => {
    const before = await request(app).get('/policy').set(as(adminToken));
    expect(before.status).toBe(404);

    await request(app).put('/policy').set(as(adminToken)).send({ rules_json: VALID_POLICY });
    await request(app).put('/policy').set(as(adminToken)).send({ rules_json: VALID_POLICY });

    const active = await request(app).get('/policy').set(as(adminToken));
    expect(active.body.policy.version).toBe(2);

    const versions = await request(app).get('/policy/versions').set(as(adminToken));
    expect(versions.body.items.map((v) => v.version)).toEqual([2, 1]);
  });
});

describe('POST /policy/preview', () => {
  it('returns the computed route without saving', async () => {
    const r = await request(app)
      .post('/policy/preview')
      .set(as(adminToken))
      .send({ rules_json: VALID_POLICY, sample: sampleFacts });
    expect(r.status).toBe(200);
    expect(r.body.levels).toEqual([
      { level: 1, designations: ['ACM'], type: 'AND' },
      { level: 2, designations: ['ZCM'], type: 'AND' },
    ]);
    const after = await request(app).get('/policy').set(as(adminToken));
    expect(after.status).toBe(404);
  });
});

describe('GET /policy/sample', () => {
  it('returns a valid sample policy without saving it', async () => {
    const r = await request(app).get('/policy/sample').set(as(adminToken));
    expect(r.status).toBe(200);
    expect(r.body.rules_json.rules.length).toBeGreaterThan(0);
    const after = await request(app).get('/policy').set(as(adminToken));
    expect(after.status).toBe(404);
  });
});

import { describe, it, expect, beforeEach } from 'vitest';
import { createFakeDb } from '../../../test/fakeDb.js';
import { savePolicy, getActivePolicy, listPolicyVersions, previewPolicy } from './service.js';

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

const INVALID_POLICY = {
  rules: [{ ...VALID_POLICY.rules[0], component: 'late_fee' }],
};

let db, admin;

beforeEach(async () => {
  db = createFakeDb();
  admin = await db.user.create({
    data: {
      firstName: 'A',
      lastName: 'Admin',
      mobile: '9999999999',
      email: 'admin@x.test',
      employeeId: 'A1',
      role: 'admin',
      passwordHash: 'x',
    },
  });
});

describe('savePolicy', () => {
  it('saves twice and yields versions 1 and 2, only the second active', async () => {
    const p1 = await savePolicy(db, admin, { rulesJson: VALID_POLICY, sourceText: 'v1' });
    expect(p1.version).toBe(1);
    expect(p1.isActive).toBe(true);

    const p2 = await savePolicy(db, admin, { rulesJson: VALID_POLICY, sourceText: 'v2' });
    expect(p2.version).toBe(2);
    expect(p2.isActive).toBe(true);

    const all = await db.policy.findMany({});
    expect(all.find((p) => p.version === 1).isActive).toBe(false);
    expect(all.find((p) => p.version === 2).isActive).toBe(true);
  });

  it('rejects an invalid rules_json and creates no row', async () => {
    await expect(savePolicy(db, admin, { rulesJson: INVALID_POLICY })).rejects.toThrow();
    expect(await db.policy.findMany({})).toHaveLength(0);
  });

  it('leaves the previously active version unchanged after a rejected save', async () => {
    await savePolicy(db, admin, { rulesJson: VALID_POLICY });
    await expect(savePolicy(db, admin, { rulesJson: INVALID_POLICY })).rejects.toThrow();
    const active = (await db.policy.findMany({})).find((p) => p.isActive);
    expect(active.version).toBe(1);
  });

  it('writes a POLICY_SAVED audit entry in the same transaction', async () => {
    const saved = await savePolicy(db, admin, { rulesJson: VALID_POLICY });
    const entries = await db.auditLog.findMany({ where: { entityType: 'POLICY' } });
    expect(entries).toHaveLength(1);
    expect(entries[0].action).toBe('POLICY_SAVED');
    expect(entries[0].entityId).toBe(String(saved.version));
  });
});

describe('getActivePolicy / listPolicyVersions', () => {
  it('throws a not-found error when no policy has ever been saved', async () => {
    await expect(getActivePolicy(db)).rejects.toThrow();
  });

  it('returns the active policy after a save', async () => {
    await savePolicy(db, admin, { rulesJson: VALID_POLICY });
    const active = await getActivePolicy(db);
    expect(active.version).toBe(1);
    expect(active.isActive).toBe(true);
  });

  it('lists versions newest first with correct isActive flags', async () => {
    await savePolicy(db, admin, { rulesJson: VALID_POLICY });
    await savePolicy(db, admin, { rulesJson: VALID_POLICY });
    const versions = await listPolicyVersions(db);
    expect(versions.map((v) => v.version)).toEqual([2, 1]);
    expect(versions.map((v) => v.isActive)).toEqual([true, false]);
  });
});

describe('previewPolicy', () => {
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

  it('returns the engine-computed route without creating a policy row', async () => {
    const result = await previewPolicy(VALID_POLICY, sampleFacts);
    expect(result.levels).toEqual([
      { level: 1, designations: ['ACM'], type: 'AND' },
      { level: 2, designations: ['ZCM'], type: 'AND' },
    ]);
    expect(await db.policy.findMany({})).toHaveLength(0);
  });

  it('rejects an invalid rules_json the same way savePolicy would', async () => {
    await expect(previewPolicy(INVALID_POLICY, sampleFacts)).rejects.toThrow();
  });
});

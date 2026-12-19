import { describe, it, expect } from 'vitest';
import { audit } from './audit.js';
import { createFakeDb } from '../../test/fakeDb.js';

describe('audit()', () => {
  it('writes one row with the given fields', async () => {
    const db = createFakeDb();
    await audit(db, {
      actorId: 'u1',
      action: 'USER_CREATED',
      entityType: 'USER',
      entityId: 'u2',
      after: { email: 'a@b.c' },
    });
    expect(db._audit).toHaveLength(1);
    expect(db._audit[0]).toMatchObject({
      actorId: 'u1',
      action: 'USER_CREATED',
      entityType: 'USER',
      entityId: 'u2',
      afterJson: { email: 'a@b.c' },
    });
  });

  it('strips password and passwordHash, including nested, from before and after', async () => {
    const db = createFakeDb();
    await audit(db, {
      actorId: null,
      action: 'X',
      entityType: 'USER',
      entityId: '1',
      before: { password: 'secret', name: 'A' },
      after: { passwordHash: 'h', nested: { password: 'p', ok: 1 } },
    });
    const row = db._audit[0];
    expect(JSON.stringify([row.beforeJson, row.afterJson])).not.toMatch(/secret|"h"|"p"/);
    expect(row.beforeJson).toEqual({ name: 'A' });
    expect(row.afterJson).toEqual({ nested: { ok: 1 } });
  });

  it('stores entityId as a string and allows a null actor', async () => {
    const db = createFakeDb();
    await audit(db, { actorId: null, action: 'LOGIN_FAILED', entityType: 'USER', entityId: 5 });
    expect(db._audit[0].entityId).toBe('5');
    expect(db._audit[0].actorId).toBeNull();
  });

  it('is rolled back with its transaction', async () => {
    const db = createFakeDb();
    await expect(
      db.$transaction(async (tx) => {
        await audit(tx, { actorId: null, action: 'A', entityType: 'T', entityId: '1' });
        throw new Error('boom');
      }),
    ).rejects.toThrow('boom');
    expect(db._audit).toHaveLength(0);
  });
});

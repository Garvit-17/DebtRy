import { describe, it, expect } from 'vitest';
import { createFakeDb } from '../../../test/fakeDb.js';
import { lockCase } from './lockCase.js';

describe('lockCase', () => {
  it('resolves without error against fakeDb (documented no-op)', async () => {
    const db = createFakeDb();
    await expect(db.$transaction((tx) => lockCase(tx, 'STL-00001'))).resolves.toBeUndefined();
  });
});

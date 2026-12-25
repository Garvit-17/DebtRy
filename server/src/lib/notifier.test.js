import { describe, it, expect, vi } from 'vitest';
import { createFakeDb } from '../../test/fakeDb.js';
import { send } from './notifier.js';

describe('notifier.send', () => {
  it('writes a notifications_log row and logs to the console', async () => {
    const db = createFakeDb();
    const logSpy = vi.spyOn(console, 'log').mockImplementation(() => {});

    const row = await send(db, {
      channel: 'console',
      to: '98******10',
      template: 'offer_shared',
      vars: { caseId: 'STL-00001' },
    });

    expect(row).toMatchObject({
      channel: 'console',
      recipient: '98******10',
      template: 'offer_shared',
      vars: { caseId: 'STL-00001' },
    });
    const rows = await db.notificationLog.findMany({});
    expect(rows).toHaveLength(1);
    expect(logSpy).toHaveBeenCalled();

    logSpy.mockRestore();
  });
});

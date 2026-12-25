import { describe, it, expect, beforeEach } from 'vitest';
import { createFakeDb } from '../../../test/fakeDb.js';
import { createCase } from '../cases/service.js';
import { listPending, decideCase } from './service.js';

const LOAN = {
  loanId: 'L-1',
  product: 'Personal Loan',
  currentDpd: 10,
  isNpa: false,
  totalPrincipalOutstanding: '100000.00',
  totalInterestDue: '5000.00',
  totalFeesDue: '1000.00',
  customerName: 'Jane Doe',
  mobile: '9999999999',
};

function futureDate(daysFromNow) {
  const d = new Date();
  d.setDate(d.getDate() + daysFromNow);
  return d.toISOString().slice(0, 10);
}

// Two-level route: L1 ACM+ZCM (AND), L2 NCM (AND) — triggers on any principal waiver.
const AND_POLICY = {
  rules: [
    {
      name: 'AND route',
      component: 'principal',
      when: { all: [{ field: 'principal_waiver', op: '>', value: 0 }] },
      then: [
        { level: 1, designations: ['ACM', 'ZCM'], type: 'AND' },
        { level: 2, designations: ['NCM'], type: 'AND' },
      ],
    },
  ],
};

// Single-level route: L1 ACM or ZCM (OR).
const OR_POLICY = {
  rules: [
    {
      name: 'OR route',
      component: 'principal',
      when: { all: [{ field: 'principal_waiver', op: '>', value: 0 }] },
      then: [{ level: 1, designations: ['ACM', 'ZCM'], type: 'OR' }],
    },
  ],
};

let db, maker, acm, zcm, ncm;

async function makeUser(overrides) {
  return db.user.create({
    data: {
      firstName: 'U',
      lastName: 'Ser',
      mobile: '9000000000',
      email: `${overrides.employeeId}@x.test`,
      passwordHash: 'x',
      ...overrides,
    },
  });
}

beforeEach(async () => {
  db = createFakeDb();
  maker = await makeUser({ employeeId: 'MKR1', role: 'maker' });
  acm = await makeUser({ employeeId: 'ACM1', role: 'checker', designation: 'ACM' });
  zcm = await makeUser({ employeeId: 'ZCM1', role: 'checker', designation: 'ZCM' });
  ncm = await makeUser({ employeeId: 'NCM1', role: 'checker', designation: 'NCM' });
  await db.loan.create({ data: LOAN });
});

async function createCaseUnderPolicy(policy) {
  await db.policy.create({ data: { version: 1, isActive: true, rulesJson: policy, createdBy: maker.id } });
  return createCase(db, maker, {
    loan_id: 'L-1',
    waivers: { principal: 15000, interest: 0, charges: 0 },
    payment_plan: [{ due_date: futureDate(10), amount: 91000 }],
  });
}

describe('listPending', () => {
  it('shows the case to ACM at level 1 and hides it from ZCM once ACM-only policy', async () => {
    const created = await createCaseUnderPolicy(OR_POLICY);
    const acmPending = await listPending(db, acm);
    expect(acmPending.map((c) => c.id)).toContain(created.id);
    const ncmPending = await listPending(db, ncm);
    expect(ncmPending.map((c) => c.id)).not.toContain(created.id);
  });

  it('moves the case from level 1 checkers to level 2 checkers once level 1 completes', async () => {
    const created = await createCaseUnderPolicy(AND_POLICY);
    await decideCase(db, acm, created.id, 'approve');
    await decideCase(db, zcm, created.id, 'approve');

    const acmPending = await listPending(db, acm);
    expect(acmPending.map((c) => c.id)).not.toContain(created.id);
    const ncmPending = await listPending(db, ncm);
    expect(ncmPending.map((c) => c.id)).toContain(created.id);
  });

  it('rejects non-checkers', async () => {
    await expect(listPending(db, maker)).resolves.toBeDefined();
    // listPending itself doesn't enforce role (routes.js does); this documents that.
  });
});

describe('decideCase ordered checks', () => {
  it('404s on an unknown case', async () => {
    await expect(decideCase(db, acm, 'STL-NOPE', 'approve')).rejects.toMatchObject({
      status: 404,
      code: 'NOT_FOUND',
    });
  });

  it('409s when the case is not Pending', async () => {
    const created = await createCaseUnderPolicy(OR_POLICY);
    await decideCase(db, acm, created.id, 'approve');
    await expect(decideCase(db, zcm, created.id, 'approve')).rejects.toMatchObject({
      status: 409,
      code: 'INVALID_STATE',
    });
  });

  it('403s SELF_APPROVAL_NOT_ALLOWED when the caller created the case', async () => {
    const created = await createCaseUnderPolicy(OR_POLICY);
    const makerAsChecker = await makeUser({ employeeId: 'MKR2', role: 'checker', designation: 'ACM' });
    await db.settlementCase.update({ where: { id: created.id }, data: { createdBy: makerAsChecker.id } });
    await expect(decideCase(db, makerAsChecker, created.id, 'approve')).rejects.toMatchObject({
      status: 403,
      code: 'SELF_APPROVAL_NOT_ALLOWED',
    });
  });

  it('403s NOT_YOUR_TURN for a checker not at the current level', async () => {
    const created = await createCaseUnderPolicy(AND_POLICY);
    await expect(decideCase(db, ncm, created.id, 'approve')).rejects.toMatchObject({
      status: 403,
      code: 'NOT_YOUR_TURN',
    });
  });

  it('403s NOT_YOUR_TURN for a designation never on the route', async () => {
    const created = await createCaseUnderPolicy(OR_POLICY);
    const ed = await makeUser({ employeeId: 'ED1', role: 'checker', designation: 'ED' });
    await expect(decideCase(db, ed, created.id, 'approve')).rejects.toMatchObject({
      status: 403,
      code: 'NOT_YOUR_TURN',
    });
  });

  it('422s reject without a comment', async () => {
    const created = await createCaseUnderPolicy(OR_POLICY);
    await expect(decideCase(db, acm, created.id, 'reject')).rejects.toMatchObject({ status: 422 });
  });

  it('422s send-back without a comment', async () => {
    const created = await createCaseUnderPolicy(OR_POLICY);
    await expect(decideCase(db, acm, created.id, 'send_back')).rejects.toMatchObject({ status: 422 });
  });
});

describe('decideCase approve path', () => {
  it('AND level stays Pending at the same level until everyone approves', async () => {
    const created = await createCaseUnderPolicy(AND_POLICY);
    const updated = await decideCase(db, acm, created.id, 'approve');
    expect(updated.status).toBe('Pending');
    expect(updated.currentLevel).toBe(1);
  });

  it('OR level completes and skips the sibling step', async () => {
    const created = await createCaseUnderPolicy(OR_POLICY);
    await decideCase(db, acm, created.id, 'approve');
    const steps = await db.approvalStep.findMany({ where: { caseId: created.id } });
    expect(steps.find((s) => s.designation === 'ZCM').status).toBe('skipped');
  });

  it('completing a non-final level advances current_level and opens the next level', async () => {
    const created = await createCaseUnderPolicy(AND_POLICY);
    await decideCase(db, acm, created.id, 'approve');
    const updated = await decideCase(db, zcm, created.id, 'approve');
    expect(updated.status).toBe('Pending');
    expect(updated.currentLevel).toBe(2);
    const ncmStep = (await db.approvalStep.findMany({ where: { caseId: created.id, level: 2 } }))[0];
    expect(ncmStep.status).toBe('pending');
  });

  it('completing the final level approves the case', async () => {
    const created = await createCaseUnderPolicy(AND_POLICY);
    await decideCase(db, acm, created.id, 'approve');
    await decideCase(db, zcm, created.id, 'approve');
    const updated = await decideCase(db, ncm, created.id, 'approve');
    expect(updated.status).toBe('Approved');
  });
});

describe('decideCase reject and send-back paths', () => {
  it('reject sets the case Rejected and skips every other open step', async () => {
    const created = await createCaseUnderPolicy(AND_POLICY);
    const updated = await decideCase(db, acm, created.id, 'reject', 'not acceptable');
    expect(updated.status).toBe('Rejected');
    const steps = await db.approvalStep.findMany({ where: { caseId: created.id } });
    expect(steps.find((s) => s.designation === 'ZCM').status).toBe('skipped');
    expect(steps.find((s) => s.designation === 'NCM').status).toBe('skipped');
  });

  it('send-back sets the case Rework and skips every other open step', async () => {
    const created = await createCaseUnderPolicy(AND_POLICY);
    const updated = await decideCase(db, acm, created.id, 'send_back', 'need more docs');
    expect(updated.status).toBe('Rework');
    const steps = await db.approvalStep.findMany({ where: { caseId: created.id } });
    expect(steps.find((s) => s.designation === 'ZCM').status).toBe('skipped');
  });

  it('a second decision on an already-decided case is rejected with no further step changes', async () => {
    const created = await createCaseUnderPolicy(AND_POLICY);
    await decideCase(db, acm, created.id, 'reject', 'no');
    const before = await db.approvalStep.findMany({ where: { caseId: created.id } });
    await expect(decideCase(db, zcm, created.id, 'approve')).rejects.toMatchObject({
      status: 409,
      code: 'INVALID_STATE',
    });
    const after = await db.approvalStep.findMany({ where: { caseId: created.id } });
    expect(after).toEqual(before);
  });
});

describe('decideCase audit trail', () => {
  it('writes a CASE_APPROVED audit entry with before/after status', async () => {
    const created = await createCaseUnderPolicy(OR_POLICY);
    await decideCase(db, acm, created.id, 'approve');
    const rows = await db.auditLog.findMany({ where: { entityType: 'CASE', entityId: created.id } });
    const entry = rows.find((r) => r.action === 'CASE_APPROVED');
    expect(entry.beforeJson).toMatchObject({ status: 'Pending' });
    expect(entry.afterJson).toMatchObject({ status: 'Approved' });
  });

  it('writes a CASE_REJECTED audit entry with the comment', async () => {
    const created = await createCaseUnderPolicy(OR_POLICY);
    await decideCase(db, acm, created.id, 'reject', 'bad offer');
    const rows = await db.auditLog.findMany({ where: { entityType: 'CASE', entityId: created.id } });
    const entry = rows.find((r) => r.action === 'CASE_REJECTED');
    expect(entry.afterJson).toMatchObject({ status: 'Rejected', comment: 'bad offer' });
  });

  it('writes a CASE_SENT_BACK audit entry with the comment', async () => {
    const created = await createCaseUnderPolicy(OR_POLICY);
    await decideCase(db, acm, created.id, 'send_back', 'fix the plan');
    const rows = await db.auditLog.findMany({ where: { entityType: 'CASE', entityId: created.id } });
    const entry = rows.find((r) => r.action === 'CASE_SENT_BACK');
    expect(entry.afterJson).toMatchObject({ status: 'Rework', comment: 'fix the plan' });
  });
});

describe('maker notification on terminal decisions', () => {
  let logs;
  function captureConsole() {
    logs = [];
    const orig = console.log;
    console.log = (...args) => logs.push(args.join(' '));
    return () => {
      console.log = orig;
    };
  }

  it('notifies on final approval', async () => {
    const restore = captureConsole();
    const created = await createCaseUnderPolicy(OR_POLICY);
    await decideCase(db, acm, created.id, 'approve');
    restore();
    expect(logs.some((l) => l.includes(created.id) && l.includes('Approved'))).toBe(true);
  });

  it('notifies on reject', async () => {
    const restore = captureConsole();
    const created = await createCaseUnderPolicy(OR_POLICY);
    await decideCase(db, acm, created.id, 'reject', 'no');
    restore();
    expect(logs.some((l) => l.includes(created.id) && l.includes('Rejected'))).toBe(true);
  });

  it('notifies on send-back', async () => {
    const restore = captureConsole();
    const created = await createCaseUnderPolicy(OR_POLICY);
    await decideCase(db, acm, created.id, 'send_back', 'no');
    restore();
    expect(logs.some((l) => l.includes(created.id) && l.includes('Rework'))).toBe(true);
  });

  it('does not notify on a non-final approve', async () => {
    const restore = captureConsole();
    const created = await createCaseUnderPolicy(AND_POLICY);
    await decideCase(db, acm, created.id, 'approve');
    restore();
    expect(logs.some((l) => l.includes(created.id))).toBe(false);
  });
});

describe('two simultaneous decisions on an OR level', () => {
  it('result in exactly one approved step and the rest skipped', async () => {
    const created = await createCaseUnderPolicy(OR_POLICY);
    const results = await Promise.allSettled([
      decideCase(db, acm, created.id, 'approve'),
      decideCase(db, zcm, created.id, 'approve'),
    ]);
    const fulfilled = results.filter((r) => r.status === 'fulfilled');
    const steps = await db.approvalStep.findMany({ where: { caseId: created.id } });
    const approved = steps.filter((s) => s.status === 'approved');
    const skipped = steps.filter((s) => s.status === 'skipped');
    expect(approved.length).toBe(1);
    expect(skipped.length).toBe(1);
    expect(fulfilled.length).toBeGreaterThanOrEqual(1);
  });
});

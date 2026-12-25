import { describe, it, expect, beforeEach } from 'vitest';
import { createFakeDb } from '../../../test/fakeDb.js';
import { createCase, listCases, getCase, resubmitCase, addDocuments } from './service.js';
import { SAMPLE_POLICY } from '../policy/sample.js';

let db, maker;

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

beforeEach(async () => {
  db = createFakeDb();
  maker = await db.user.create({
    data: {
      firstName: 'M',
      lastName: 'K',
      mobile: '9000000000',
      email: 'maker@x.test',
      employeeId: 'MKR1',
      passwordHash: 'x',
      role: 'maker',
    },
  });
  await db.loan.create({ data: LOAN });
  await db.policy.create({
    data: { version: 1, isActive: true, rulesJson: SAMPLE_POLICY, createdBy: maker.id },
  });
});

const validInput = {
  loan_id: 'L-1',
  waivers: { principal: 15000, interest: 0, charges: 0 },
  payment_plan: [{ due_date: futureDate(10), amount: 91000 }],
  maker_remarks: 'hardship',
};

describe('createCase', () => {
  it('rejects an unknown loan with 404', async () => {
    await expect(
      createCase(db, maker, { ...validInput, loan_id: 'NOPE' }),
    ).rejects.toMatchObject({ status: 404, code: 'NOT_FOUND' });
  });

  it('rejects when the loan already has an open case', async () => {
    await createCase(db, maker, validInput);
    await expect(createCase(db, maker, validInput)).rejects.toMatchObject({
      status: 409,
      code: 'OPEN_CASE_EXISTS',
    });
  });

  it('rejects when no active policy exists', async () => {
    await db.policy.updateMany({ where: { isActive: true }, data: { isActive: false } });
    await expect(createCase(db, maker, validInput)).rejects.toMatchObject({
      status: 409,
      code: 'NO_ACTIVE_POLICY',
    });
  });

  it('rejects a waiver above outstanding', async () => {
    await expect(
      createCase(db, maker, {
        ...validInput,
        waivers: { principal: 999999, interest: 0, charges: 0 },
      }),
    ).rejects.toMatchObject({ status: 400, code: 'VALIDATION_ERROR' });
  });

  it('rejects a zero total waiver', async () => {
    await expect(
      createCase(db, maker, {
        ...validInput,
        waivers: { principal: 0, interest: 0, charges: 0 },
        payment_plan: [{ due_date: futureDate(10), amount: 106000 }],
      }),
    ).rejects.toMatchObject({ status: 400, code: 'VALIDATION_ERROR' });
  });

  it('rejects a payment plan whose sum does not match the settlement amount', async () => {
    await expect(
      createCase(db, maker, {
        ...validInput,
        payment_plan: [{ due_date: futureDate(10), amount: 1 }],
      }),
    ).rejects.toMatchObject({ status: 400, code: 'VALIDATION_ERROR' });
  });

  it('rejects non-increasing due dates', async () => {
    await expect(
      createCase(db, maker, {
        ...validInput,
        payment_plan: [
          { due_date: futureDate(10), amount: 45500 },
          { due_date: futureDate(10), amount: 45500 },
        ],
      }),
    ).rejects.toMatchObject({ status: 400, code: 'VALIDATION_ERROR' });
  });

  it('rejects a past-dated instalment', async () => {
    await expect(
      createCase(db, maker, {
        ...validInput,
        payment_plan: [{ due_date: futureDate(-1), amount: 91000 }],
      }),
    ).rejects.toMatchObject({ status: 400, code: 'VALIDATION_ERROR' });
  });

  it('creates a case with the snapshot, server-computed route, formatted id, and an audit entry', async () => {
    const result = await createCase(db, maker, validInput);
    expect(result.id).toBe('STL-00001');
    expect(result.status).toBe('Pending');
    expect(result.currentLevel).toBe(1);
    expect(Number(result.totalOutstanding)).toBe(106000);
    expect(Number(result.totalWaiver)).toBe(15000);
    expect(Number(result.finalSettlementAmount)).toBe(91000);

    const components = await db.caseComponentRow.findMany({ where: { caseId: result.id } });
    expect(components).toHaveLength(3);
    const principal = components.find((c) => c.component === 'principal');
    expect(Number(principal.outstanding)).toBe(100000);
    expect(Number(principal.waiverAmount)).toBe(15000);
    expect(Number(principal.waiverPct)).toBe(15);

    const steps = await db.approvalStep.findMany({ where: { caseId: result.id } });
    expect(steps.map((s) => [s.level, s.designation, s.status]).sort()).toEqual(
      [
        [1, 'ACM', 'pending'],
        [2, 'ZCM', 'waiting'],
      ].sort(),
    );

    const planItems = await db.paymentPlanItem.findMany({ where: { caseId: result.id } });
    expect(planItems).toHaveLength(1);
    expect(Number(planItems[0].amount)).toBe(91000);

    const audits = await db.auditLog.findMany({ where: { entityType: 'CASE' } });
    expect(audits).toHaveLength(1);
    expect(audits[0].action).toBe('CASE_CREATED');
  });

  it('ignores a client-sent waiver percentage in favor of the server computation', async () => {
    const result = await createCase(db, maker, {
      ...validInput,
      waivers: { principal: 15000, interest: 0, charges: 0, principal_pct: 999 },
    });
    const components = await db.caseComponentRow.findMany({ where: { caseId: result.id } });
    const principal = components.find((c) => c.component === 'principal');
    expect(Number(principal.waiverPct)).toBe(15);
  });

  it('is unaffected by a policy saved after the case was created', async () => {
    const result = await createCase(db, maker, validInput);
    const stepsBefore = await db.approvalStep.findMany({ where: { caseId: result.id } });

    await db.policy.updateMany({ where: { isActive: true }, data: { isActive: false } });
    await db.policy.create({
      data: {
        version: 2,
        isActive: true,
        rulesJson: { rules: [] },
        createdBy: maker.id,
      },
    });

    const unchanged = await db.settlementCase.findUnique({ where: { id: result.id } });
    const stepsAfter = await db.approvalStep.findMany({ where: { caseId: result.id } });
    expect(unchanged.policyId).toBe(result.policyId);
    expect(stepsAfter).toEqual(stepsBefore);
  });

  it('allows a new case once the loan only has closed cases', async () => {
    const first = await createCase(db, maker, validInput);
    await db.settlementCase.update({ where: { id: first.id }, data: { status: 'Rejected' } });
    await expect(createCase(db, maker, validInput)).resolves.toMatchObject({ id: 'STL-00002' });
  });
});

describe('listCases / getCase', () => {
  let maker2, admin, checkerAcm, checkerZcm, caseA;

  beforeEach(async () => {
    maker2 = await db.user.create({
      data: {
        firstName: 'M2',
        lastName: 'K',
        mobile: '9000000002',
        email: 'maker2@x.test',
        employeeId: 'MKR2',
        passwordHash: 'x',
        role: 'maker',
      },
    });
    admin = await db.user.create({
      data: {
        firstName: 'A',
        lastName: 'D',
        mobile: '9000000003',
        email: 'admin@x.test',
        employeeId: 'ADM1',
        passwordHash: 'x',
        role: 'admin',
      },
    });
    checkerAcm = await db.user.create({
      data: {
        firstName: 'C',
        lastName: 'ACM',
        mobile: '9000000004',
        email: 'acm@x.test',
        employeeId: 'CHK1',
        passwordHash: 'x',
        role: 'checker',
        designation: 'ACM',
      },
    });
    checkerZcm = await db.user.create({
      data: {
        firstName: 'C',
        lastName: 'ZCM',
        mobile: '9000000005',
        email: 'zcm@x.test',
        employeeId: 'CHK2',
        passwordHash: 'x',
        role: 'checker',
        designation: 'ZCM',
      },
    });

    caseA = await createCase(db, maker, validInput); // approval steps: L1 ACM, L2 ZCM
    await db.loan.create({ data: { ...LOAN, loanId: 'L-2', customerName: 'Bob Smith' } });
    await createCase(db, maker2, { ...validInput, loan_id: 'L-2' });
  });

  it('maker sees only their own cases', async () => {
    const { items, total } = await listCases(db, maker, {});
    expect(total).toBe(1);
    expect(items.map((c) => c.id)).toEqual([caseA.id]);
  });

  it('admin sees all cases', async () => {
    const { total } = await listCases(db, admin, {});
    expect(total).toBe(2);
  });

  it('checker sees cases with a step for their designation', async () => {
    const acmView = await listCases(db, checkerAcm, {});
    expect(acmView.items.map((c) => c.id)).toContain(caseA.id);
    const zcmView = await listCases(db, checkerZcm, {});
    expect(zcmView.items.map((c) => c.id)).toContain(caseA.id);
  });

  it('filters by status', async () => {
    const { items } = await listCases(db, admin, { status: 'Pending' });
    expect(items).toHaveLength(2);
    const { items: none } = await listCases(db, admin, { status: 'Closed' });
    expect(none).toHaveLength(0);
  });

  it('searches by case id, loan id, or customer name', async () => {
    expect((await listCases(db, admin, { search: caseA.id })).items.map((c) => c.id)).toEqual([
      caseA.id,
    ]);
    expect((await listCases(db, admin, { search: 'L-2' })).items).toHaveLength(1);
    expect((await listCases(db, admin, { search: 'bob' })).items).toHaveLength(1);
  });

  it('paginates', async () => {
    const page1 = await listCases(db, admin, { page: 1, pageSize: 1 });
    expect(page1.items).toHaveLength(1);
    expect(page1.total).toBe(2);
    const page2 = await listCases(db, admin, { page: 2, pageSize: 1 });
    expect(page2.items).toHaveLength(1);
    expect(page2.items[0].id).not.toBe(page1.items[0].id);
  });

  it('returns full case detail including the loan summary', async () => {
    const detail = await getCase(db, caseA.id);
    expect(detail.id).toBe(caseA.id);
    expect(detail.components).toHaveLength(3);
    expect(detail.paymentPlan).toHaveLength(1);
    expect(detail.approvalSteps.map((s) => s.designation).sort()).toEqual(['ACM', 'ZCM']);
    expect(detail.loan.loanId).toBe('L-1');
    expect(detail.loan.collaterals).toEqual([]);
    expect(detail.auditHistory).toHaveLength(1);
  });

  it('404s for an unknown case id', async () => {
    await expect(getCase(db, 'STL-NOPE')).rejects.toMatchObject({
      status: 404,
      code: 'NOT_FOUND',
    });
  });
});

describe('resubmitCase', () => {
  it('rejects when the case is not in Rework', async () => {
    const created = await createCase(db, maker, validInput);
    await expect(resubmitCase(db, maker, created.id, validInput)).rejects.toMatchObject({
      status: 409,
      code: 'INVALID_STATE',
    });
  });

  it('rejects a non-creator caller', async () => {
    const created = await createCase(db, maker, validInput);
    await db.settlementCase.update({ where: { id: created.id }, data: { status: 'Rework' } });
    const other = await db.user.create({
      data: {
        firstName: 'O',
        lastName: 'T',
        mobile: '9000000009',
        email: 'other@x.test',
        employeeId: 'OTH1',
        passwordHash: 'x',
        role: 'maker',
      },
    });
    await expect(resubmitCase(db, other, created.id, validInput)).rejects.toMatchObject({
      status: 403,
      code: 'FORBIDDEN',
    });
  });

  it('re-evaluates the route against the currently active policy, bumps revision, resets to Pending level 1, keeps old steps, and audits', async () => {
    const created = await createCase(db, maker, validInput);
    const oldSteps = await db.approvalStep.findMany({ where: { caseId: created.id } });
    await db.settlementCase.update({ where: { id: created.id }, data: { status: 'Rework' } });

    await db.policy.updateMany({ where: { isActive: true }, data: { isActive: false } });
    await db.policy.create({
      data: {
        version: 2,
        isActive: true,
        rulesJson: {
          rules: [
            {
              name: 'Always CEO',
              component: 'principal',
              when: { all: [{ field: 'principal_waiver', op: '>=', value: 0 }] },
              then: [{ level: 1, designations: ['CEO'], type: 'AND' }],
              else: [],
            },
          ],
        },
        createdBy: maker.id,
      },
    });

    const resubmitted = await resubmitCase(db, maker, created.id, validInput);
    expect(resubmitted.status).toBe('Pending');
    expect(resubmitted.currentLevel).toBe(1);
    expect(resubmitted.revision).toBe(2);

    const newSteps = await db.approvalStep.findMany({ where: { caseId: created.id, revision: 2 } });
    expect(newSteps.map((s) => s.designation)).toEqual(['CEO']);

    const allSteps = await db.approvalStep.findMany({ where: { caseId: created.id } });
    expect(allSteps).toHaveLength(oldSteps.length + newSteps.length);
    for (const old of oldSteps) {
      expect(allSteps.some((s) => s.id === old.id)).toBe(true);
    }

    const audits = await db.auditLog.findMany({ where: { entityType: 'CASE', entityId: created.id } });
    expect(audits.map((a) => a.action)).toContain('CASE_RESUBMITTED');
  });
});

describe('addDocuments', () => {
  const fakeStorage = {
    save: async (buffer, fileName) => `/fake/uploads/${fileName}`,
  };
  const pdfFile = (overrides = {}) => ({
    originalname: 'doc.pdf',
    mimetype: 'application/pdf',
    buffer: Buffer.from('x'),
    size: 1024,
    ...overrides,
  });

  it('rejects a file over 5 MB', async () => {
    const created = await createCase(db, maker, validInput);
    await expect(
      addDocuments(db, maker, created.id, [pdfFile({ size: 5 * 1024 * 1024 + 1 })], fakeStorage),
    ).rejects.toMatchObject({ status: 422, code: 'FILE_REJECTED' });
  });

  it('rejects more than 10 files', async () => {
    const created = await createCase(db, maker, validInput);
    const files = Array.from({ length: 11 }, () => pdfFile());
    await expect(addDocuments(db, maker, created.id, files, fakeStorage)).rejects.toMatchObject({
      status: 422,
      code: 'FILE_REJECTED',
    });
  });

  it('rejects an unsupported file type', async () => {
    const created = await createCase(db, maker, validInput);
    await expect(
      addDocuments(
        db,
        maker,
        created.id,
        [pdfFile({ originalname: 'doc.exe', mimetype: 'application/octet-stream' })],
        fakeStorage,
      ),
    ).rejects.toMatchObject({ status: 422, code: 'FILE_REJECTED' });
  });

  it('stores accepted files against the case', async () => {
    const created = await createCase(db, maker, validInput);
    const docs = await addDocuments(
      db,
      maker,
      created.id,
      [pdfFile(), pdfFile({ originalname: 'photo.jpg', mimetype: 'image/jpeg' })],
      fakeStorage,
    );
    expect(docs).toHaveLength(2);
    const stored = await db.caseDocument.findMany({ where: { caseId: created.id } });
    expect(stored).toHaveLength(2);
    expect(stored[0].fileName).toBe('doc.pdf');
    expect(stored[0].uploadedBy).toBe(maker.id);
  });
});

import { z } from 'zod';
import { AppError, notFound, forbidden } from '../../lib/errors.js';
import { audit } from '../../lib/audit.js';
import { evaluatePolicy } from '../rule-engine/engine.js';
import { loanToFacts, toPaise, round2 } from './facts.js';
import { formatCaseId } from './caseId.js';
import { assertTransition } from './statusMachine.js';
import { caseInputSchema } from './schema.js';
import { getLoan } from '../loans/service.js';

const COMPONENT_OUTSTANDING_FIELD = {
  principal: 'totalPrincipalOutstanding',
  interest: 'totalInterestDue',
  charges: 'totalFeesDue',
};

const OPEN_CASE_STATUSES_EXCLUDED = ['Rejected', 'CustRejected', 'Closed'];

function validationError(message, details) {
  return new AppError(400, 'VALIDATION_ERROR', message, details);
}

// Shared by createCase and resubmitCase: validates waivers + payment plan against
// a loan snapshot and returns everything needed to persist the case.
function priceCase(loan, { waivers, paymentPlan }) {
  const outstandingByComponent = {};
  for (const component of ['principal', 'interest', 'charges']) {
    outstandingByComponent[component] = Number(loan[COMPONENT_OUTSTANDING_FIELD[component]]);
  }

  const details = [];
  for (const component of ['principal', 'interest', 'charges']) {
    const waiver = Number(waivers[component]);
    const outstanding = outstandingByComponent[component];
    if (waiver < 0 || waiver > outstanding) {
      details.push({ path: `waivers.${component}`, message: 'Waiver must be between 0 and the outstanding amount' });
    }
  }

  const totalOutstanding = round2(
    outstandingByComponent.principal + outstandingByComponent.interest + outstandingByComponent.charges,
  );
  const totalWaiver = round2(
    Number(waivers.principal) + Number(waivers.interest) + Number(waivers.charges),
  );
  if (totalWaiver <= 0) {
    details.push({ path: 'waivers', message: 'Total waiver must be greater than 0' });
  }

  const finalSettlementAmount = round2(totalOutstanding - totalWaiver);

  if (paymentPlan.length === 0) {
    details.push({ path: 'payment_plan', message: 'At least one instalment is required' });
  }
  let previousDueDate = null;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  for (const [i, item] of paymentPlan.entries()) {
    if (!(item.amount > 0)) {
      details.push({ path: `payment_plan.${i}.amount`, message: 'Amount must be greater than 0' });
    }
    if (item.due_date < today) {
      details.push({ path: `payment_plan.${i}.due_date`, message: 'Due date must not be in the past' });
    }
    if (previousDueDate && !(item.due_date > previousDueDate)) {
      details.push({ path: `payment_plan.${i}.due_date`, message: 'Due dates must be strictly increasing' });
    }
    previousDueDate = item.due_date;
  }
  const planSumPaise = paymentPlan.reduce((sum, item) => sum + toPaise(item.amount), 0);
  if (paymentPlan.length > 0 && planSumPaise !== toPaise(finalSettlementAmount)) {
    details.push({ path: 'payment_plan', message: 'Instalments must sum to the final settlement amount' });
  }

  if (details.length > 0) {
    throw validationError('Invalid settlement case', details);
  }

  const components = ['principal', 'interest', 'charges'].map((component) => {
    const outstanding = outstandingByComponent[component];
    const waiverAmount = Number(waivers[component]);
    const waiverPct = outstanding > 0 ? Math.round((waiverAmount / outstanding) * 10000) / 100 : 0;
    return { component, outstanding, waiverAmount, waiverPct };
  });

  return { components, totalOutstanding, totalWaiver, finalSettlementAmount };
}

function stepsFromRoute(route, revision) {
  const steps = [];
  for (const level of route.levels) {
    for (const designation of level.designations) {
      steps.push({
        revision,
        level: level.level,
        designation,
        approvalType: level.type,
        status: level.level === 1 ? 'pending' : 'waiting',
      });
    }
  }
  return steps;
}

async function loadLoanAndActivePolicy(db, loanId) {
  const loan = await db.loan.findUnique({ where: { loanId } });
  if (!loan) throw notFound('Loan not found');

  const [activePolicy] = await db.policy.findMany({ where: { isActive: true } });
  if (!activePolicy) throw new AppError(409, 'NO_ACTIVE_POLICY', 'No active policy exists');

  return { loan, activePolicy };
}

function parseCaseInput(input) {
  const result = caseInputSchema.safeParse(input);
  if (!result.success) {
    const details = result.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message }));
    throw validationError('Invalid settlement case', details);
  }
  return result.data;
}

export async function createCase(db, actor, input) {
  const parsed = parseCaseInput(input);
  const { loan, activePolicy } = await loadLoanAndActivePolicy(db, parsed.loan_id);

  const existingCases = await db.settlementCase.findMany({ where: { loanId: parsed.loan_id } });
  const hasOpenCase = existingCases.some((c) => !OPEN_CASE_STATUSES_EXCLUDED.includes(c.status));
  if (hasOpenCase) {
    throw new AppError(409, 'OPEN_CASE_EXISTS', 'This loan already has an open case');
  }

  const { components, totalOutstanding, totalWaiver, finalSettlementAmount } = priceCase(loan, {
    waivers: parsed.waivers,
    paymentPlan: parsed.payment_plan,
  });

  const facts = loanToFacts(loan, parsed.waivers);
  const route = evaluatePolicy(activePolicy.rulesJson, facts);
  const status = assertTransition(null, 'submit');

  return db.$transaction(async (tx) => {
    const [{ val: seq }] = await tx.$queryRaw`SELECT nextval('settlement_case_seq') AS val`;
    const id = formatCaseId(seq);

    const created = await tx.settlementCase.create({
      data: {
        id,
        loanId: parsed.loan_id,
        policyId: activePolicy.id,
        status,
        currentLevel: 1,
        revision: 1,
        totalOutstanding,
        totalWaiver,
        finalSettlementAmount,
        makerRemarks: parsed.maker_remarks ?? null,
        createdBy: actor.id,
      },
    });

    for (const c of components) {
      await tx.caseComponentRow.create({
        data: {
          caseId: id,
          component: c.component,
          outstanding: c.outstanding,
          waiverAmount: c.waiverAmount,
          waiverPct: c.waiverPct,
        },
      });
    }

    for (const [i, item] of parsed.payment_plan.entries()) {
      await tx.paymentPlanItem.create({
        data: { caseId: id, instalmentNo: i + 1, dueDate: item.due_date, amount: item.amount },
      });
    }

    for (const step of stepsFromRoute(route, 1)) {
      await tx.approvalStep.create({ data: { caseId: id, ...step } });
    }

    await audit(tx, {
      actorId: actor.id,
      action: 'CASE_CREATED',
      entityType: 'CASE',
      entityId: id,
      after: { status, route },
    });

    return created;
  });
}

export async function resubmitCase(db, actor, caseId, input) {
  const existing = await db.settlementCase.findUnique({ where: { id: caseId } });
  if (!existing) throw notFound('Case not found');
  if (existing.createdBy !== actor.id) throw forbidden('Only the creator may resubmit this case');
  assertTransition(existing.status, 'resubmit');

  const parsed = parseCaseInput(input);
  const { loan, activePolicy } = await loadLoanAndActivePolicy(db, parsed.loan_id);

  const { components, totalOutstanding, totalWaiver, finalSettlementAmount } = priceCase(loan, {
    waivers: parsed.waivers,
    paymentPlan: parsed.payment_plan,
  });

  const facts = loanToFacts(loan, parsed.waivers);
  const route = evaluatePolicy(activePolicy.rulesJson, facts);
  const newRevision = existing.revision + 1;

  return db.$transaction(async (tx) => {
    await tx.caseComponentRow.deleteMany({ where: { caseId } });
    for (const c of components) {
      await tx.caseComponentRow.create({
        data: {
          caseId,
          component: c.component,
          outstanding: c.outstanding,
          waiverAmount: c.waiverAmount,
          waiverPct: c.waiverPct,
        },
      });
    }

    await tx.paymentPlanItem.deleteMany({ where: { caseId } });
    for (const [i, item] of parsed.payment_plan.entries()) {
      await tx.paymentPlanItem.create({
        data: { caseId, instalmentNo: i + 1, dueDate: item.due_date, amount: item.amount },
      });
    }

    for (const step of stepsFromRoute(route, newRevision)) {
      await tx.approvalStep.create({ data: { caseId, ...step } });
    }

    const updated = await tx.settlementCase.update({
      where: { id: caseId },
      data: {
        policyId: activePolicy.id,
        status: 'Pending',
        currentLevel: 1,
        revision: newRevision,
        totalOutstanding,
        totalWaiver,
        finalSettlementAmount,
        makerRemarks: parsed.maker_remarks ?? null,
      },
    });

    await audit(tx, {
      actorId: actor.id,
      action: 'CASE_RESUBMITTED',
      entityType: 'CASE',
      entityId: caseId,
      after: { status: updated.status, revision: newRevision, route },
    });

    return updated;
  });
}

const MAX_DOCUMENT_BYTES = 5 * 1024 * 1024;
const MAX_DOCUMENTS = 10;
const ALLOWED_DOCUMENT_TYPES = new Set(['application/pdf', 'image/jpeg', 'image/png']);
const ALLOWED_DOCUMENT_EXTENSIONS = new Set(['.pdf', '.jpg', '.jpeg', '.png']);

function fileRejected(message) {
  return new AppError(422, 'FILE_REJECTED', message);
}

export async function addDocuments(db, actor, caseId, files, storage) {
  const caseRow = await db.settlementCase.findUnique({ where: { id: caseId } });
  if (!caseRow) throw notFound('Case not found');

  if (!files || files.length === 0) throw fileRejected('No files were uploaded');
  if (files.length > MAX_DOCUMENTS) throw fileRejected(`At most ${MAX_DOCUMENTS} files are allowed`);
  for (const file of files) {
    if (file.size > MAX_DOCUMENT_BYTES) throw fileRejected(`${file.originalname} exceeds 5 MB`);
    const ext = `.${file.originalname.split('.').pop()?.toLowerCase()}`;
    const typeOk = ALLOWED_DOCUMENT_TYPES.has(file.mimetype) && ALLOWED_DOCUMENT_EXTENSIONS.has(ext);
    if (!typeOk) throw fileRejected(`${file.originalname} must be a pdf, jpg, or png`);
  }

  const documents = [];
  for (const file of files) {
    const filePath = await storage.save(file.buffer, file.originalname);
    const doc = await db.caseDocument.create({
      data: {
        caseId,
        fileName: file.originalname,
        filePath,
        size: file.size,
        uploadedBy: actor.id,
      },
    });
    documents.push(doc);
  }
  return documents;
}

// Best-effort preview of the approval route for a draft waiver, used by the
// create-offer page before submit. Not authoritative: createCase recomputes
// and persists the real route server-side regardless of what this returns.
export async function previewRoute(db, { loan_id: loanId, waivers }) {
  const waiversSchema = z.object({
    principal: z.number().min(0),
    interest: z.number().min(0),
    charges: z.number().min(0),
  });
  const result = waiversSchema.safeParse(waivers ?? {});
  if (!result.success) {
    throw validationError('Invalid waivers', result.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })));
  }
  const { loan, activePolicy } = await loadLoanAndActivePolicy(db, loanId);
  const facts = loanToFacts(loan, result.data);
  return evaluatePolicy(activePolicy.rulesJson, facts);
}

export async function listCases(db, caller, { status, search, page = 1, pageSize = 50 } = {}) {
  const where = {};
  if (status) where.status = status;
  let cases = await db.settlementCase.findMany({ where, orderBy: { createdAt: 'desc' } });

  if (caller.role === 'maker') {
    cases = cases.filter((c) => c.createdBy === caller.id);
  } else if (caller.role === 'checker') {
    const steps = await db.approvalStep.findMany({ where: { designation: caller.designation } });
    const caseIds = new Set(steps.map((s) => s.caseId));
    cases = cases.filter((c) => caseIds.has(c.id));
  }

  if (search) {
    const term = search.trim().toLowerCase();
    const loanIds = [...new Set(cases.map((c) => c.loanId))];
    const loans = await Promise.all(loanIds.map((id) => db.loan.findUnique({ where: { loanId: id } })));
    const loanById = new Map(loans.filter(Boolean).map((l) => [l.loanId, l]));
    cases = cases.filter((c) => {
      const loan = loanById.get(c.loanId);
      return (
        c.id.toLowerCase().includes(term) ||
        c.loanId.toLowerCase().includes(term) ||
        (loan?.customerName ?? '').toLowerCase().includes(term)
      );
    });
  }

  const total = cases.length;
  const items = cases.slice((page - 1) * pageSize, (page - 1) * pageSize + pageSize);
  return { items, total, page, pageSize };
}

export async function getCase(db, id) {
  const caseRow = await db.settlementCase.findUnique({ where: { id } });
  if (!caseRow) throw notFound('Case not found');

  const [components, planItems, approvalSteps, documents, loan, auditHistory] = await Promise.all([
    db.caseComponentRow.findMany({ where: { caseId: id } }),
    db.paymentPlanItem.findMany({ where: { caseId: id }, orderBy: { instalmentNo: 'asc' } }),
    db.approvalStep.findMany({
      where: { caseId: id, revision: caseRow.revision },
      orderBy: { level: 'asc' },
    }),
    db.caseDocument.findMany({ where: { caseId: id } }),
    getLoan(db, caseRow.loanId),
    db.auditLog.findMany({ where: { entityType: 'CASE', entityId: id } }),
  ]);

  const deciderIds = [...new Set(approvalSteps.filter((s) => s.decidedBy).map((s) => s.decidedBy))];
  const deciders = await Promise.all(deciderIds.map((uid) => db.user.findUnique({ where: { id: uid } })));
  const deciderNameById = new Map(
    deciders.filter(Boolean).map((u) => [u.id, [u.firstName, u.lastName].filter(Boolean).join(' ')]),
  );

  return {
    ...caseRow,
    components,
    paymentPlan: planItems,
    approvalSteps: approvalSteps.map((s) => ({
      ...s,
      deciderName: s.decidedBy ? (deciderNameById.get(s.decidedBy) ?? null) : null,
    })),
    documents,
    loan,
    auditHistory: auditHistory.map((a) => ({ ...a, id: String(a.id) })),
  };
}

import { AppError, notFound } from '../../lib/errors.js';
import { audit } from '../../lib/audit.js';
import { assertTransition } from '../cases/statusMachine.js';
import { lockCase } from './lockCase.js';
import { resolveApprove, resolveTerminal } from './levelResolution.js';

// Cases with status `Pending` that have a current-revision step, at the case's
// current level, `pending`, for the caller's own designation. Newest case first.
export async function listPending(db, caller) {
  const pendingCases = await db.settlementCase.findMany({ where: { status: 'Pending' } });
  const results = [];
  for (const caseRow of pendingCases) {
    const steps = await db.approvalStep.findMany({
      where: {
        caseId: caseRow.id,
        revision: caseRow.revision,
        level: caseRow.currentLevel,
        designation: caller.designation,
        status: 'pending',
      },
    });
    if (steps.length > 0) results.push(caseRow);
  }
  results.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
  return results;
}

function notifyMaker(creatorId, caseId, event) {
  console.log(`[notify] ${caseId} ${event} -> maker ${creatorId}`);
}

const ACTION_TO_AUDIT = {
  approve: 'CASE_APPROVED',
  reject: 'CASE_REJECTED',
  send_back: 'CASE_SENT_BACK',
};

const ACTION_REQUIRES_COMMENT = new Set(['reject', 'send_back']);

// Shared core for approve / reject / send-back. `action` is 'approve' | 'reject' | 'send_back'.
export async function decideCase(db, actor, caseId, action, comment) {
  return db.$transaction(async (tx) => {
    await lockCase(tx, caseId);

    const caseRow = await tx.settlementCase.findUnique({ where: { id: caseId } });
    if (!caseRow) throw notFound('Case not found');
    if (caseRow.status !== 'Pending') {
      throw new AppError(409, 'INVALID_STATE', `Cannot decide a case in status "${caseRow.status}"`);
    }
    if (caseRow.createdBy === actor.id) {
      throw new AppError(403, 'SELF_APPROVAL_NOT_ALLOWED', 'A maker cannot act on a case they created');
    }

    const steps = await tx.approvalStep.findMany({
      where: { caseId, revision: caseRow.revision },
      orderBy: { level: 'asc' },
    });
    const callerStep = steps.find(
      (s) => s.level === caseRow.currentLevel && s.designation === actor.designation && s.status === 'pending',
    );
    if (!callerStep) {
      throw new AppError(403, 'NOT_YOUR_TURN', 'It is not your turn to decide this case');
    }

    if (ACTION_REQUIRES_COMMENT.has(action) && !comment?.trim()) {
      throw new AppError(422, 'VALIDATION_ERROR', 'A comment is required');
    }

    let updatedSteps;
    let newStatus = caseRow.status;
    let newLevel = caseRow.currentLevel;

    if (action === 'approve') {
      const { steps: resolved, levelComplete } = resolveApprove(steps, caseRow.currentLevel, callerStep.id);
      updatedSteps = resolved;
      if (levelComplete) {
        const levels = [...new Set(steps.map((s) => s.level))].sort((a, b) => a - b);
        const isFinalLevel = caseRow.currentLevel === levels[levels.length - 1];
        if (isFinalLevel) {
          newStatus = assertTransition(caseRow.status, 'level_approved_final');
        } else {
          newStatus = assertTransition(caseRow.status, 'level_approved_more_levels');
          newLevel = caseRow.currentLevel + 1;
          updatedSteps = updatedSteps.map((s) =>
            s.level === newLevel && s.status === 'waiting' ? { ...s, status: 'pending' } : s,
          );
        }
      }
    } else {
      const decision = action === 'reject' ? 'rejected' : 'sent_back';
      updatedSteps = resolveTerminal(steps, callerStep.id, decision);
      newStatus = assertTransition(caseRow.status, action);
    }

    for (const step of updatedSteps) {
      const original = steps.find((s) => s.id === step.id);
      if (original.status === step.status) continue;
      await tx.approvalStep.update({
        where: { id: step.id },
        data: {
          status: step.status,
          ...(step.id === callerStep.id
            ? { decidedBy: actor.id, decidedAt: new Date(), comment: comment?.trim() || null }
            : {}),
        },
      });
    }

    const updatedCase = await tx.settlementCase.update({
      where: { id: caseId },
      data: { status: newStatus, currentLevel: newLevel },
    });

    await audit(tx, {
      actorId: actor.id,
      action: ACTION_TO_AUDIT[action],
      entityType: 'CASE',
      entityId: caseId,
      before: { status: caseRow.status, level: caseRow.currentLevel },
      after: { status: newStatus, level: newLevel, comment: comment?.trim() || null },
    });

    if (['Approved', 'Rejected', 'Rework'].includes(newStatus)) {
      notifyMaker(caseRow.createdBy, caseId, newStatus);
    }

    return updatedCase;
  });
}

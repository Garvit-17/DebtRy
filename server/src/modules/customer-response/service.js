import { AppError, notFound, forbidden } from '../../lib/errors.js';
import { audit } from '../../lib/audit.js';
import { send as notify } from '../../lib/notifier.js';
import { assertTransition } from '../cases/statusMachine.js';

// Keeps the first two and last two digits of a 10-digit mobile; leaves anything else alone.
// Duplicated from modules/loans/service.js's private helper: that one isn't exported, and
// there's not yet a second shared-lib caller to justify promoting it (see design.md).
function maskMobile(mobile) {
  if (!mobile || mobile.length !== 10) return mobile;
  return `${mobile.slice(0, 2)}${'*'.repeat(6)}${mobile.slice(-2)}`;
}

function validationError(message, details) {
  return new AppError(422, 'VALIDATION_ERROR', message, details);
}

export async function shareWithCustomer(db, actor, caseId) {
  const caseRow = await db.settlementCase.findUnique({ where: { id: caseId } });
  if (!caseRow) throw notFound('Case not found');
  if (caseRow.createdBy !== actor.id) throw forbidden('Only the creator may share this case');
  const newStatus = assertTransition(caseRow.status, 'share_with_customer');

  const loan = await db.loan.findUnique({ where: { loanId: caseRow.loanId } });

  return db.$transaction(async (tx) => {
    const updated = await tx.settlementCase.update({
      where: { id: caseId },
      data: { status: newStatus },
    });

    await notify(tx, {
      channel: 'console',
      to: maskMobile(loan.mobile),
      template: 'offer_shared',
      vars: { caseId },
    });

    await audit(tx, {
      actorId: actor.id,
      action: 'CASE_SHARED',
      entityType: 'CASE',
      entityId: caseId,
      before: { status: caseRow.status },
      after: { status: newStatus },
    });

    return updated;
  });
}

export async function recordCustomerResponse(db, actor, caseId, { response, note }) {
  const caseRow = await db.settlementCase.findUnique({ where: { id: caseId } });
  if (!caseRow) throw notFound('Case not found');
  if (caseRow.createdBy !== actor.id) throw forbidden('Only the creator may record this case\u2019s response');

  if (response === 'rejected') {
    if (!note || !note.trim()) {
      throw validationError('A note is required when the customer rejects the offer', [
        { path: 'note', message: 'Required' },
      ]);
    }
    const newStatus = assertTransition(caseRow.status, 'customer_reject');

    return db.$transaction(async (tx) => {
      const updated = await tx.settlementCase.update({
        where: { id: caseId },
        data: { status: newStatus, customerResponseNote: note.trim() },
      });

      await audit(tx, {
        actorId: actor.id,
        action: 'CASE_CUSTOMER_REJECTED',
        entityType: 'CASE',
        entityId: caseId,
        before: { status: caseRow.status },
        after: { status: newStatus, note: note.trim() },
      });

      return updated;
    });
  }

  // accepted: validate both legal moves (Consent -> Accepted -> InLedger), but persist
  // the case directly as InLedger - "Accepted" is never written (see design.md).
  assertTransition(caseRow.status, 'customer_accept');
  const finalStatus = assertTransition('Accepted', 'move_to_ledger');

  const planItems = await db.paymentPlanItem.findMany({
    where: { caseId },
    orderBy: { instalmentNo: 'asc' },
  });

  return db.$transaction(async (tx) => {
    const ledger = await tx.ledgerEntry.create({
      data: {
        caseId,
        loanId: caseRow.loanId,
        source: 'approval',
        settlementAmount: caseRow.finalSettlementAmount,
      },
    });

    for (const item of planItems) {
      await tx.ledgerInstalment.create({
        data: {
          ledgerId: ledger.id,
          instalmentNo: item.instalmentNo,
          dueDate: item.dueDate,
          amount: item.amount,
          paidAmount: 0,
          status: 'unpaid',
        },
      });
    }

    const updated = await tx.settlementCase.update({
      where: { id: caseId },
      data: { status: finalStatus, customerResponseNote: note?.trim() ?? null },
    });

    await audit(tx, {
      actorId: actor.id,
      action: 'CASE_CUSTOMER_ACCEPTED',
      entityType: 'CASE',
      entityId: caseId,
      before: { status: caseRow.status },
      after: { status: finalStatus, ledgerId: ledger.id },
    });

    return updated;
  });
}

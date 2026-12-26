import { AppError, notFound, forbidden } from '../../lib/errors.js';
import { audit } from '../../lib/audit.js';
import { send as notify } from '../../lib/notifier.js';
import { assertTransition } from '../cases/statusMachine.js';
import { toPaise, fromPaise } from '../../lib/money.js';

// Pure: `Overdue` takes priority over `Partly paid`. `today` is injectable for tests.
export function computeLedgerStatus(instalments, today = new Date()) {
  const cutoff = new Date(today);
  cutoff.setHours(0, 0, 0, 0);

  if (instalments.every((i) => i.status === 'paid')) return 'Fully paid';

  const overdue = instalments.some((i) => i.status !== 'paid' && new Date(i.dueDate) < cutoff);
  if (overdue) return 'Overdue';

  const anyPaid = instalments.some((i) => i.status !== 'unpaid');
  return anyPaid ? 'Partly paid' : 'Not started';
}

async function assembleEntry(db, entry) {
  const [instalments, payments, loan] = await Promise.all([
    db.ledgerInstalment.findMany({ where: { ledgerId: entry.id }, orderBy: { instalmentNo: 'asc' } }),
    db.payment.findMany({ where: { ledgerId: entry.id } }),
    db.loan.findUnique({ where: { loanId: entry.loanId } }),
  ]);
  return {
    ...entry,
    status: computeLedgerStatus(instalments),
    instalments,
    payments,
    loan,
  };
}

async function canSee(db, caller, entry) {
  if (caller.role === 'admin') return true;
  if (!entry.caseId) return false;
  const caseRow = await db.settlementCase.findUnique({ where: { id: entry.caseId } });
  return Boolean(caseRow) && caseRow.createdBy === caller.id;
}

export async function listLedger(db, caller, { status, search, page = 1, pageSize = 50 } = {}) {
  let entries = await db.ledgerEntry.findMany({ orderBy: { createdAt: 'desc' } });

  const assembled = [];
  for (const entry of entries) {
    if (!(await canSee(db, caller, entry))) continue;
    assembled.push(await assembleEntry(db, entry));
  }
  entries = assembled;

  if (status) entries = entries.filter((e) => e.status === status);

  if (search) {
    const term = search.trim().toLowerCase();
    entries = entries.filter(
      (e) =>
        e.id.toLowerCase().includes(term) ||
        e.loanId.toLowerCase().includes(term) ||
        (e.loan?.customerName ?? '').toLowerCase().includes(term) ||
        (e.caseId ?? '').toLowerCase().includes(term),
    );
  }

  const total = entries.length;
  const items = entries.slice((page - 1) * pageSize, (page - 1) * pageSize + pageSize);
  return { items, total, page, pageSize };
}

export async function getLedger(db, caller, id) {
  const entry = await db.ledgerEntry.findUnique({ where: { id } });
  if (!entry) throw notFound('Ledger entry not found');
  if (!(await canSee(db, caller, entry))) throw forbidden('You cannot view this ledger entry');
  return assembleEntry(db, entry);
}

const PAYMENT_MODES = new Set(['cash', 'upi', 'bank_transfer', 'cheque']);

function validatePaymentInput({ payment_date: paymentDate, amount, mode, reference_no: referenceNo, remarks }) {
  const details = [];
  // Compared as plain "YYYY-MM-DD" strings (lexicographic order matches date order for
  // ISO dates) rather than as Date objects, to avoid a UTC-midnight-vs-local-midnight
  // off-by-one when the caller's timezone is behind UTC.
  const todayStr = new Date().toISOString().slice(0, 10);
  if (!paymentDate || paymentDate > todayStr) {
    details.push({ path: 'payment_date', message: 'Must not be in the future' });
  }
  if (!(Number(amount) > 0)) {
    details.push({ path: 'amount', message: 'Must be greater than 0' });
  }
  if (!PAYMENT_MODES.has(mode)) {
    details.push({ path: 'mode', message: 'Must be one of cash, upi, bank_transfer, cheque' });
  }
  if (details.length > 0) throw new AppError(422, 'VALIDATION_ERROR', 'Invalid payment', details);
  return { paymentDate, amountPaise: toPaise(amount), mode, referenceNo: referenceNo ?? null, remarks: remarks ?? null };
}

export async function recordPayment(db, actor, ledgerId, input) {
  const { paymentDate, amountPaise, mode, referenceNo, remarks } = validatePaymentInput(input);

  const entry = await db.ledgerEntry.findUnique({ where: { id: ledgerId } });
  if (!entry) throw notFound('Ledger entry not found');

  return db.$transaction(async (tx) => {
    const instalments = await tx.ledgerInstalment.findMany({
      where: { ledgerId },
      orderBy: { instalmentNo: 'asc' },
    });

    const settlementPaise = toPaise(entry.settlementAmount);
    const paidSoFarPaise = instalments.reduce((sum, i) => sum + toPaise(i.paidAmount), 0);
    const remainingPaise = settlementPaise - paidSoFarPaise;
    if (amountPaise > remainingPaise) {
      throw new AppError(422, 'OVERPAYMENT', 'This payment would exceed the settlement amount');
    }

    let remaining = amountPaise;
    const appliedTo = [];
    for (const instalment of instalments) {
      if (remaining <= 0) break;
      const instalmentRemaining = toPaise(instalment.amount) - toPaise(instalment.paidAmount);
      if (instalmentRemaining <= 0) continue;
      const applyPaise = Math.min(remaining, instalmentRemaining);
      const newPaidPaise = toPaise(instalment.paidAmount) + applyPaise;
      const newStatus = newPaidPaise >= toPaise(instalment.amount) ? 'paid' : 'partly_paid';

      await tx.ledgerInstalment.update({
        where: { id: instalment.id },
        data: { paidAmount: fromPaise(newPaidPaise), status: newStatus },
      });
      const payment = await tx.payment.create({
        data: {
          ledgerId,
          paymentDate: new Date(`${paymentDate}T00:00:00.000Z`),
          amount: fromPaise(applyPaise),
          appliedToInstalment: instalment.id,
          mode,
          referenceNo,
          remarks,
          recordedBy: actor.id,
        },
      });
      appliedTo.push({ instalmentId: instalment.id, amount: fromPaise(applyPaise), paymentId: payment.id });
      remaining -= applyPaise;
    }

    await audit(tx, {
      actorId: actor.id,
      action: 'PAYMENT_RECORDED',
      entityType: 'LEDGER',
      entityId: ledgerId,
      after: { amount: fromPaise(amountPaise), appliedTo },
    });

    await notify(tx, {
      channel: 'console',
      to: entry.loanId,
      template: 'payment_received',
      vars: { ledgerId, amount: fromPaise(amountPaise) },
    });

    const updatedInstalments = await tx.ledgerInstalment.findMany({ where: { ledgerId } });
    const fullyPaid = updatedInstalments.every((i) => i.status === 'paid');

    if (fullyPaid && entry.caseId) {
      const caseRow = await tx.settlementCase.findUnique({ where: { id: entry.caseId } });
      if (caseRow) {
        const newStatus = assertTransition(caseRow.status, 'fully_paid');
        await tx.settlementCase.update({ where: { id: entry.caseId }, data: { status: newStatus } });
        await audit(tx, {
          actorId: actor.id,
          action: 'CASE_CLOSED',
          entityType: 'CASE',
          entityId: entry.caseId,
          before: { status: caseRow.status },
          after: { status: newStatus },
        });
      }
    }

    return assembleEntry(tx, { ...entry });
  });
}

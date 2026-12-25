// Logs a reminder notification for every unpaid instalment due within the next 3 days.
// A cron-style batch job, not an HTTP endpoint: run it with `npm run job:due-reminders`.
import { PrismaClient } from '@prisma/client';
import { send as notify } from '../src/lib/notifier.js';

const DAYS_AHEAD = 3;

const prisma = new PrismaClient();
try {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const cutoff = new Date(today);
  cutoff.setDate(cutoff.getDate() + DAYS_AHEAD);

  const dueSoon = await prisma.ledgerInstalment.findMany({
    where: { status: { not: 'paid' }, dueDate: { gte: today, lte: cutoff } },
    include: { ledger: true },
  });

  for (const instalment of dueSoon) {
    await notify(prisma, {
      channel: 'console',
      to: instalment.ledger.loanId,
      template: 'instalment_due_reminder',
      vars: { ledgerId: instalment.ledgerId, instalmentNo: instalment.instalmentNo, dueDate: instalment.dueDate, amount: instalment.amount },
    });
  }

  console.log(`Due-reminders: ${dueSoon.length} instalment(s) due within ${DAYS_AHEAD} days.`);
} finally {
  await prisma.$disconnect();
}

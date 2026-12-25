// Locks the case row for the duration of the caller's transaction, so two decisions
// submitted at nearly the same moment on the same case are applied one after another
// rather than racing. Must be called, and its result awaited, before re-reading the
// case and its approval steps inside that same transaction.
export async function lockCase(tx, caseId) {
  await tx.$queryRaw`SELECT id FROM settlement_cases WHERE id = ${caseId} FOR UPDATE`;
}

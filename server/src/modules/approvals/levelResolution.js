// Pure functions over a case's current-revision approval_steps rows. No DB access:
// the service re-reads steps inside its transaction, calls these, and persists the result.

// Marks the caller's own step (at `currentLevel`) approved, and resolves the level:
// AND completes only once every row at that level is approved; OR completes
// immediately and skips every other still-pending row at that level.
// Returns `{ steps, levelComplete }` — `steps` is a new array, inputs are untouched.
export function resolveApprove(steps, currentLevel, callerStepId) {
  const levelRows = steps.filter((s) => s.level === currentLevel);
  const approvalType = levelRows[0]?.approvalType;

  const next = steps.map((s) => (s.id === callerStepId ? { ...s, status: 'approved' } : { ...s }));
  const nextLevelRows = next.filter((s) => s.level === currentLevel);

  let levelComplete;
  if (approvalType === 'AND') {
    levelComplete = nextLevelRows.every((s) => s.status === 'approved');
  } else {
    levelComplete = true;
    for (const row of nextLevelRows) {
      if (row.id !== callerStepId && row.status === 'pending') row.status = 'skipped';
    }
  }

  return { steps: next, levelComplete };
}

// Marks the caller's own step with `decision` ('rejected' | 'sent_back') and skips
// every other row (any level) still `pending` or `waiting`. Returns a new array.
export function resolveTerminal(steps, callerStepId, decision) {
  return steps.map((s) => {
    if (s.id === callerStepId) return { ...s, status: decision };
    if (s.status === 'pending' || s.status === 'waiting') return { ...s, status: 'skipped' };
    return { ...s };
  });
}

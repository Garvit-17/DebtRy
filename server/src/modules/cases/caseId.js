// Formats a sequence value (number or bigint) into the case's display id, e.g. 1 -> "STL-00001".
// Pads to 5 digits but never truncates a larger value.
export function formatCaseId(seq) {
  return `STL-${String(seq).padStart(5, '0')}`;
}

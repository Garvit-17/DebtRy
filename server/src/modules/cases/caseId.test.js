import { describe, it, expect } from 'vitest';
import { formatCaseId } from './caseId.js';

describe('formatCaseId', () => {
  it('pads to 5 digits', () => {
    expect(formatCaseId(1)).toBe('STL-00001');
    expect(formatCaseId(42)).toBe('STL-00042');
  });

  it('does not truncate 6+ digit sequence values', () => {
    expect(formatCaseId(123456)).toBe('STL-123456');
  });

  it('accepts a bigint', () => {
    expect(formatCaseId(7n)).toBe('STL-00007');
  });
});

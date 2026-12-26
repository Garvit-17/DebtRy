import { describe, it, expect } from 'vitest';
import { formatMoney } from './format.js';

describe('formatMoney', () => {
  it('formats a plain amount with Indian digit grouping', () => {
    expect(formatMoney(123456.7)).toBe('₹1,23,456.70');
  });

  it('formats zero', () => {
    expect(formatMoney(0)).toBe('₹0.00');
  });

  it('returns an em dash for null/undefined', () => {
    expect(formatMoney(null)).toBe('—');
    expect(formatMoney(undefined)).toBe('—');
  });
});

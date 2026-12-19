import { describe, it, expect } from 'vitest';
import { toPaise, fromPaise, addPaise, pct } from './money.js';

describe('toPaise', () => {
  it('converts rupee strings to integer paise', () => {
    expect(toPaise('1234.50')).toBe(123450);
    expect(toPaise('0')).toBe(0);
    expect(toPaise('5')).toBe(500);
    expect(toPaise('0.1')).toBe(10);
    expect(toPaise('0.05')).toBe(5);
  });

  it('accepts whole-number inputs (number type)', () => {
    expect(toPaise(20000)).toBe(2000000);
  });

  it('rejects more than two decimals, negatives and junk', () => {
    expect(() => toPaise('1.234')).toThrow();
    expect(() => toPaise('-5')).toThrow();
    expect(() => toPaise('abc')).toThrow();
    expect(() => toPaise('')).toThrow();
    expect(() => toPaise(null)).toThrow();
    expect(() => toPaise('1e3')).toThrow();
  });
});

describe('fromPaise', () => {
  it('formats paise as a two-decimal string', () => {
    expect(fromPaise(123450)).toBe('1234.50');
    expect(fromPaise(5)).toBe('0.05');
    expect(fromPaise(0)).toBe('0.00');
    expect(fromPaise(100)).toBe('1.00');
  });

  it('rejects non-integers', () => {
    expect(() => fromPaise(1.5)).toThrow();
  });
});

describe('addPaise', () => {
  it('avoids the 0.1 + 0.2 float trap', () => {
    expect(fromPaise(addPaise(toPaise('0.10'), toPaise('0.20')))).toBe('0.30');
  });

  it('adds many values', () => {
    expect(addPaise(100, 250, 5)).toBe(355);
  });
});

describe('pct', () => {
  it('computes percentage rounded to 2 decimals', () => {
    expect(pct(2000000, 10000000)).toBe(20);
    expect(pct(1, 3)).toBe(33.33);
    expect(pct(2, 3)).toBe(66.67);
  });

  it('returns 0 when whole is 0', () => {
    expect(pct(500, 0)).toBe(0);
  });

  it('is exact at policy boundaries', () => {
    // 20000 of 100000 rupees is exactly 20%
    expect(pct(toPaise('20000'), toPaise('100000'))).toBe(20);
  });
});

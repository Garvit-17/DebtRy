import { describe, it, expect } from 'vitest';
import { parsers } from './parsers.js';

describe('parsers.text', () => {
  it('trims and requires non-empty when required', () => {
    expect(parsers.text(' Hi ', { required: true })).toEqual({ value: 'Hi' });
    expect(parsers.text('', { required: true }).error).toMatch(/required/i);
    expect(parsers.text(null, { required: false })).toEqual({ value: null });
  });
});

describe('parsers.money', () => {
  it('parses plain and Indian-grouped rupee amounts', () => {
    expect(parsers.money('1234.50')).toEqual({ value: '1234.50' });
    expect(parsers.money('₹1,25,000.50')).toEqual({ value: '125000.50' });
    expect(parsers.money(5000)).toEqual({ value: '5000.00' });
    expect(parsers.money('0')).toEqual({ value: '0.00' });
  });

  it('rejects negatives, junk and more than 2 decimals', () => {
    expect(parsers.money('-5').error).toBeTruthy();
    expect(parsers.money('abc').error).toBeTruthy();
    expect(parsers.money('10.256').error).toBeTruthy();
  });
});

describe('parsers.int', () => {
  it('parses whole numbers and rejects decimals/negatives', () => {
    expect(parsers.int('12')).toEqual({ value: 12 });
    expect(parsers.int('12.5').error).toBeTruthy();
    expect(parsers.int('-3').error).toBeTruthy();
  });
});

describe('parsers.date', () => {
  it('parses DD-MM-YYYY text', () => {
    const r = parsers.date('31-12-2025');
    expect(r.value.toISOString().slice(0, 10)).toBe('2025-12-31');
  });

  it('parses a real Excel Date cell as UTC date parts', () => {
    const d = new Date(Date.UTC(2025, 0, 15, 10, 30));
    expect(parsers.date(d).value.toISOString().slice(0, 10)).toBe('2025-01-15');
  });

  it('rejects an impossible calendar date and wrong formats', () => {
    expect(parsers.date('31-02-2025').error).toBeTruthy();
    expect(parsers.date('2025-13-45').error).toBeTruthy();
    expect(parsers.date('31/12/2025').error).toBeTruthy();
  });
});

describe('parsers.bool', () => {
  it('accepts Y/N/Yes/No/TRUE/FALSE case-insensitively', () => {
    for (const v of ['Y', 'y', 'Yes', 'YES', 'TRUE', 'true'])
      expect(parsers.bool(v).value).toBe(true);
    for (const v of ['N', 'No', 'FALSE', 'false']) expect(parsers.bool(v).value).toBe(false);
    expect(parsers.bool('maybe').error).toBeTruthy();
  });
});

describe('parsers.mobile / email / pincode', () => {
  it('validates a 10-digit mobile', () => {
    expect(parsers.mobile('9876543210')).toEqual({ value: '9876543210' });
    expect(parsers.mobile('12345678').error).toBeTruthy();
    expect(parsers.mobile('+919876543210')).toEqual({ value: '9876543210' });
  });
  it('validates email', () => {
    expect(parsers.email('a@b.com')).toEqual({ value: 'a@b.com' });
    expect(parsers.email('not-an-email').error).toBeTruthy();
  });
  it('validates a 6-digit pincode', () => {
    expect(parsers.pincode('400001')).toEqual({ value: '400001' });
    expect(parsers.pincode('4000').error).toBeTruthy();
  });
});

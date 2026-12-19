// Money is handled as integer paise in code. No floating-point maths on money.
const MONEY_RE = /^\d+(\.\d{1,2})?$/;

export function toPaise(value) {
  if (value === null || value === undefined) throw new TypeError('Invalid money value');
  const str = typeof value === 'number' ? String(value) : String(value).trim();
  if (!MONEY_RE.test(str)) throw new TypeError(`Invalid money value: "${str}"`);
  const [rupees, decimals = ''] = str.split('.');
  return Number(rupees) * 100 + Number(decimals.padEnd(2, '0'));
}

export function fromPaise(paise) {
  if (!Number.isInteger(paise)) throw new TypeError('Paise must be an integer');
  const sign = paise < 0 ? '-' : '';
  const abs = Math.abs(paise);
  return `${sign}${Math.floor(abs / 100)}.${String(abs % 100).padStart(2, '0')}`;
}

export function addPaise(...values) {
  return values.reduce((sum, v) => {
    if (!Number.isInteger(v)) throw new TypeError('Paise must be an integer');
    return sum + v;
  }, 0);
}

// Percentage of `part` in `whole` (both integer paise), rounded to 2 decimals. 0 when whole is 0.
export function pct(part, whole) {
  if (whole === 0) return 0;
  return Math.round((part * 10000) / whole) / 100;
}

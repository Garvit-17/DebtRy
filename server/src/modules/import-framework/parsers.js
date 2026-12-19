const req = (raw, opts) => {
  if (raw === null || raw === undefined || raw === '') {
    return opts?.required ? { error: 'This field is required' } : { value: null };
  }
  return null;
};

function text(raw, opts = {}) {
  const r = req(raw, opts);
  if (r) return r;
  return { value: String(raw).trim() };
}

// Strips ₹, spaces and Indian/plain thousands separators, then reuses the exact money rule.
function money(raw, opts = {}) {
  const r = req(raw, opts);
  if (r) return r;
  const cleaned = String(raw).replace(/[₹\s,]/g, '');
  if (!/^\d+(\.\d{1,2})?$/.test(cleaned)) return { error: `"${raw}" is not a valid amount` };
  const [rupees, decimals = '00'] = cleaned.split('.');
  return { value: `${Number(rupees)}.${decimals.padEnd(2, '0')}` };
}

function int(raw, opts = {}) {
  const r = req(raw, opts);
  if (r) return r;
  const s = String(raw).trim();
  if (!/^\d+$/.test(s)) return { error: `"${raw}" is not a whole number` };
  return { value: Number(s) };
}

function decimal(raw, opts = {}) {
  return money(raw, opts);
}

const DATE_RE = /^(\d{2})-(\d{2})-(\d{4})$/;
function date(raw, opts = {}) {
  const r = req(raw, opts);
  if (r) return r;
  if (raw instanceof Date) {
    if (Number.isNaN(raw.getTime())) return { error: 'Invalid date' };
    return { value: new Date(Date.UTC(raw.getUTCFullYear(), raw.getUTCMonth(), raw.getUTCDate())) };
  }
  const m = DATE_RE.exec(String(raw).trim());
  if (!m) return { error: `"${raw}" must be a date in DD-MM-YYYY format` };
  const [, dd, mm, yyyy] = m;
  const d = new Date(Date.UTC(Number(yyyy), Number(mm) - 1, Number(dd)));
  const valid =
    d.getUTCFullYear() === Number(yyyy) &&
    d.getUTCMonth() === Number(mm) - 1 &&
    d.getUTCDate() === Number(dd);
  if (!valid) return { error: `"${raw}" is not a real calendar date` };
  return { value: d };
}

function bool(raw, opts = {}) {
  const r = req(raw, opts);
  if (r) return r;
  const s = String(raw).trim().toLowerCase();
  if (['y', 'yes', 'true'].includes(s)) return { value: true };
  if (['n', 'no', 'false'].includes(s)) return { value: false };
  return { error: `"${raw}" must be Y/N, Yes/No or TRUE/FALSE` };
}

function mobile(raw, opts = {}) {
  const r = req(raw, opts);
  if (r) return r;
  const digits = String(raw)
    .replace(/\D/g, '')
    .replace(/^91(?=\d{10}$)/, '');
  if (!/^\d{10}$/.test(digits)) return { error: `"${raw}" is not a 10-digit mobile number` };
  return { value: digits };
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
function email(raw, opts = {}) {
  const r = req(raw, opts);
  if (r) return r;
  const s = String(raw).trim().toLowerCase();
  if (!EMAIL_RE.test(s)) return { error: `"${raw}" is not a valid email` };
  return { value: s };
}

function pincode(raw, opts = {}) {
  const r = req(raw, opts);
  if (r) return r;
  const s = String(raw).trim();
  if (!/^\d{6}$/.test(s)) return { error: `"${raw}" must be a 6-digit pincode` };
  return { value: s };
}

function url(raw, opts = {}) {
  const r = req(raw, opts);
  if (r) return r;
  return { value: String(raw).trim() };
}

export const parsers = { text, money, decimal, int, date, bool, mobile, email, pincode, url };

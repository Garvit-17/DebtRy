import { parsers } from './parsers.js';

const normalise = (s) =>
  String(s)
    .trim()
    .toLowerCase()
    .replace(/[\s_-]+/g, '');

// Maps file headers -> column key using exact header name or any documented alias,
// ignoring case, spaces, underscores and hyphens. Returns which required columns are missing.
export function matchHeaders(fileHeaders, config) {
  const lookup = new Map();
  for (const col of config.columns) {
    for (const name of [col.header, ...(col.aliases ?? [])]) {
      lookup.set(normalise(name), col.key);
    }
  }
  const headerToKey = {};
  for (const h of fileHeaders) {
    const key = lookup.get(normalise(h));
    if (key) headerToKey[h] = key;
  }
  const matchedKeys = new Set(Object.values(headerToKey));
  const missing = config.columns
    .filter((c) => c.required && !matchedKeys.has(c.key))
    .map((c) => c.header);
  return { headerToKey, missing };
}

// Validates and classifies every row. Pure: no database, no file I/O.
// existingIds: Set of keys already present, to tell New from Updated.
// existingLoanIds: Set of loan ids known to exist, required when config.mustExistIn === 'loan'.
export function processRows(
  rows,
  config,
  headerToKey,
  existingIds = new Set(),
  existingLoanIds = new Set(),
) {
  const keyToHeader = Object.fromEntries(Object.entries(headerToKey).map(([h, k]) => [k, h]));
  const seenAt = new Map(); // key value -> first rowNo seen

  const parsed = rows.map((row) => {
    const payload = {};
    const issues = [];
    for (const col of config.columns) {
      const header = keyToHeader[col.key];
      const raw = header ? row.cells[header] : undefined;
      const parser = parsers[col.type] ?? parsers.text;
      const { value, error } = parser(raw, { required: col.required });
      if (error) issues.push(`${col.key}: ${error}`);
      else payload[col.key] = value;
    }
    return { rowNo: row.rowNo, payload, issues };
  });

  if (config.mustExistIn === 'loan') {
    for (const p of parsed) {
      const key = p.payload[config.keyColumn];
      if (key !== undefined && key !== null && !existingLoanIds.has(key)) {
        p.issues.push('Loan not found; upload loan data first');
      }
    }
  }

  if (config.uniqueInFile) {
    for (const p of parsed) {
      const key = p.payload[config.keyColumn];
      if (key === undefined || key === null) continue;
      if (seenAt.has(key)) {
        const firstRow = seenAt.get(key);
        p.issues.push(`${config.keyColumn}: duplicate of row ${firstRow} (same value "${key}")`);
        const first = parsed.find((x) => x.rowNo === firstRow);
        first.issues.push(`${config.keyColumn}: duplicate of row ${p.rowNo} (same value "${key}")`);
      } else {
        seenAt.set(key, p.rowNo);
      }
    }
  }

  return parsed.map((p) => {
    if (p.issues.length > 0) {
      return { rowNo: p.rowNo, result: 'Error', issue: p.issues.join('; '), payload: p.payload };
    }
    const key = p.payload[config.keyColumn];
    const result = existingIds.has(key) ? 'Updated' : 'New';
    return { rowNo: p.rowNo, result, issue: null, payload: p.payload };
  });
}

// Maps a parsed row payload (column keys) to Prisma field names (column.dbField),
// skipping columns with no dbField (accepted but not persisted) and payload keys
// the config doesn't describe.
export function toDbFields(config, payload) {
  const out = {};
  for (const col of config.columns) {
    if (col.dbField && payload[col.key] !== undefined) out[col.dbField] = payload[col.key];
  }
  return out;
}

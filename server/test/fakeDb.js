// Minimal in-memory stand-in for the Prisma client, used by unit tests (no database needed).
// Supports only the calls the services make. Real DB behaviour is verified against local Postgres.
import { randomUUID } from 'node:crypto';

function matches(row, where = {}) {
  return Object.entries(where).every(([key, cond]) => {
    if (key === 'OR') return cond.some((w) => matches(row, w));
    if (key === 'AND') return cond.every((w) => matches(row, w));
    if (key === 'NOT') return !matches(row, cond);
    if (cond && typeof cond === 'object' && !(cond instanceof Date)) {
      if ('contains' in cond) {
        return String(row[key] ?? '')
          .toLowerCase()
          .includes(String(cond.contains).toLowerCase());
      }
      if ('in' in cond) return cond.in.includes(row[key]);
      if ('not' in cond) return row[key] !== cond.not;
      if ('gte' in cond || 'lte' in cond) {
        if ('gte' in cond && !(row[key] >= cond.gte)) return false;
        if ('lte' in cond && !(row[key] <= cond.lte)) return false;
        return true;
      }
    }
    return row[key] === cond;
  });
}

function uniqueError(field) {
  const err = new Error(`Unique constraint failed on ${field}`);
  err.code = 'P2002';
  err.meta = { target: [field] };
  return err;
}

// A generic in-memory table: enough Prisma-shaped methods for the services in this project.
function sortRows(result, orderBy) {
  if (!orderBy) return result;
  const [spec] = [].concat(orderBy);
  const [field, dir] = Object.entries(spec)[0];
  result.sort((a, b) => {
    const av = a[field] instanceof Date ? a[field].getTime() : a[field];
    const bv = b[field] instanceof Date ? b[field].getTime() : b[field];
    const cmp = av > bv ? 1 : av < bv ? -1 : 0;
    return dir === 'desc' ? -cmp : cmp;
  });
  return result;
}

function makeTable(rows, { pk = 'id', genId = () => randomUUID(), uniqueFields = [], defaults = {} } = {}) {
  const find = (where) => rows.find((r) => matches(r, where));
  return {
    async findUnique({ where }) {
      const [k, v] = Object.entries(where)[0];
      const row = rows.find((r) => r[k] === v);
      return row ? { ...row } : null;
    },
    async findFirst({ where, orderBy } = {}) {
      const matched = rows.filter((r) => matches(r, where)).map((r) => ({ ...r }));
      return sortRows(matched, orderBy)[0] ?? null;
    },
    async findMany({ where, orderBy, skip = 0, take } = {}) {
      const result = sortRows(
        rows.filter((r) => matches(r, where)).map((r) => ({ ...r })),
        orderBy,
      );
      return result.slice(skip, take === undefined ? undefined : skip + take);
    },
    async count({ where } = {}) {
      return rows.filter((r) => matches(r, where)).length;
    },
    async create({ data }) {
      for (const f of uniqueFields) {
        if (data[f] !== undefined && rows.some((r) => r[f] === data[f])) throw uniqueError(f);
      }
      const now = new Date();
      const row = { [pk]: genId(), createdAt: now, updatedAt: now, ...defaults, ...data };
      rows.push(row);
      return { ...row };
    },
    async createMany({ data }) {
      for (const d of data) {
        const now = new Date();
        rows.push({ [pk]: genId(), createdAt: now, updatedAt: now, ...defaults, ...d });
      }
      return { count: data.length };
    },
    async update({ where, data }) {
      const row = find(where);
      if (!row) throw new Error('Record not found');
      for (const f of uniqueFields) {
        if (f in data && rows.some((r) => r !== row && r[f] === data[f])) throw uniqueError(f);
      }
      Object.assign(row, data, { updatedAt: new Date() });
      return { ...row };
    },
    async updateMany({ where, data }) {
      const matched = rows.filter((r) => matches(r, where));
      for (const row of matched) Object.assign(row, data, { updatedAt: new Date() });
      return { count: matched.length };
    },
    async upsert({ where, create, update }) {
      const row = find(where);
      if (row) {
        Object.assign(row, update, { updatedAt: new Date() });
        return { ...row };
      }
      const now = new Date();
      const created = { [pk]: genId(), createdAt: now, updatedAt: now, ...defaults, ...create };
      rows.push(created);
      return { ...created };
    },
  };
}

// Statuses that mean a case is no longer "open" for the one-open-case-per-loan rule.
const CLOSED_CASE_STATUSES = ['Rejected', 'CustRejected', 'Closed'];

export function createFakeDb() {
  const db = {
    _users: [],
    _audit: [],
    _auditId: 1n,
    _loans: [],
    _uploads: [],
    _uploadRows: [],
    _uploadRowId: 1n,
    _collaterals: [],
    _additionalData: [],
    _policies: [],
    _cases: [],
    _caseComponents: [],
    _paymentPlanItems: [],
    _approvalSteps: [],
    _caseDocuments: [],
    _caseSeq: 0n,
    _notifications: [],
    _ledgerEntries: [],
    _ledgerInstalments: [],
    _payments: [],
  };

  db.user = makeTable(db._users, { uniqueFields: ['email', 'employeeId'], defaults: { designation: null, reportingManagerId: null, isActive: true } });
  db.auditLog = {
    async create({ data }) {
      const row = { id: db._auditId++, createdAt: new Date(), ...data };
      db._audit.push(row);
      return { ...row };
    },
    async findMany({ where, skip = 0, take } = {}) {
      const rows = db._audit.filter((a) => matches(a, where)).sort((a, b) => Number(b.id - a.id));
      return rows.slice(skip, take === undefined ? undefined : skip + take);
    },
    async count({ where } = {}) {
      return db._audit.filter((a) => matches(a, where)).length;
    },
  };
  db.loan = makeTable(db._loans, { pk: 'loanId', genId: () => undefined });
  db.dataUpload = makeTable(db._uploads);
  // deleteMany mutates the array in place (splice), not by reassigning db._xxx:
  // makeTable's other methods close over this same array reference, and a
  // reassignment here would silently detach them from future writes.
  function deleteInPlace(rows, where) {
    let removed = 0;
    for (let i = rows.length - 1; i >= 0; i--) {
      if (matches(rows[i], where)) {
        rows.splice(i, 1);
        removed++;
      }
    }
    return { count: removed };
  }
  db.uploadRow = {
    ...makeTable(db._uploadRows, { genId: () => db._uploadRowId++ }),
    async deleteMany({ where }) {
      return deleteInPlace(db._uploadRows, where);
    },
  };
  db.collateral = {
    ...makeTable(db._collaterals),
    async deleteMany({ where }) {
      return deleteInPlace(db._collaterals, where);
    },
  };
  db.additionalData = makeTable(db._additionalData, { pk: 'loanId', genId: () => undefined });
  db.policy = makeTable(db._policies, { uniqueFields: ['version'] });

  db.settlementCase = {
    ...makeTable(db._cases, { genId: () => undefined }),
    async create({ data }) {
      const openExists = db._cases.some(
        (c) => c.loanId === data.loanId && !CLOSED_CASE_STATUSES.includes(c.status),
      );
      if (openExists) throw uniqueError('loan_id');
      const now = new Date();
      const row = { createdAt: now, updatedAt: now, ...data };
      db._cases.push(row);
      return { ...row };
    },
  };
  db.caseComponentRow = {
    ...makeTable(db._caseComponents),
    async deleteMany({ where }) {
      return deleteInPlace(db._caseComponents, where);
    },
  };
  db.paymentPlanItem = {
    ...makeTable(db._paymentPlanItems),
    async deleteMany({ where }) {
      return deleteInPlace(db._paymentPlanItems, where);
    },
  };
  db.approvalStep = makeTable(db._approvalSteps);
  db.caseDocument = makeTable(db._caseDocuments);
  db.notificationLog = makeTable(db._notifications);
  db.ledgerEntry = makeTable(db._ledgerEntries);
  db.ledgerInstalment = makeTable(db._ledgerInstalments);
  db.payment = makeTable(db._payments);

  // Simulates `SELECT nextval('settlement_case_seq') AS val`, and the `SELECT ... FOR UPDATE`
  // row lock the approvals module issues before deciding a case. fakeDb's `$transaction` runs
  // its callback to completion with no interleaving, so there is nothing to actually lock —
  // this is a documented no-op kept only so the same service code runs against both backends.
  db.$queryRaw = async (strings) => {
    const sql = strings.join('');
    if (sql.includes('settlement_case_seq')) {
      db._caseSeq += 1n;
      return [{ val: db._caseSeq }];
    }
    if (sql.includes('FOR UPDATE')) {
      return [];
    }
    throw new Error(`fakeDb.$queryRaw: unsupported query: ${sql}`);
  };

  // Real Prisma rolls back on error. The fake does too, by snapshotting every table.
  db.$transaction = async (fn) => {
    const snap = {
      users: db._users.map((u) => ({ ...u })),
      audit: [...db._audit],
      auditId: db._auditId,
      loans: db._loans.map((l) => ({ ...l })),
      uploads: db._uploads.map((u) => ({ ...u })),
      uploadRows: db._uploadRows.map((r) => ({ ...r })),
      uploadRowId: db._uploadRowId,
      collaterals: db._collaterals.map((r) => ({ ...r })),
      additionalData: db._additionalData.map((r) => ({ ...r })),
      policies: db._policies.map((r) => ({ ...r })),
      cases: db._cases.map((r) => ({ ...r })),
      caseComponents: db._caseComponents.map((r) => ({ ...r })),
      paymentPlanItems: db._paymentPlanItems.map((r) => ({ ...r })),
      approvalSteps: db._approvalSteps.map((r) => ({ ...r })),
      caseDocuments: db._caseDocuments.map((r) => ({ ...r })),
      caseSeq: db._caseSeq,
      notifications: db._notifications.map((r) => ({ ...r })),
      ledgerEntries: db._ledgerEntries.map((r) => ({ ...r })),
      ledgerInstalments: db._ledgerInstalments.map((r) => ({ ...r })),
      payments: db._payments.map((r) => ({ ...r })),
    };
    try {
      return await fn(db);
    } catch (err) {
      db._users = snap.users;
      db._audit = snap.audit;
      db._auditId = snap.auditId;
      db._loans = snap.loans;
      db._uploads = snap.uploads;
      db._uploadRows = snap.uploadRows;
      db._uploadRowId = snap.uploadRowId;
      db._collaterals = snap.collaterals;
      db._additionalData = snap.additionalData;
      db._policies = snap.policies;
      db._cases = snap.cases;
      db._caseComponents = snap.caseComponents;
      db._paymentPlanItems = snap.paymentPlanItems;
      db._approvalSteps = snap.approvalSteps;
      db._caseDocuments = snap.caseDocuments;
      db._caseSeq = snap.caseSeq;
      db._notifications = snap.notifications;
      db._ledgerEntries = snap.ledgerEntries;
      db._ledgerInstalments = snap.ledgerInstalments;
      db._payments = snap.payments;
      throw err;
    }
  };

  return db;
}

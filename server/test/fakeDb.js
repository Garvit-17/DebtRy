// Minimal in-memory stand-in for the Prisma client, used by unit tests (no database needed).
// Supports only the calls the services make. Real DB behaviour is verified once Neon is connected.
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

export function createFakeDb() {
  const db = {
    _users: [],
    _audit: [],
    _auditId: 1n,
    user: {
      async findUnique({ where }) {
        const [k, v] = Object.entries(where)[0];
        const row = db._users.find((u) => u[k] === v);
        return row ? { ...row } : null;
      },
      async findFirst({ where }) {
        const row = db._users.find((u) => matches(u, where));
        return row ? { ...row } : null;
      },
      async findMany({ where, skip = 0, take } = {}) {
        const rows = db._users.filter((u) => matches(u, where)).map((u) => ({ ...u }));
        return rows.slice(skip, take === undefined ? undefined : skip + take);
      },
      async count({ where } = {}) {
        return db._users.filter((u) => matches(u, where)).length;
      },
      async create({ data }) {
        for (const f of ['email', 'employeeId']) {
          if (db._users.some((u) => u[f] === data[f])) throw uniqueError(f);
        }
        const now = new Date();
        const row = {
          id: randomUUID(),
          designation: null,
          reportingManagerId: null,
          isActive: true,
          createdAt: now,
          updatedAt: now,
          ...data,
        };
        db._users.push(row);
        return { ...row };
      },
      async update({ where, data }) {
        const row = db._users.find((u) => u.id === where.id);
        if (!row) throw new Error('Record not found');
        for (const f of ['email', 'employeeId']) {
          if (f in data && db._users.some((u) => u !== row && u[f] === data[f]))
            throw uniqueError(f);
        }
        Object.assign(row, data, { updatedAt: new Date() });
        return { ...row };
      },
    },
    auditLog: {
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
    },
    // Real Prisma rolls back on error. The fake does too, by snapshotting.
    async $transaction(fn) {
      const snap = {
        users: db._users.map((u) => ({ ...u })),
        audit: [...db._audit],
        id: db._auditId,
      };
      try {
        return await fn(db);
      } catch (err) {
        db._users = snap.users;
        db._audit = snap.audit;
        db._auditId = snap.id;
        throw err;
      }
    },
  };
  return db;
}

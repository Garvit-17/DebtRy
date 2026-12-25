// Dev-only: runs the real API on an in-memory fake database so the UI can be tried without Neon.
// Usage: node server/test/devFakeServer.js   (port 4000). Data resets on every start.
import { createApp } from '../src/app.js';
import { createFakeDb } from './fakeDb.js';
import { hashPassword } from '../src/lib/password.js';

const db = createFakeDb();
const passwordHash = await hashPassword('Passw0rd1');
const mk = (email, employeeId, role, designation = null, first = employeeId) =>
  db.user.create({
    data: {
      firstName: first,
      lastName: 'Demo',
      mobile: '9999999999',
      email,
      employeeId,
      role,
      designation,
      passwordHash,
    },
  });
const admin = await mk('admin@clearx.test', 'A001', 'admin', null, 'Admin');
await mk('maker1@clearx.test', 'M001', 'maker', null, 'Maya');
await mk('acm@clearx.test', 'C001', 'checker', 'ACM', 'Arun');
await mk('zcm@clearx.test', 'C002', 'checker', 'ZCM', 'Zoya');

await db.loan.create({
  data: {
    loanId: 'LN000001',
    product: 'Personal Loan',
    currentDpd: 45,
    isNpa: false,
    totalPrincipalOutstanding: '181460.89',
    totalInterestDue: '21841.37',
    totalFeesDue: '1065.48',
    customerName: 'Rahul Sharma',
    mobile: '9876543210',
  },
});

const { SAMPLE_POLICY } = await import('../src/modules/policy/sample.js');
await db.policy.create({
  data: { version: 1, isActive: true, rulesJson: SAMPLE_POLICY, createdBy: admin.id },
});

const config = { CLIENT_ORIGIN: 'http://localhost:5173', JWT_SECRET: 'dev-fake', PORT: 4000 };
createApp({ config, db, checkDb: async () => {} }).listen(4000, () =>
  console.log('Fake-DB API on http://localhost:4000'),
);

// Demo data: 1 admin, 2 makers, 5 checkers (one per designation). Safe to run many times.
// All demo users share one weak password, so this refuses to run in production.
import { PrismaClient } from '@prisma/client';
import { hashPassword } from '../src/lib/password.js';

if (process.env.NODE_ENV === 'production') {
  console.error('Refusing to seed demo users when NODE_ENV=production');
  process.exit(1);
}

export const DEMO_PASSWORD = 'Passw0rd1';

const USERS = [
  {
    email: 'admin@clearx.test',
    employeeId: 'ADM001',
    firstName: 'Anita',
    lastName: 'Admin',
    role: 'admin',
  },
  {
    email: 'maker1@clearx.test',
    employeeId: 'MKR001',
    firstName: 'Maya',
    lastName: 'Maker',
    role: 'maker',
  },
  {
    email: 'maker2@clearx.test',
    employeeId: 'MKR002',
    firstName: 'Manish',
    lastName: 'Maker',
    role: 'maker',
  },
  {
    email: 'acm@clearx.test',
    employeeId: 'CHK001',
    firstName: 'Arun',
    lastName: 'Area',
    role: 'checker',
    designation: 'ACM',
    manager: 'zcm@clearx.test',
  },
  {
    email: 'zcm@clearx.test',
    employeeId: 'CHK002',
    firstName: 'Zoya',
    lastName: 'Zonal',
    role: 'checker',
    designation: 'ZCM',
    manager: 'ncm@clearx.test',
  },
  {
    email: 'ncm@clearx.test',
    employeeId: 'CHK003',
    firstName: 'Nikhil',
    lastName: 'National',
    role: 'checker',
    designation: 'NCM',
    manager: 'ed@clearx.test',
  },
  {
    email: 'ed@clearx.test',
    employeeId: 'CHK004',
    firstName: 'Esha',
    lastName: 'Director',
    role: 'checker',
    designation: 'ED',
    manager: 'ceo@clearx.test',
  },
  {
    email: 'ceo@clearx.test',
    employeeId: 'CHK005',
    firstName: 'Chetan',
    lastName: 'Chief',
    role: 'checker',
    designation: 'CEO',
  },
];

const prisma = new PrismaClient();
try {
  const passwordHash = await hashPassword(DEMO_PASSWORD);
  const ids = {};
  for (const entry of USERS) {
    const u = { ...entry };
    delete u.manager; // only used in the second pass
    const data = { ...u, designation: u.designation ?? null, mobile: '9000000000', isActive: true };
    const row = await prisma.user.upsert({
      where: { email: u.email },
      update: { ...data }, // keeps existing password hash: re-seeding never resets it
      create: { ...data, passwordHash },
    });
    ids[u.email] = row.id;
  }
  // second pass: reporting chain ACM -> ZCM -> NCM -> ED -> CEO
  for (const u of USERS.filter((x) => x.manager)) {
    await prisma.user.update({
      where: { email: u.email },
      data: { reportingManagerId: ids[u.manager] },
    });
  }
  const total = await prisma.user.count();
  console.log(`Seed done. ${USERS.length} demo users ensured, ${total} users in database.`);
} finally {
  await prisma.$disconnect();
}

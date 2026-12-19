import { PrismaClient } from '@prisma/client';

let client;

// Created lazily so importing this file never needs a database.
export function getPrisma() {
  client ??= new PrismaClient();
  return client;
}

export async function checkDb() {
  await getPrisma().$queryRaw`SELECT 1`;
}

// Forwards every property access to the real client, created on first use.
export const lazyDb = new Proxy(
  {},
  {
    get: (_t, prop) => {
      const value = getPrisma()[prop];
      return typeof value === 'function' ? value.bind(getPrisma()) : value;
    },
  },
);

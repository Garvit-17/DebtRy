import { z } from 'zod';
import { DESIGNATIONS } from '../users/schema.js';

const FIELDS = [
  'principal_waiver',
  'principal_waiver_pct',
  'interest_waiver',
  'interest_waiver_pct',
  'charges_waiver',
  'charges_waiver_pct',
  'total_waiver',
  'total_waiver_pct',
  'current_dpd',
  'is_npa',
];

const OPS = ['<', '<=', '>', '>=', '==', '!='];

export const COMPONENTS = ['principal', 'interest', 'charges', 'total'];

const condition = z.object({
  field: z.enum(FIELDS),
  op: z.enum(OPS),
  value: z.union([z.number(), z.boolean()]),
});

const whenClause = z
  .object({
    all: z.array(condition).min(1).optional(),
    any: z.array(condition).min(1).optional(),
  })
  .refine((v) => Boolean(v.all) !== Boolean(v.any), {
    message: 'Exactly one of "all" or "any" is required',
  });

const level = z.object({
  level: z.number().int().min(1),
  designations: z.array(z.enum(DESIGNATIONS)).min(1),
  type: z.enum(['AND', 'OR']),
});

const rule = z.object({
  name: z.string().trim().min(1),
  component: z.enum(COMPONENTS),
  when: whenClause,
  then: z.array(level),
  else: z.array(level).default([]),
});

export const rulesJsonSchema = z.object({ rules: z.array(rule) });

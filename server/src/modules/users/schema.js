import { z } from 'zod';
import { PASSWORD_RULE } from '../../lib/password.js';

export const ROLES = ['maker', 'checker', 'admin'];
export const DESIGNATIONS = ['ACM', 'ZCM', 'NCM', 'ED', 'CEO'];

// Checker must have a designation; maker and admin must not. Returns a message or null.
export function designationProblem(role, designation) {
  if (role === 'checker' && !designation) return 'Designation is required for checkers';
  if (role !== 'checker' && designation) return 'Only checkers can have a designation';
  return null;
}

const name = z.string().trim().min(1, 'Required');

const base = z.object({
  firstName: name,
  lastName: name,
  employeeId: z.string().trim().min(1, 'Required'),
  mobile: z
    .string()
    .trim()
    .regex(/^\d{10}$/, 'Mobile must be 10 digits'),
  email: z.string().trim().toLowerCase().email('Enter a valid email'),
  password: z.string().regex(PASSWORD_RULE, 'At least 8 characters, with a letter and a number'),
  role: z.enum(ROLES),
  designation: z.enum(DESIGNATIONS).nullish(),
  reportingManagerId: z.string().min(1).nullish(),
});

export const createUserSchema = base.superRefine((v, ctx) => {
  const msg = designationProblem(v.role, v.designation);
  if (msg) ctx.addIssue({ code: 'custom', path: ['designation'], message: msg });
});

// Partial update; the designation rule is checked in the service on the merged result.
export const updateUserSchema = base.partial().extend({ isActive: z.boolean().optional() });

export const listUsersQuery = z.object({
  role: z.enum(ROLES).optional(),
  status: z.enum(['active', 'inactive']).optional(),
  search: z.string().trim().optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});

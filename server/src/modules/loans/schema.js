import { z } from 'zod';

export const listLoansQuery = z.object({
  search: z.string().trim().optional(),
  product: z.string().trim().optional(),
  city: z.string().trim().optional(),
  isNpa: z.coerce.boolean().optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});

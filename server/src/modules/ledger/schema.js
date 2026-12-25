import { z } from 'zod';

export const listQuerySchema = z.object({
  status: z.string().trim().min(1).optional(),
  search: z.string().trim().min(1).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(200).default(50),
});

// Shape only: "not in the future" / "> 0" / valid mode are business-rule checks enforced
// in recordPayment with the spec's 422 status, not request-shape validation here.
export const paymentBodySchema = z.object({
  payment_date: z.string().trim().min(1),
  amount: z.number(),
  mode: z.string().trim().min(1),
  reference_no: z.string().trim().optional(),
  remarks: z.string().trim().optional(),
});

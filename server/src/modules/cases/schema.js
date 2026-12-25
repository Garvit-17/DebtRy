import { z } from 'zod';

const waiversSchema = z.object({
  principal: z.number().min(0),
  interest: z.number().min(0),
  charges: z.number().min(0),
});

const planItemSchema = z.object({
  due_date: z.coerce.date(),
  amount: z.number().gt(0),
});

export const caseInputSchema = z.object({
  loan_id: z.string().trim().min(1),
  waivers: waiversSchema,
  payment_plan: z.array(planItemSchema).min(1),
  maker_remarks: z.string().trim().optional(),
});

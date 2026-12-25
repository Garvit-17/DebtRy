import { z } from 'zod';

// Whether `note` is actually *required* (response: "rejected") is a business-rule check
// that runs inside recordCustomerResponse after the status/role checks (see
// specs/customer-response/spec.md), so it is not enforced at the shape level here.
export const customerResponseBodySchema = z.object({
  response: z.enum(['accepted', 'rejected']),
  note: z.string().trim().min(1).optional(),
});

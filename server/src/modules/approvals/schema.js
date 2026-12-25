import { z } from 'zod';

// Comment is optional at the type level for all three decision endpoints — whether it is
// actually *required* (reject, send-back) is a business-rule check that must run in order
// after the case/role/turn checks (see specs/approvals/spec.md), so it belongs to
// decideCase's own 422 check, not to request-shape validation here.
export const decisionBodySchema = z.object({
  comment: z.string().trim().min(1).optional(),
});

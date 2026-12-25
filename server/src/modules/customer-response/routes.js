import { Router } from 'express';
import { authenticate } from '../../middleware/auth.js';
import { requireRole } from '../../middleware/requireRole.js';
import { validationError } from '../../lib/errors.js';
import { shareWithCustomer, recordCustomerResponse } from './service.js';
import { customerResponseBodySchema } from './schema.js';

export function customerResponseRouter({ db, config }) {
  const router = Router();
  // No `router.use(authenticate(...))`: this router is mounted with no path prefix (its
  // routes live under /cases/:id/*, shared with casesRouter's own /cases prefix), so a
  // blanket `use` would run authenticate on every request that falls through to it,
  // including an unmatched /cases/* route that should 404 instead of 401 (the same
  // mounting bug approvalsRouter hit first - see its routes.js).
  const auth = authenticate({ db, secret: config.JWT_SECRET });

  router.post('/cases/:id/share', auth, requireRole('maker'), async (req, res, next) => {
    try {
      res.json({ case: await shareWithCustomer(db, req.user, req.params.id) });
    } catch (err) {
      next(err);
    }
  });

  router.post('/cases/:id/customer-response', auth, requireRole('maker'), async (req, res, next) => {
    try {
      const result = customerResponseBodySchema.safeParse(req.body ?? {});
      if (!result.success) {
        const details = result.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message }));
        throw validationError('Invalid request body', details);
      }
      res.json({ case: await recordCustomerResponse(db, req.user, req.params.id, result.data) });
    } catch (err) {
      next(err);
    }
  });

  return router;
}

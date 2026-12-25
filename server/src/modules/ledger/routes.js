import { Router } from 'express';
import { authenticate } from '../../middleware/auth.js';
import { requireRole } from '../../middleware/requireRole.js';
import { validationError } from '../../lib/errors.js';
import { listLedger, getLedger, recordPayment } from './service.js';
import { listQuerySchema, paymentBodySchema } from './schema.js';

// Mounted at `/ledger` and the only router at that prefix, so a blanket `router.use`
// is safe here (unlike approvalsRouter/customerResponseRouter, which share a prefix
// with another router and apply auth per-route instead - see their routes.js).
export function ledgerRouter({ db, config }) {
  const router = Router();
  router.use(authenticate({ db, secret: config.JWT_SECRET }));

  router.get('/', requireRole('maker', 'admin'), async (req, res, next) => {
    try {
      const result = listQuerySchema.safeParse(req.query ?? {});
      if (!result.success) {
        const details = result.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message }));
        throw validationError('Invalid query', details);
      }
      res.json(await listLedger(db, req.user, result.data));
    } catch (err) {
      next(err);
    }
  });

  router.get('/:id', requireRole('maker', 'admin'), async (req, res, next) => {
    try {
      res.json({ entry: await getLedger(db, req.user, req.params.id) });
    } catch (err) {
      next(err);
    }
  });

  router.post('/:id/payments', requireRole('maker'), async (req, res, next) => {
    try {
      const result = paymentBodySchema.safeParse(req.body ?? {});
      if (!result.success) {
        const details = result.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message }));
        throw validationError('Invalid request body', details);
      }
      res.json({ entry: await recordPayment(db, req.user, req.params.id, result.data) });
    } catch (err) {
      next(err);
    }
  });

  return router;
}

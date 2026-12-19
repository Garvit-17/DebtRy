import { Router } from 'express';
import { authenticate } from '../../middleware/auth.js';
import { requireRole } from '../../middleware/requireRole.js';
import { listLoansQuery } from './schema.js';
import { listLoans, getLoan } from './service.js';

export function loansRouter({ db, config }) {
  const router = Router();
  router.basePath = '/loans';
  router.use(authenticate({ db, secret: config.JWT_SECRET }), requireRole('maker', 'admin'));

  router.get('/', async (req, res, next) => {
    try {
      res.json(await listLoans(db, req.user, listLoansQuery.parse(req.query)));
    } catch (err) {
      next(err);
    }
  });

  router.get('/:id', async (req, res, next) => {
    try {
      res.json({ loan: await getLoan(db, req.params.id) });
    } catch (err) {
      next(err);
    }
  });

  return router;
}

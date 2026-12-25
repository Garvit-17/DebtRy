import { Router } from 'express';
import { authenticate } from '../../middleware/auth.js';
import { requireRole } from '../../middleware/requireRole.js';
import { validationError } from '../../lib/errors.js';
import { listPending, decideCase } from './service.js';
import { decisionBodySchema } from './schema.js';

function parseComment(body) {
  const result = decisionBodySchema.safeParse(body ?? {});
  if (!result.success) {
    const details = result.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message }));
    throw validationError('Invalid request body', details);
  }
  return result.data.comment;
}

export function approvalsRouter({ db, config }) {
  const router = Router();
  // No `router.use(authenticate(...))`: this router is mounted with no path prefix (it
  // spans /approvals/* and /cases/:id/*), so a blanket `use` would run authenticate on
  // every request the app receives, including ones meant for other routers or 404s.
  const auth = authenticate({ db, secret: config.JWT_SECRET });

  router.get('/approvals/pending', auth, requireRole('checker'), async (req, res, next) => {
    try {
      res.json({ cases: await listPending(db, req.user) });
    } catch (err) {
      next(err);
    }
  });

  router.post('/cases/:id/approve', auth, requireRole('checker'), async (req, res, next) => {
    try {
      const comment = parseComment(req.body);
      res.json({ case: await decideCase(db, req.user, req.params.id, 'approve', comment) });
    } catch (err) {
      next(err);
    }
  });

  router.post('/cases/:id/reject', auth, requireRole('checker'), async (req, res, next) => {
    try {
      const comment = parseComment(req.body);
      res.json({ case: await decideCase(db, req.user, req.params.id, 'reject', comment) });
    } catch (err) {
      next(err);
    }
  });

  router.post('/cases/:id/send-back', auth, requireRole('checker'), async (req, res, next) => {
    try {
      const comment = parseComment(req.body);
      res.json({ case: await decideCase(db, req.user, req.params.id, 'send_back', comment) });
    } catch (err) {
      next(err);
    }
  });

  return router;
}

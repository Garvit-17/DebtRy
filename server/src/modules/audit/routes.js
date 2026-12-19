import { Router } from 'express';
import { z } from 'zod';
import { authenticate } from '../../middleware/auth.js';
import { requireRole } from '../../middleware/requireRole.js';

const query = z.object({
  entity_type: z.string().trim().min(1).optional(),
  entity_id: z.string().trim().min(1).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(200).default(50),
});

const toJson = (a) => ({
  id: String(a.id), // BigInt is not JSON-serialisable
  actorId: a.actorId,
  action: a.action,
  entityType: a.entityType,
  entityId: a.entityId,
  before: a.beforeJson ?? null,
  after: a.afterJson ?? null,
  createdAt: a.createdAt,
});

export function auditRouter({ db, config }) {
  const router = Router();
  router.basePath = '/audit';
  router.use(authenticate({ db, secret: config.JWT_SECRET }), requireRole('admin'));

  router.get('/', async (req, res, next) => {
    try {
      const q = query.parse(req.query);
      const where = {};
      if (q.entity_type) where.entityType = q.entity_type;
      if (q.entity_id) where.entityId = q.entity_id;
      const [items, total] = await Promise.all([
        db.auditLog.findMany({
          where,
          orderBy: [{ id: 'desc' }],
          skip: (q.page - 1) * q.pageSize,
          take: q.pageSize,
        }),
        db.auditLog.count({ where }),
      ]);
      res.json({ items: items.map(toJson), total, page: q.page, pageSize: q.pageSize });
    } catch (err) {
      next(err);
    }
  });
  return router;
}

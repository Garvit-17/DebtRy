import { Router } from 'express';
import multer from 'multer';
import { z } from 'zod';
import { authenticate } from '../../middleware/auth.js';
import { requireRole } from '../../middleware/requireRole.js';
import { createStorage } from '../../lib/storage.js';
import {
  createCase,
  resubmitCase,
  listCases,
  getCase,
  addDocuments,
  previewRoute,
} from './service.js';

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024, files: 20 },
});

const listQuery = z.object({
  status: z.string().trim().min(1).optional(),
  search: z.string().trim().min(1).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(200).default(50),
});

export function casesRouter({ db, config }) {
  const router = Router();
  router.basePath = '/cases';
  const storage = createStorage(config.UPLOAD_DIR ?? './uploads');
  router.use(authenticate({ db, secret: config.JWT_SECRET }));

  router.post('/', requireRole('maker'), async (req, res, next) => {
    try {
      const created = await createCase(db, req.user, req.body ?? {});
      res.status(201).json({ case: created });
    } catch (err) {
      next(err);
    }
  });

  router.post('/preview-route', requireRole('maker', 'checker', 'admin'), async (req, res, next) => {
    try {
      res.json(await previewRoute(db, req.body ?? {}));
    } catch (err) {
      next(err);
    }
  });

  router.get('/', requireRole('maker', 'checker', 'admin'), async (req, res, next) => {
    try {
      const q = listQuery.parse(req.query);
      res.json(await listCases(db, req.user, q));
    } catch (err) {
      next(err);
    }
  });

  router.get('/:id', requireRole('maker', 'checker', 'admin'), async (req, res, next) => {
    try {
      res.json({ case: await getCase(db, req.params.id) });
    } catch (err) {
      next(err);
    }
  });

  router.put('/:id', requireRole('maker'), async (req, res, next) => {
    try {
      const updated = await resubmitCase(db, req.user, req.params.id, req.body ?? {});
      res.json({ case: updated });
    } catch (err) {
      next(err);
    }
  });

  router.post(
    '/:id/documents',
    requireRole('maker'),
    upload.array('files', 20),
    async (req, res, next) => {
      try {
        const docs = await addDocuments(db, req.user, req.params.id, req.files ?? [], storage);
        res.status(201).json({ documents: docs });
      } catch (err) {
        next(err);
      }
    },
  );

  return router;
}

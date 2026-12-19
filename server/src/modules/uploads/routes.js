import { Router } from 'express';
import multer from 'multer';
import { z } from 'zod';
import { authenticate } from '../../middleware/auth.js';
import { requireRole } from '../../middleware/requireRole.js';
import { createStorage } from '../../lib/storage.js';
import { buildTemplate } from '../import-framework/template.js';
import { getUploadConfig, UPLOAD_CONFIGS } from '../import-framework/registry.js';
import { AppError } from '../../lib/errors.js';
import {
  createUploadReview,
  importUpload,
  listUploads,
  getUpload,
  listUploadRows,
  buildErrorCsv,
} from './service.js';

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 + 1 },
});

const pageQuery = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(200).default(50),
});

export function uploadsRouter({ db, config }) {
  const router = Router();
  router.basePath = '/uploads';
  const storage = createStorage(config.UPLOAD_DIR ?? './uploads');
  // Only `authenticate` is global. `requireRole` runs AFTER multer on the upload route,
  // so a rejected request still drains the multipart body first (avoids a client-side
  // EPIPE when the server would otherwise close the socket mid-upload).
  router.use(authenticate({ db, secret: config.JWT_SECRET }));
  const adminOnly = requireRole('admin');

  router.get('/template/:type', adminOnly, async (req, res, next) => {
    try {
      const uploadConfig = getUploadConfig(req.params.type);
      if (!uploadConfig)
        throw new AppError(404, 'NOT_FOUND', `Unknown upload type: ${req.params.type}`);
      const buf = await buildTemplate(uploadConfig);
      res.setHeader(
        'Content-Type',
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      );
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="${req.params.type}_template.xlsx"`,
      );
      res.send(Buffer.from(buf));
    } catch (err) {
      next(err);
    }
  });

  router.get('/', adminOnly, async (req, res, next) => {
    try {
      res.json(await listUploads(db, pageQuery.parse(req.query)));
    } catch (err) {
      next(err);
    }
  });

  router.post('/:type', upload.single('file'), adminOnly, async (req, res, next) => {
    try {
      if (!UPLOAD_CONFIGS[req.params.type]) {
        throw new AppError(404, 'NOT_FOUND', `Unknown upload type: ${req.params.type}`);
      }
      if (!req.file) throw new AppError(422, 'FILE_REJECTED', 'No file was uploaded');
      const result = await createUploadReview(db, req.user, {
        type: req.params.type,
        fileName: req.file.originalname,
        buffer: req.file.buffer,
        storage,
      });
      res.status(201).json({ upload: result });
    } catch (err) {
      next(err);
    }
  });

  router.get('/:id', adminOnly, async (req, res, next) => {
    try {
      res.json({ upload: await getUpload(db, req.params.id) });
    } catch (err) {
      next(err);
    }
  });

  router.get('/:id/rows', adminOnly, async (req, res, next) => {
    try {
      const q = pageQuery
        .extend({ result: z.enum(['New', 'Updated', 'Error']).optional() })
        .parse(req.query);
      res.json(await listUploadRows(db, req.params.id, q));
    } catch (err) {
      next(err);
    }
  });

  router.get('/:id/errors.csv', adminOnly, async (req, res, next) => {
    try {
      const csv = await buildErrorCsv(db, req.params.id);
      res.setHeader('Content-Type', 'text/csv');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="upload_${req.params.id}_errors.csv"`,
      );
      res.send(csv);
    } catch (err) {
      next(err);
    }
  });

  router.post('/:id/import', adminOnly, async (req, res, next) => {
    try {
      res.json({ upload: await importUpload(db, req.user, req.params.id) });
    } catch (err) {
      next(err);
    }
  });

  return router;
}

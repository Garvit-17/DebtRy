import { Router } from 'express';
import { z } from 'zod';
import { authenticate } from '../../middleware/auth.js';
import { requireRole } from '../../middleware/requireRole.js';
import { getSamplePolicy } from './sample.js';
import { savePolicy, getActivePolicy, listPolicyVersions, previewPolicy } from './service.js';

const factsSchema = z.object({
  principal_outstanding: z.number(),
  interest_due: z.number(),
  fees_due: z.number(),
  principal_waiver: z.number(),
  interest_waiver: z.number(),
  charges_waiver: z.number(),
  current_dpd: z.number(),
  is_npa: z.boolean(),
});

const saveBodySchema = z.object({
  rules_json: z.unknown(),
  source_text: z.string().trim().optional(),
});

const previewBodySchema = z.object({
  rules_json: z.unknown(),
  sample: factsSchema,
});

export function policyRouter({ db, config }) {
  const router = Router();
  router.basePath = '/policy';
  router.use(authenticate({ db, secret: config.JWT_SECRET }), requireRole('admin'));

  router.put('/', async (req, res, next) => {
    try {
      const { rules_json: rulesJson, source_text: sourceText } = saveBodySchema.parse(
        req.body ?? {},
      );
      const policy = await savePolicy(db, req.user, { rulesJson, sourceText });
      res.json({ policy });
    } catch (err) {
      next(err);
    }
  });

  router.get('/', async (req, res, next) => {
    try {
      res.json({ policy: await getActivePolicy(db) });
    } catch (err) {
      next(err);
    }
  });

  router.get('/versions', async (req, res, next) => {
    try {
      res.json({ items: await listPolicyVersions(db) });
    } catch (err) {
      next(err);
    }
  });

  router.post('/preview', async (req, res, next) => {
    try {
      const { rules_json: rulesJson, sample } = previewBodySchema.parse(req.body ?? {});
      res.json(await previewPolicy(rulesJson, sample));
    } catch (err) {
      next(err);
    }
  });

  router.get('/sample', async (req, res, next) => {
    try {
      res.json({ rules_json: getSamplePolicy() });
    } catch (err) {
      next(err);
    }
  });

  return router;
}

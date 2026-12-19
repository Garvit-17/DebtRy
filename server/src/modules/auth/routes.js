import { Router } from 'express';
import { authenticate } from '../../middleware/auth.js';
import { loginSchema } from './schema.js';
import { login } from './service.js';

// Public: POST /auth/login. Everything else here needs a token.
export function authRouter({ db, config }) {
  const router = Router();
  router.basePath = '/auth';
  router.publicRoutes = ['POST /login'];

  router.post('/login', async (req, res, next) => {
    try {
      const input = loginSchema.parse(req.body ?? {});
      res.json(await login(db, { secret: config.JWT_SECRET }, input));
    } catch (err) {
      next(err);
    }
  });
  return router;
}

export function meRouter({ db, config }) {
  const router = Router();
  router.basePath = '';
  router.get('/me', authenticate({ db, secret: config.JWT_SECRET }), (req, res) =>
    res.json({ user: req.user }),
  );
  return router;
}

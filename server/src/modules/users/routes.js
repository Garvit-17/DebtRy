import { Router } from 'express';
import { authenticate } from '../../middleware/auth.js';
import { requireRole } from '../../middleware/requireRole.js';
import { createUserSchema, updateUserSchema, listUsersQuery } from './schema.js';
import { listUsers, createUser, updateUser } from './service.js';

// All /users routes are admin only.
export function usersRouter({ db, config }) {
  const router = Router();
  router.basePath = '/users';
  router.use(authenticate({ db, secret: config.JWT_SECRET }), requireRole('admin'));

  router.get('/', async (req, res, next) => {
    try {
      res.json(await listUsers(db, listUsersQuery.parse(req.query)));
    } catch (err) {
      next(err);
    }
  });

  router.post('/', async (req, res, next) => {
    try {
      const input = createUserSchema.parse(req.body ?? {});
      res.status(201).json({ user: await createUser(db, req.user, input) });
    } catch (err) {
      next(err);
    }
  });

  router.put('/:id', async (req, res, next) => {
    try {
      const input = updateUserSchema.parse(req.body ?? {});
      res.json({ user: await updateUser(db, req.user, req.params.id, input) });
    } catch (err) {
      next(err);
    }
  });
  return router;
}

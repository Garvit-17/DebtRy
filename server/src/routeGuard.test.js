import { describe, it, expect } from 'vitest';
import express, { Router } from 'express';
import { createApp } from './app.js';
import { createFakeDb } from '../test/fakeDb.js';
import { findUnprotectedRoutes } from '../test/routeGuard.js';

const config = { CLIENT_ORIGIN: 'http://localhost:5173', JWT_SECRET: 'test-secret' };

describe('route guard', () => {
  it('every route except /health and POST /auth/login requires authentication', () => {
    const app = createApp({ config, db: createFakeDb(), checkDb: async () => {} });
    const { problems, inspected } = findUnprotectedRoutes(app);
    expect(inspected).toBeGreaterThanOrEqual(15); // guards against a vacuous pass; covers auth/users/audit/uploads/loans
    expect(problems).toEqual([]);
  });

  it('the checker itself catches an unprotected route', () => {
    const app = express();
    const router = Router();
    router.basePath = '/oops';
    router.get('/secret', (_req, res) => res.end());
    app.use('/oops', router);
    app.get('/loose', (_req, res) => res.end());
    expect(findUnprotectedRoutes(app).problems).toEqual(['GET /oops/secret', 'GET /loose']);
  });
});

import express from 'express';
import cors from 'cors';
import { notFoundHandler, errorHandler } from './middleware/errorHandler.js';
import { checkDb as defaultCheckDb, lazyDb } from './lib/db.js';
import { authRouter, meRouter } from './modules/auth/routes.js';
import { usersRouter } from './modules/users/routes.js';
import { auditRouter } from './modules/audit/routes.js';
import { uploadsRouter } from './modules/uploads/routes.js';
import { loansRouter } from './modules/loans/routes.js';
import { policyRouter } from './modules/policy/routes.js';
import { casesRouter } from './modules/cases/routes.js';
import { approvalsRouter } from './modules/approvals/routes.js';
import { customerResponseRouter } from './modules/customer-response/routes.js';
import { ledgerRouter } from './modules/ledger/routes.js';

// `checkDb` is injectable so tests can simulate the database being up or down.
export function createApp({ config, checkDb = defaultCheckDb, db = lazyDb } = {}) {
  const app = express();
  app.use(cors({ origin: config?.CLIENT_ORIGIN ?? true }));
  app.use(express.json({ limit: '1mb' }));

  app.get('/health', async (_req, res) => {
    try {
      await checkDb();
      res.json({ status: 'ok', db: 'up' });
    } catch (err) {
      console.error('Health check: database unreachable:', err.message);
      res.status(503).json({ status: 'degraded', db: 'down' });
    }
  });

  app.use('/auth', authRouter({ db, config }));
  app.use(meRouter({ db, config }));
  app.use('/users', usersRouter({ db, config }));
  app.use('/audit', auditRouter({ db, config }));
  app.use('/uploads', uploadsRouter({ db, config }));
  app.use('/loans', loansRouter({ db, config }));
  app.use('/policy', policyRouter({ db, config }));
  app.use('/cases', casesRouter({ db, config }));
  app.use(approvalsRouter({ db, config }));
  app.use(customerResponseRouter({ db, config }));
  app.use('/ledger', ledgerRouter({ db, config }));

  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}

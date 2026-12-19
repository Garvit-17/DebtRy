import { describe, it, expect, vi } from 'vitest';
import request from 'supertest';
import { createApp } from './app.js';

const config = { CLIENT_ORIGIN: 'http://localhost:5173' };

describe('GET /health', () => {
  it('returns 200 ok when the database answers', async () => {
    const app = createApp({ config, checkDb: async () => {} });
    const res = await request(app).get('/health');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: 'ok', db: 'up' });
  });

  it('returns 503 degraded when the database fails', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const app = createApp({
      config,
      checkDb: async () => {
        throw new Error('connection refused');
      },
    });
    const res = await request(app).get('/health');
    expect(res.status).toBe(503);
    expect(res.body).toEqual({ status: 'degraded', db: 'down' });
  });
});

describe('error contract', () => {
  it('unknown route -> 404 NOT_FOUND in the standard shape', async () => {
    const app = createApp({ config, checkDb: async () => {} });
    const res = await request(app).get('/nope');
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('NOT_FOUND');
    expect(res.body.error).toHaveProperty('message');
    expect(res.body.error).toHaveProperty('details');
  });

  it('malformed JSON -> 400 VALIDATION_ERROR', async () => {
    const app = createApp({ config, checkDb: async () => {} });
    const res = await request(app)
      .post('/anything')
      .set('Content-Type', 'application/json')
      .send('{bad json');
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('unexpected error -> 500 INTERNAL_ERROR without leaking details', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    // build a bare app so the throwing route is mounted before the error handler
    const { default: express } = await import('express');
    const { errorHandler } = await import('./middleware/errorHandler.js');
    const bare = express();
    bare.get('/boom', () => {
      throw new Error('secret internal detail');
    });
    bare.use(errorHandler);
    const res = await request(bare).get('/boom');
    expect(res.status).toBe(500);
    expect(res.body.error.code).toBe('INTERNAL_ERROR');
    expect(JSON.stringify(res.body)).not.toContain('secret internal detail');
    expect(JSON.stringify(res.body)).not.toContain('stack');
    expect(spy).toHaveBeenCalled();
  });
});

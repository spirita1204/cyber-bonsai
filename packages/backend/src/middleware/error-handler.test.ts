/**
 * Tests for globalErrorHandler middleware
 * Requirements: 1.3, 2.8
 */

import request from 'supertest';
import express, { Request, Response, NextFunction } from 'express';
import { globalErrorHandler } from './error-handler';

function buildApp(throwMsg: string) {
  const app = express();
  app.use(express.json());
  app.get('/test-error', (_req: Request, _res: Response, next: NextFunction) => {
    next(new Error(throwMsg));
  });
  app.use(globalErrorHandler);
  return app;
}

describe('globalErrorHandler', () => {
  it('returns 500 with code=INTERNAL_ERROR', async () => {
    const app = buildApp('Something went wrong');
    const res = await request(app).get('/test-error');
    expect(res.status).toBe(500);
    expect(res.body.code).toBe('INTERNAL_ERROR');
  });

  it('returns a traceId in the response', async () => {
    const app = buildApp('oops');
    const res = await request(app).get('/test-error');
    expect(res.body.traceId).toBeTruthy();
    expect(typeof res.body.traceId).toBe('string');
  });

  it('includes an error message in the response', async () => {
    const app = buildApp('test error');
    const res = await request(app).get('/test-error');
    expect(res.body.message).toBeTruthy();
  });
});

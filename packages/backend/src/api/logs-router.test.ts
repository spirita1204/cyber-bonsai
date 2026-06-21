/**
 * Tests for logs-router
 * Requirements: 1.1, 1.2, 1.6, 8.3
 */

import request from 'supertest';
import express from 'express';
import { logsRouter } from './logs-router';
import { logStore } from '../store/log-store';
import { storageMonitor, StorageMonitor } from '../store/storage-monitor';

// Build a fresh test app
function buildApp(monitor?: StorageMonitor) {
  // Replace the module-level storageMonitor used inside logsRouter
  // by patching it before each test via the module
  const app = express();
  app.use(express.json());
  app.use('/api', logsRouter);
  return app;
}

const VALID_JSON_LOG = JSON.stringify({
  timestamp: new Date('2024-06-01T00:00:00Z').getTime(),
  src_ip: '10.0.0.1',
  event_type: 'LOGIN',
  severity: 3,
});

describe('POST /api/logs', () => {
  beforeEach(() => {
    logStore.clearAll();
    storageMonitor.checkStorageUsage(0); // reset to not paused
  });

  it('returns 200 with LogEvent for a valid JSON log', async () => {
    const app = buildApp();
    const res = await request(app)
      .post('/api/logs')
      .send({ bonsaiId: 'b1', raw: VALID_JSON_LOG, format: 'json' });

    expect(res.status).toBe(200);
    expect(res.body).toHaveProperty('id');
    expect(res.body).toHaveProperty('sourceIp');
    expect(res.body).toHaveProperty('eventType');
    expect(res.body).toHaveProperty('severity');
  });

  it('returns 400 for invalid format', async () => {
    const app = buildApp();
    const res = await request(app)
      .post('/api/logs')
      .send({ bonsaiId: 'b1', raw: 'not valid', format: 'xml' });

    expect(res.status).toBe(400);
  });

  it('returns 400 when raw is missing', async () => {
    const app = buildApp();
    const res = await request(app)
      .post('/api/logs')
      .send({ bonsaiId: 'b1', format: 'json' });

    expect(res.status).toBe(400);
  });

  it('returns 503 STORAGE_PAUSED when monitor is paused', async () => {
    storageMonitor.checkStorageUsage(95); // triggers pause
    const app = buildApp();
    const res = await request(app)
      .post('/api/logs')
      .send({ bonsaiId: 'b1', raw: VALID_JSON_LOG, format: 'json' });

    expect(res.status).toBe(503);
    expect(res.body.code).toBe('STORAGE_PAUSED');

    storageMonitor.checkStorageUsage(0); // reset
  });
});

describe('POST /api/logs/batch', () => {
  beforeEach(() => {
    logStore.clearAll();
  });

  it('returns 400 BATCH_OVERFLOW when logs.length > 1000', async () => {
    const app = express();
    // Increase body size limit so the large payload isn't rejected by Express before reaching our handler
    app.use(express.json({ limit: '50mb' }));
    app.use('/api', logsRouter);

    const logs = Array.from({ length: 1001 }, () => ({ raw: '{}', format: 'json' }));
    const res = await request(app)
      .post('/api/logs/batch')
      .send({ bonsaiId: 'b1', logs });

    expect(res.status).toBe(400);
    expect(res.body.code).toBe('BATCH_OVERFLOW');
  });

  it('returns 200 BatchResult for valid batch', async () => {
    const app = buildApp();
    const logs = [
      { raw: VALID_JSON_LOG, format: 'json' },
      { raw: VALID_JSON_LOG, format: 'json' },
    ];
    const res = await request(app)
      .post('/api/logs/batch')
      .send({ bonsaiId: 'b1', logs });

    expect(res.status).toBe(200);
    expect(res.body).toHaveProperty('accepted');
    expect(res.body).toHaveProperty('rejected');
    expect(res.body.accepted).toHaveLength(2);
  });
});

describe('GET /api/bonsai/:id/vitality-trend', () => {
  it('returns TrendData structure with points array', async () => {
    const app = buildApp();
    const res = await request(app)
      .get('/api/bonsai/b1/vitality-trend?range=1d');

    expect(res.status).toBe(200);
    expect(res.body).toHaveProperty('points');
    expect(res.body).toHaveProperty('range', '1d');
    expect(Array.isArray(res.body.points)).toBe(true);
  });

  it('defaults to 1d range when not specified', async () => {
    const app = buildApp();
    const res = await request(app).get('/api/bonsai/b1/vitality-trend');

    expect(res.status).toBe(200);
    expect(res.body.range).toBe('1d');
  });

  it('supports 7d and 30d ranges', async () => {
    const app = buildApp();
    for (const range of ['7d', '30d']) {
      const res = await request(app).get(`/api/bonsai/b1/vitality-trend?range=${range}`);
      expect(res.status).toBe(200);
      expect(res.body.range).toBe(range);
    }
  });
});

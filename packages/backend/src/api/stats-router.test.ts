/**
 * Tests for stats-router
 * Requirements: 5.2, 5.3, 5.4, 8.4
 */

import request from 'supertest';
import express from 'express';
import { statsRouter } from './stats-router';
import { logStore, StoredLogEvent } from '../store/log-store';

function buildApp() {
  const app = express();
  app.use(express.json());
  app.use('/api', statsRouter);
  return app;
}

function makeStoredLog(overrides: Partial<StoredLogEvent> = {}): StoredLogEvent {
  return {
    id: 'log-' + Math.random().toString(36).slice(2),
    bonsaiId: 'b1',
    timestamp: new Date(),
    timestampCorrected: false,
    sourceIp: '10.0.0.1',
    eventType: 'TEST',
    severity: 3,
    rawPayload: '{}',
    receivedAt: new Date(),
    classification: 'Normal',
    energyUnit: 0,
    ...overrides,
  };
}

describe('GET /api/bonsai/:id/stats', () => {
  beforeEach(() => logStore.clearAll());

  it('returns zero counts initially', async () => {
    const app = buildApp();
    const res = await request(app).get('/api/bonsai/b1/stats?hours=24');

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      normalCount: 0,
      anomalyCount: 0,
      attackCount: 0,
      periodHours: 24,
    });
  });

  it('counts logs by classification correctly', async () => {
    logStore.addLog('b1', makeStoredLog({ classification: 'Normal' }));
    logStore.addLog('b1', makeStoredLog({ classification: 'Normal' }));
    logStore.addLog('b1', makeStoredLog({ classification: 'Anomaly' }));
    logStore.addLog('b1', makeStoredLog({ classification: 'Attack' }));

    const app = buildApp();
    const res = await request(app).get('/api/bonsai/b1/stats?hours=24');

    expect(res.body.normalCount).toBe(2);
    expect(res.body.anomalyCount).toBe(1);
    expect(res.body.attackCount).toBe(1);
  });
});

describe('GET /api/bonsai/:id/logs', () => {
  beforeEach(() => logStore.clearAll());

  it('returns empty array with no logs', async () => {
    const app = buildApp();
    const res = await request(app).get('/api/bonsai/b1/logs');
    expect(res.status).toBe(200);
    expect(res.body).toEqual([]);
  });

  it('filters by classification type', async () => {
    logStore.addLog('b1', makeStoredLog({ classification: 'Attack' }));
    logStore.addLog('b1', makeStoredLog({ classification: 'Normal' }));

    const app = buildApp();
    const res = await request(app).get('/api/bonsai/b1/logs?type=Attack');
    expect(res.body).toHaveLength(1);
    expect(res.body[0].classification).toBe('Attack');
  });

  it('filters by sourceIp', async () => {
    logStore.addLog('b1', makeStoredLog({ sourceIp: '1.2.3.4' }));
    logStore.addLog('b1', makeStoredLog({ sourceIp: '5.6.7.8' }));

    const app = buildApp();
    const res = await request(app).get('/api/bonsai/b1/logs?sourceIp=1.2.3.4');
    expect(res.body).toHaveLength(1);
    expect(res.body[0].sourceIp).toBe('1.2.3.4');
  });
});

describe('GET /api/bonsai/:id/logs/around', () => {
  beforeEach(() => logStore.clearAll());

  it('returns empty array for future timestamp with no logs', async () => {
    const app = buildApp();
    const ts = new Date(Date.now() + 10 * 60 * 1000).toISOString();
    const res = await request(app).get(`/api/bonsai/b1/logs/around?timestamp=${ts}`);
    expect(res.status).toBe(200);
    expect(res.body).toEqual([]);
  });

  it('returns logs within ±5 minutes', async () => {
    const center = new Date();
    const inWindow = makeStoredLog({ receivedAt: new Date(center.getTime() + 2 * 60 * 1000) });
    const outWindow = makeStoredLog({ receivedAt: new Date(center.getTime() + 6 * 60 * 1000) });
    logStore.addLog('b1', inWindow);
    logStore.addLog('b1', outWindow);

    const app = buildApp();
    const res = await request(app).get(
      `/api/bonsai/b1/logs/around?timestamp=${center.toISOString()}`,
    );
    expect(res.status).toBe(200);
    expect(res.body).toHaveLength(1);
    expect(res.body[0].id).toBe(inWindow.id);
  });

  it('returns 400 when timestamp is missing', async () => {
    const app = buildApp();
    const res = await request(app).get('/api/bonsai/b1/logs/around');
    expect(res.status).toBe(400);
  });
});

describe('GET /api/bonsai/:id/export', () => {
  beforeEach(() => logStore.clearAll());

  it('returns 400 EXPORT_RANGE_EXCEEDED for >30 day range', async () => {
    const app = buildApp();
    const from = new Date('2024-01-01').toISOString();
    const to = new Date('2024-03-01').toISOString(); // 60 days
    const res = await request(app).get(`/api/bonsai/b1/export?from=${from}&to=${to}`);
    expect(res.status).toBe(400);
    expect(res.body.code).toBe('EXPORT_RANGE_EXCEEDED');
  });

  it('returns CSV with correct content-type for valid range', async () => {
    const app = buildApp();
    const from = new Date('2024-01-01').toISOString();
    const to = new Date('2024-01-10').toISOString(); // 9 days
    const res = await request(app).get(`/api/bonsai/b1/export?from=${from}&to=${to}`);
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toMatch(/text\/csv/);
  });

  it('returns CSV with header row', async () => {
    const app = buildApp();
    const from = new Date('2024-01-01').toISOString();
    const to = new Date('2024-01-10').toISOString();
    const res = await request(app).get(`/api/bonsai/b1/export?from=${from}&to=${to}`);
    const firstLine = res.text.split('\n')[0];
    expect(firstLine).toBe('id,timestamp,sourceIp,eventType,severity,classification');
  });
});

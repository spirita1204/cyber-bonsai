/**
 * Mock data for GitHub Pages demo mode.
 * Used when VITE_DEMO_MODE=true (no backend available).
 */

import type { BonsaiSummary, BonsaiState, EventStats, TrendData, LogEvent, AlertRecord } from './client';

// ── Demo Bonsais ────────────────────────────────────────────────────────────

export const DEMO_BONSAIS: BonsaiSummary[] = [
  {
    id: 'demo-alpha',
    name: '🌿 健康監控節點 Alpha',
    vitality: 82,
    growthStage: 'Mature',
    isDead: false,
    createdAt: new Date(Date.now() - 15 * 24 * 60 * 60 * 1000).toISOString(),
    archivedAt: null,
  },
  {
    id: 'demo-beta',
    name: '⚠️ 受攻擊節點 Beta',
    vitality: 38,
    growthStage: 'Growing',
    isDead: false,
    createdAt: new Date(Date.now() - 8 * 24 * 60 * 60 * 1000).toISOString(),
    archivedAt: null,
  },
  {
    id: 'demo-gamma',
    name: '💀 瀕危節點 Gamma',
    vitality: 7,
    growthStage: 'Withering',
    isDead: false,
    createdAt: new Date(Date.now() - 20 * 24 * 60 * 60 * 1000).toISOString(),
    archivedAt: null,
  },
];

export const DEMO_STATES: Record<string, BonsaiState> = {
  'demo-alpha': {
    id: 'demo-alpha',
    name: '🌿 健康監控節點 Alpha',
    vitality: 82,
    growthStage: 'Mature',
    isDead: false,
    createdAt: new Date(Date.now() - 15 * 24 * 60 * 60 * 1000).toISOString(),
    vitality0Since: null,
    accumulatedPositiveEnergy: 0,
    accumulatedNegativeEnergy: 0,
  },
  'demo-beta': {
    id: 'demo-beta',
    name: '⚠️ 受攻擊節點 Beta',
    vitality: 38,
    growthStage: 'Growing',
    isDead: false,
    createdAt: new Date(Date.now() - 8 * 24 * 60 * 60 * 1000).toISOString(),
    vitality0Since: null,
    accumulatedPositiveEnergy: 0,
    accumulatedNegativeEnergy: 0,
  },
  'demo-gamma': {
    id: 'demo-gamma',
    name: '💀 瀕危節點 Gamma',
    vitality: 7,
    growthStage: 'Withering',
    isDead: false,
    createdAt: new Date(Date.now() - 20 * 24 * 60 * 60 * 1000).toISOString(),
    vitality0Since: null,
    accumulatedPositiveEnergy: 0,
    accumulatedNegativeEnergy: 0,
  },
};

export const DEMO_STATS: Record<string, EventStats> = {
  'demo-alpha': { normalCount: 342, anomalyCount: 12, attackCount: 3, periodHours: 24 },
  'demo-beta':  { normalCount: 89,  anomalyCount: 45, attackCount: 28, periodHours: 24 },
  'demo-gamma': { normalCount: 15,  anomalyCount: 38, attackCount: 67, periodHours: 24 },
};

function makeTrendPoints(bonsaiId: string, range: '1d' | '7d' | '30d'): TrendData {
  const points: TrendData['points'] = [];
  const count = range === '1d' ? 24 : range === '7d' ? 42 : 60;
  const rangeMs = range === '1d' ? 86400000 : range === '7d' ? 7 * 86400000 : 30 * 86400000;
  const now = Date.now();
  const base: Record<string, number> = { 'demo-alpha': 82, 'demo-beta': 38, 'demo-gamma': 7 };
  let v = (base[bonsaiId] ?? 50) + (range === '1d' ? -10 : range === '7d' ? -20 : -40);
  v = Math.max(0, Math.min(100, v));
  for (let i = count; i >= 0; i--) {
    const ts = new Date(now - (rangeMs / count) * i);
    const delta = (Math.random() - 0.3) * 6;
    v = Math.max(0, Math.min(100, v + delta));
    points.push({ timestamp: ts.toISOString(), vitality: Math.round(v) });
  }
  return { points, range };
}

export function getDemoTrend(bonsaiId: string, range: '1d' | '7d' | '30d'): TrendData {
  return makeTrendPoints(bonsaiId, range);
}

const EVENT_TYPES = ['User Login', 'SQL Injection', 'Port Scan', 'DDoS Attack', 'File Access', 'API Request', 'BruteForce', 'Anomaly Traffic'];
const CLASSIFICATIONS = ['Normal', 'Normal', 'Normal', 'Attack', 'Anomaly', 'Normal', 'Attack', 'Anomaly'] as const;
const IPS = ['192.168.1.1', '10.0.0.5', '203.0.113.42', '45.33.32.156', '172.16.0.10', '8.8.8.8'];

function makeLogs(bonsaiId: string, count = 20): LogEvent[] {
  return Array.from({ length: count }, (_, i) => ({
    id: `demo-log-${bonsaiId}-${i}`,
    bonsaiId,
    timestamp: new Date(Date.now() - i * 180000 - Math.random() * 120000).toISOString(),
    timestampCorrected: false,
    sourceIp: IPS[i % IPS.length],
    eventType: EVENT_TYPES[i % EVENT_TYPES.length],
    severity: Math.ceil(Math.random() * 10),
    classification: CLASSIFICATIONS[i % CLASSIFICATIONS.length],
    confidence: null,
    requiresReview: false,
    energyUnit: 0,
    rawPayload: '{}',
    receivedAt: new Date(Date.now() - i * 180000).toISOString(),
  }));
}

export const DEMO_LOGS: Record<string, LogEvent[]> = {
  'demo-alpha': makeLogs('demo-alpha', 30),
  'demo-beta':  makeLogs('demo-beta', 30),
  'demo-gamma': makeLogs('demo-gamma', 30),
};

export const DEMO_ALERTS: Record<string, AlertRecord[]> = {
  'demo-alpha': [],
  'demo-beta': [
    {
      id: 'alert-1',
      payload: { level: 'yellow', bonsaiId: 'demo-beta', vitality: 28, triggeringEvent: { id: 'e1', timestamp: new Date(Date.now() - 3600000).toISOString(), sourceIp: '203.0.113.42', eventType: 'DDoS Attack', severity: 9, classification: 'Attack' }, timestamp: new Date(Date.now() - 3600000).toISOString() },
      webhookStatus: 'sent',
      retryCount: 0,
      createdAt: new Date(Date.now() - 3600000).toISOString(),
    },
  ],
  'demo-gamma': [
    {
      id: 'alert-2',
      payload: { level: 'red', bonsaiId: 'demo-gamma', vitality: 7, triggeringEvent: { id: 'e2', timestamp: new Date(Date.now() - 7200000).toISOString(), sourceIp: '45.33.32.156', eventType: 'SQL Injection', severity: 10, classification: 'Attack' }, timestamp: new Date(Date.now() - 7200000).toISOString() },
      webhookStatus: 'failed',
      retryCount: 3,
      createdAt: new Date(Date.now() - 7200000).toISOString(),
    },
    {
      id: 'alert-3',
      payload: { level: 'yellow', bonsaiId: 'demo-gamma', vitality: 22, triggeringEvent: { id: 'e3', timestamp: new Date(Date.now() - 10800000).toISOString(), sourceIp: '45.33.32.156', eventType: 'BruteForce', severity: 8, classification: 'Attack' }, timestamp: new Date(Date.now() - 10800000).toISOString() },
      webhookStatus: 'sent',
      retryCount: 0,
      createdAt: new Date(Date.now() - 10800000).toISOString(),
    },
  ],
};

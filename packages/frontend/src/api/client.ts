/**
 * API client for the Cyber Bonsai backend.
 * Supports DEMO MODE (VITE_DEMO_MODE=true) for GitHub Pages static hosting.
 * Requirements: 5.1, 5.6
 */

import {
  DEMO_BONSAIS, DEMO_STATS, DEMO_LOGS, DEMO_ALERTS,
  getDemoTrend,
} from './mock-data';

const API_BASE = (import.meta as { env?: { VITE_API_URL?: string } }).env?.VITE_API_URL ?? 'http://localhost:3000/api';

// Demo mode: set VITE_DEMO_MODE=true to use mock data (no backend needed)
const IS_DEMO = (import.meta as { env?: { VITE_DEMO_MODE?: string } }).env?.VITE_DEMO_MODE === 'true';

async function apiFetch<T>(path: string, options?: RequestInit): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`, {
    headers: { 'Content-Type': 'application/json' },
    ...options,
  });
  if (!res.ok) throw new ApiError(res.status, await res.text().catch(() => ''));
  return res.json() as Promise<T>;
}

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly body: string,
  ) {
    super(`API error ${status}`);
  }
}

// ── Shared types (mirror backend types) ─────────────────────────────────────

export type GrowthStage = 'Seedling' | 'Growing' | 'Mature' | 'Withering';
export type Classification = 'Normal' | 'Anomaly' | 'Attack';

export interface BonsaiSummary {
  id: string;
  name: string;
  vitality: number;
  growthStage: GrowthStage;
  isDead: boolean;
  createdAt: string;
  archivedAt: string | null;
}

export interface BonsaiState {
  id: string;
  name: string;
  vitality: number;
  growthStage: GrowthStage;
  isDead: boolean;
  createdAt: string;
  vitality0Since: string | null;
  accumulatedPositiveEnergy: number;
  accumulatedNegativeEnergy: number;
}

export interface TrendPoint {
  timestamp: string;
  vitality: number;
}

export interface TrendData {
  points: TrendPoint[];
  range: '1d' | '7d' | '30d';
}

export interface EventStats {
  normalCount: number;
  anomalyCount: number;
  attackCount: number;
  periodHours: number;
}

export interface LogEvent {
  id: string;
  bonsaiId: string;
  timestamp: string;
  timestampCorrected: boolean;
  sourceIp: string;
  eventType: string;
  severity: number;
  classification: Classification;
  confidence: number | null;
  requiresReview: boolean;
  energyUnit: number;
  rawPayload: string;
  receivedAt: string;
}

export interface AlertRecord {
  id: string;
  payload: {
    level: 'yellow' | 'red';
    bonsaiId: string;
    vitality: number;
    triggeringEvent: {
      id: string;
      timestamp: string;
      sourceIp: string;
      eventType: string;
      severity: number;
      classification: Classification;
    };
    timestamp: string;
  };
  webhookStatus: 'pending' | 'sent' | 'failed';
  retryCount: number;
  createdAt: string;
}

export interface LogSearchParams {
  type?: Classification | 'All';
  from?: string;
  to?: string;
  sourceIp?: string;
}

// ── API surface ──────────────────────────────────────────────────────────────

export const api = {
  listBonsai: () => IS_DEMO
    ? Promise.resolve([...DEMO_BONSAIS])
    : apiFetch<BonsaiSummary[]>('/bonsai'),

  createBonsai: (name: string) => IS_DEMO
    ? Promise.reject(new ApiError(403, 'Demo mode: cannot create bonsai'))
    : apiFetch<BonsaiState>('/bonsai', {
        method: 'POST',
        body: JSON.stringify({ name }),
      }),

  deleteBonsai: (id: string) => IS_DEMO
    ? Promise.reject(new ApiError(403, 'Demo mode: cannot delete bonsai'))
    : apiFetch<void>(`/bonsai/${id}`, { method: 'DELETE' }),

  getVitalityTrend: (id: string, range: '1d' | '7d' | '30d') => IS_DEMO
    ? Promise.resolve(getDemoTrend(id, range))
    : apiFetch<TrendData>(`/bonsai/${id}/vitality-trend?range=${range}`),

  getEventStats: (id: string, _hours = 24) => IS_DEMO
    ? Promise.resolve(DEMO_STATS[id] ?? { normalCount: 0, anomalyCount: 0, attackCount: 0, periodHours: 24 })
    : apiFetch<EventStats>(`/bonsai/${id}/stats?hours=${_hours}`),

  searchLogs: (id: string, params?: LogSearchParams) => {
    if (IS_DEMO) {
      let logs = [...(DEMO_LOGS[id] ?? [])];
      if (params?.type && params.type !== 'All') logs = logs.filter(l => l.classification === params.type);
      if (params?.sourceIp) logs = logs.filter(l => l.sourceIp === params.sourceIp);
      return Promise.resolve(logs);
    }
    const qs = new URLSearchParams();
    if (params?.type && params.type !== 'All') qs.set('type', params.type);
    if (params?.from) qs.set('from', params.from);
    if (params?.to) qs.set('to', params.to);
    if (params?.sourceIp) qs.set('sourceIp', params.sourceIp);
    const query = qs.toString();
    return apiFetch<LogEvent[]>(`/bonsai/${id}/logs${query ? `?${query}` : ''}`);
  },

  getLogsAround: (id: string, timestamp: string) => {
    if (IS_DEMO) {
      const center = new Date(timestamp).getTime();
      const WINDOW = 5 * 60 * 1000;
      const logs = (DEMO_LOGS[id] ?? []).filter(l => {
        const ts = new Date(l.receivedAt).getTime();
        return ts >= center - WINDOW && ts <= center + WINDOW;
      });
      return Promise.resolve(logs);
    }
    return apiFetch<LogEvent[]>(`/bonsai/${id}/logs/around?timestamp=${encodeURIComponent(timestamp)}`);
  },

  exportLogs: (id: string, from: string, to: string) => {
    if (IS_DEMO) {
      const logs = DEMO_LOGS[id] ?? [];
      const header = 'id,timestamp,sourceIp,eventType,severity,classification';
      const rows = logs.map(l => `${l.id},${l.receivedAt},${l.sourceIp},${l.eventType},${l.severity},${l.classification}`);
      const csv = [header, ...rows].join('\n');
      return Promise.resolve(new Response(csv, { headers: { 'Content-Type': 'text/csv' } }));
    }
    return fetch(`${API_BASE}/bonsai/${id}/export?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`);
  },

  getAlertHistory: (id: string) => IS_DEMO
    ? Promise.resolve(DEMO_ALERTS[id] ?? [])
    : apiFetch<AlertRecord[]>(`/bonsai/${id}/alerts`),
};

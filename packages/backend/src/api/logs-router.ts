/**
 * logs-router — Log ingestion API and vitality trend endpoint
 * Requirements: 1.1, 1.2, 1.6, 8.3
 */

import { Router, Request, Response } from 'express';
import { LogIngestionEngine } from '../ingestion/log-ingestion-engine';
import { logStore, StoredLogEvent } from '../store/log-store';
import { storageMonitor } from '../store/storage-monitor';
import { bonsaiStore } from './bonsai-router';
import { RuleBasedStrategy } from '../classification/rule-based-strategy';
import { calculateEnergy } from '../growth/energy-calculator';
import type { LogFormat, LogEvent, IngestionError, TrendData } from '../types';

export const logsRouter = Router();
const engine = new LogIngestionEngine();

// Simple LRU-ish cache: Map<cacheKey, {data, expiresAt}>
const trendCache = new Map<string, { data: TrendData; expiresAt: number }>();
const TREND_CACHE_TTL_MS = 60 * 1000; // 60 seconds

// ────────────────────────────────────────────────────────────
// POST /logs — single log submission
// ────────────────────────────────────────────────────────────

logsRouter.post('/logs', async (req: Request, res: Response) => {
  if (storageMonitor.isPaused()) {
    res.status(503).json({ code: 'STORAGE_PAUSED', message: 'Storage is paused due to high usage.' });
    return;
  }

  const { bonsaiId, raw, format } = req.body as {
    bonsaiId?: string;
    raw?: string;
    format?: string;
  };

  if (!raw || !format) {
    res.status(400).json({ code: 'MISSING_FIELDS', message: 'raw and format are required' });
    return;
  }

  const validFormats = ['json', 'cef', 'syslog'];
  if (!validFormats.includes(format)) {
    res.status(400).json({ code: 'INVALID_FORMAT', message: `Unsupported format: ${format}` });
    return;
  }

  const result = await engine.submitLog(raw, format as LogFormat, bonsaiId ?? 'unassigned');

  if ('code' in result) {
    const err = result as IngestionError;
    res.status(400).json(err);
    return;
  }

  const logEvent = result as LogEvent;

  // Classify and accumulate energy into GrowthEngine
  const classifier = new RuleBasedStrategy();
  const classified = await classifier.classify(logEvent);
  const energy = calculateEnergy(classified.classification, logEvent.severity);
  bonsaiStore.accumulateEnergy(logEvent.bonsaiId, energy);

  // Store with classification
  const stored: StoredLogEvent = {
    ...logEvent,
    classification: classified.classification,
    energyUnit: energy,
  };
  logStore.addLog(stored.bonsaiId, stored);

  res.status(200).json(logEvent);
});

// ────────────────────────────────────────────────────────────
// POST /logs/batch — batch log submission
// ────────────────────────────────────────────────────────────

logsRouter.post('/logs/batch', async (req: Request, res: Response) => {
  const { bonsaiId, logs } = req.body as {
    bonsaiId?: string;
    logs?: Array<{ raw: string; format: string }>;
  };

  if (!Array.isArray(logs)) {
    res.status(400).json({ code: 'MISSING_FIELDS', message: 'logs array is required' });
    return;
  }

  if (logs.length > 1000) {
    res.status(400).json({ code: 'BATCH_OVERFLOW', message: 'Batch size exceeds 1000' });
    return;
  }

  const entries = logs.map((l) => ({
    raw: l.raw,
    format: l.format as LogFormat,
    bonsaiId: bonsaiId ?? 'unassigned',
  }));

  const result = await engine.submitBatch(entries);

  if ('code' in result) {
    res.status(400).json(result);
    return;
  }

  // Store accepted logs
  for (const logEvent of result.accepted) {
    const stored: StoredLogEvent = {
      ...logEvent,
      classification: 'Normal',
      energyUnit: 0,
    };
    logStore.addLog(stored.bonsaiId, stored);
  }

  res.status(200).json(result);
});

// ────────────────────────────────────────────────────────────
// GET /bonsai/:id/vitality-trend?range=1d|7d|30d
// ────────────────────────────────────────────────────────────

logsRouter.get('/bonsai/:id/vitality-trend', (req: Request, res: Response) => {
  const { id } = req.params;
  const range = (req.query.range as string) ?? '1d';

  const validRanges = ['1d', '7d', '30d'];
  if (!validRanges.includes(range)) {
    res.status(400).json({ code: 'INVALID_RANGE', message: 'range must be 1d, 7d, or 30d' });
    return;
  }

  const cacheKey = `${id}:${range}`;
  const cached = trendCache.get(cacheKey);
  if (cached && Date.now() < cached.expiresAt) {
    res.status(200).json(cached.data);
    return;
  }

  // Generate trend points from in-memory logs
  const logs = logStore.getLogs(id);
  const now = Date.now();
  const rangeDays = range === '30d' ? 30 : range === '7d' ? 7 : 1;
  const rangeMs = rangeDays * 24 * 60 * 60 * 1000;
  const cutoff = now - rangeMs;

  const filtered = logs.filter((l) => l.receivedAt.getTime() >= cutoff);
  const points = filtered.map((l) => ({ timestamp: l.receivedAt, vitality: 50 })); // placeholder vitality

  const trendData: TrendData = {
    points,
    range: range as '1d' | '7d' | '30d',
  };

  trendCache.set(cacheKey, { data: trendData, expiresAt: Date.now() + TREND_CACHE_TTL_MS });
  res.status(200).json(trendData);
});

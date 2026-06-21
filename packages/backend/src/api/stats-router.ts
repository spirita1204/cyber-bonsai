/**
 * stats-router — Event stats, log search, and CSV export endpoints
 * Requirements: 5.2, 5.3, 5.4, 8.4
 */

import { Router, Request, Response } from 'express';
import { logStore } from '../store/log-store';
import type { EventStats } from '../types';

export const statsRouter = Router();

// ────────────────────────────────────────────────────────────
// GET /bonsai/:id/stats?hours=24
// ────────────────────────────────────────────────────────────

statsRouter.get('/bonsai/:id/stats', (req: Request, res: Response) => {
  const { id } = req.params;
  const hours = parseInt((req.query.hours as string) ?? '24', 10);
  const cutoff = Date.now() - hours * 60 * 60 * 1000;

  const logs = logStore.getLogs(id).filter((l) => l.receivedAt.getTime() >= cutoff);

  const stats: EventStats = {
    normalCount: logs.filter((l) => l.classification === 'Normal').length,
    anomalyCount: logs.filter((l) => l.classification === 'Anomaly').length,
    attackCount: logs.filter((l) => l.classification === 'Attack').length,
    periodHours: hours,
  };

  res.status(200).json(stats);
});

// ────────────────────────────────────────────────────────────
// GET /bonsai/:id/logs?type=&from=&to=&sourceIp=
// ────────────────────────────────────────────────────────────

statsRouter.get('/bonsai/:id/logs', (req: Request, res: Response) => {
  const { id } = req.params;
  const { type, from, to, sourceIp } = req.query as Record<string, string | undefined>;

  let logs = logStore.getLogs(id);

  if (type) {
    logs = logs.filter((l) => l.classification === type);
  }
  if (from) {
    const fromMs = new Date(from).getTime();
    logs = logs.filter((l) => l.receivedAt.getTime() >= fromMs);
  }
  if (to) {
    const toMs = new Date(to).getTime();
    logs = logs.filter((l) => l.receivedAt.getTime() <= toMs);
  }
  if (sourceIp) {
    logs = logs.filter((l) => l.sourceIp === sourceIp);
  }

  res.status(200).json(logs);
});

// ────────────────────────────────────────────────────────────
// GET /bonsai/:id/logs/around?timestamp=ISO
// ────────────────────────────────────────────────────────────

statsRouter.get('/bonsai/:id/logs/around', (req: Request, res: Response) => {
  const { id } = req.params;
  const { timestamp } = req.query as { timestamp?: string };

  if (!timestamp) {
    res.status(400).json({ code: 'MISSING_FIELDS', message: 'timestamp is required' });
    return;
  }

  const centerMs = new Date(timestamp).getTime();
  if (isNaN(centerMs)) {
    res.status(400).json({ code: 'INVALID_TIMESTAMP', message: 'Invalid timestamp format' });
    return;
  }

  const WINDOW_MS = 5 * 60 * 1000; // ±5 minutes
  const logs = logStore
    .getLogs(id)
    .filter(
      (l) =>
        l.receivedAt.getTime() >= centerMs - WINDOW_MS &&
        l.receivedAt.getTime() <= centerMs + WINDOW_MS,
    );

  res.status(200).json(logs);
});

// ────────────────────────────────────────────────────────────
// GET /bonsai/:id/export?from=ISO&to=ISO
// ────────────────────────────────────────────────────────────

const MAX_EXPORT_DAYS = 30;

statsRouter.get('/bonsai/:id/export', (req: Request, res: Response) => {
  const { id } = req.params;
  const { from, to } = req.query as { from?: string; to?: string };

  if (!from || !to) {
    res.status(400).json({ code: 'MISSING_FIELDS', message: 'from and to are required' });
    return;
  }

  const fromMs = new Date(from).getTime();
  const toMs = new Date(to).getTime();

  if (isNaN(fromMs) || isNaN(toMs)) {
    res.status(400).json({ code: 'INVALID_TIMESTAMP', message: 'Invalid date format' });
    return;
  }

  const diffDays = (toMs - fromMs) / (1000 * 60 * 60 * 24);
  if (diffDays > MAX_EXPORT_DAYS) {
    res.status(400).json({
      code: 'EXPORT_RANGE_EXCEEDED',
      message: `Export range cannot exceed ${MAX_EXPORT_DAYS} days`,
    });
    return;
  }

  const logs = logStore
    .getLogs(id)
    .filter((l) => l.receivedAt.getTime() >= fromMs && l.receivedAt.getTime() <= toMs);

  // Build CSV
  const header = 'id,timestamp,sourceIp,eventType,severity,classification';
  const rows = logs.map(
    (l) =>
      `${l.id},${l.receivedAt.toISOString()},${l.sourceIp},${l.eventType},${l.severity},${l.classification}`,
  );
  const csv = [header, ...rows].join('\n');

  res.setHeader('Content-Type', 'text/csv');
  res.setHeader('Content-Disposition', 'attachment; filename=logs.csv');
  res.status(200).send(csv);
});

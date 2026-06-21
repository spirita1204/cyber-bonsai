/**
 * bonsai-router — Bonsai CRUD REST API 路由
 *
 * Endpoints:
 *   GET    /bonsai          → 200 BonsaiSummary[]
 *   POST   /bonsai          → 201 BonsaiState；超出上限回傳 409
 *   DELETE /bonsai/:id      → 204；找不到回傳 404
 *
 * Requirements: 7.1, 7.3, 7.5, 7.6
 */

import { Router, Request, Response } from 'express';
import { BonsaiStore } from '../store/bonsai-store';
import { ERROR_CODES } from '../types';

/** 全域共用的 BonsaiStore 實例（可被測試替換） */
export let bonsaiStore = new BonsaiStore();

/**
 * 替換 bonsaiStore（供測試使用）
 */
export function setBonsaiStore(store: BonsaiStore): void {
  bonsaiStore = store;
}

export const bonsaiRouter = Router();

// ----------------------------------------------------------
// GET /bonsai
// ----------------------------------------------------------

bonsaiRouter.get('/bonsai', (_req: Request, res: Response) => {
  const list = bonsaiStore.listActive();
  res.status(200).json(list);
});

// ----------------------------------------------------------
// POST /bonsai
// ----------------------------------------------------------

bonsaiRouter.post('/bonsai', (req: Request, res: Response) => {
  const { name } = req.body as { name?: string };

  if (!name || typeof name !== 'string' || name.trim() === '') {
    res.status(400).json({ code: 'MISSING_FIELDS', message: 'name is required' });
    return;
  }

  try {
    const state = bonsaiStore.create(name.trim());
    res.status(201).json(state);
  } catch (err) {
    const typed = err as Error & { code?: string };
    if (typed.code === ERROR_CODES.BONSAI_LIMIT_EXCEEDED) {
      res.status(409).json({ code: ERROR_CODES.BONSAI_LIMIT_EXCEEDED, message: typed.message });
      return;
    }
    throw err;
  }
});

// ----------------------------------------------------------
// POST /bonsai/cycle — manually trigger growth engine update
// ----------------------------------------------------------

bonsaiRouter.post('/bonsai/cycle', async (_req: Request, res: Response) => {
  const changes = await bonsaiStore.runUpdateCycle();
  res.status(200).json({ changes: changes.length, updated: changes.map(c => c.bonsaiId) });
});

// ----------------------------------------------------------
// GET /bonsai/:id — get single bonsai state
// ----------------------------------------------------------

bonsaiRouter.get('/bonsai/:id', (req: Request, res: Response) => {
  const { id } = req.params;
  const list = bonsaiStore.listActive();
  const bonsai = list.find(b => b.id === id);
  if (!bonsai) {
    res.status(404).json({ code: ERROR_CODES.BONSAI_NOT_FOUND, message: `Bonsai not found: ${id}` });
    return;
  }
  res.status(200).json(bonsai);
});

// ----------------------------------------------------------
// DELETE /bonsai/:id
// ----------------------------------------------------------

bonsaiRouter.delete('/bonsai/:id', (req: Request, res: Response) => {
  const { id } = req.params;

  try {
    bonsaiStore.archive(id);
    res.status(204).send();
  } catch (err) {
    const typed = err as Error & { code?: string };
    if (typed.code === ERROR_CODES.BONSAI_NOT_FOUND) {
      res.status(404).json({ code: ERROR_CODES.BONSAI_NOT_FOUND, message: typed.message });
      return;
    }
    throw err;
  }
});

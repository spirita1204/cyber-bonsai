/**
 * BonsaiStore — in-memory Bonsai 管理層
 *
 * 封裝 GrowthEngine，添加每株 Bonsai 的 archivedAt 後設資料。
 * 提供 CRUD 操作給 REST API 路由使用。
 *
 * Requirements: 7.1, 7.3, 7.5, 7.6
 */

import { GrowthEngine } from '../growth/growth-engine';
import { ERROR_CODES } from '../types';
import type { BonsaiState, BonsaiSummary } from '../types';

/** 每株 Bonsai 的額外後設資料 */
interface BonsaiMeta {
  archivedAt: Date | null;
}

/** Bonsai 上限 */
const MAX_BONSAI = 20;

/**
 * BonsaiStore：整合 GrowthEngine，增加 archivedAt 軟刪除語意
 */
export class BonsaiStore {
  private readonly _engine: GrowthEngine;
  /** id → 後設資料（archivedAt） */
  private readonly _meta = new Map<string, BonsaiMeta>();

  constructor(engine?: GrowthEngine) {
    this._engine = engine ?? new GrowthEngine();
  }

  // ----------------------------------------------------------
  // listActive
  // ----------------------------------------------------------

  /**
   * 傳回所有「未封存」的 Bonsai 摘要（最多 20 筆）。
   */
  listActive(): BonsaiSummary[] {
    const result: BonsaiSummary[] = [];

    for (const [id, meta] of this._meta.entries()) {
      if (meta.archivedAt !== null) continue;

      try {
        const state = this._engine.getBonsaiState(id);
        result.push(this._toSummary(state, meta));
      } catch {
        // getBonsaiState 找不到時跳過（理論上不會發生）
      }
    }

    return result.slice(0, MAX_BONSAI);
  }

  // ----------------------------------------------------------
  // create
  // ----------------------------------------------------------

  /**
   * 建立新 Bonsai。
   * 若目前 active 數量已達 20，拋出 BONSAI_LIMIT_EXCEEDED 錯誤。
   */
  create(name: string): BonsaiState {
    const activeCount = this.listActive().length;
    if (activeCount >= MAX_BONSAI) {
      const err = new Error(
        `已達 Bonsai 數量上限（${MAX_BONSAI} 株），請先刪除現有 Bonsai 後再建立新的。`,
      );
      (err as Error & { code: string }).code = ERROR_CODES.BONSAI_LIMIT_EXCEEDED;
      throw err;
    }

    const state = this._engine.createBonsai(name);
    this._meta.set(state.id, { archivedAt: null });
    return state;
  }

  // ----------------------------------------------------------
  // archive（軟刪除）
  // ----------------------------------------------------------

  /**
   * 軟刪除：將 archivedAt 設為現在時間，同時通知 GrowthEngine 停止更新。
   * 若 id 不存在，拋出 Error。
   */
  archive(id: string): void {
    const meta = this._meta.get(id);
    if (!meta) {
      const err = new Error(`Bonsai not found: ${id}`);
      (err as Error & { code: string }).code = ERROR_CODES.BONSAI_NOT_FOUND;
      throw err;
    }

    // 已封存者直接回傳（冪等）
    if (meta.archivedAt !== null) return;

    meta.archivedAt = new Date();

    // 通知 GrowthEngine 停止累積
    this._engine.deleteBonsai(id).catch(() => {
      // 非同步呼叫，忽略內部錯誤
    });
  }

  // ----------------------------------------------------------
  // isArchived
  // ----------------------------------------------------------

  /** 判斷指定 id 是否已被封存 */
  isArchived(id: string): boolean {
    const meta = this._meta.get(id);
    return meta ? meta.archivedAt !== null : false;
  }

  // ----------------------------------------------------------
  // accumulateEnergy（供 Log Ingestion 呼叫）
  // ----------------------------------------------------------

  accumulateEnergy(bonsaiId: string, energyUnit: number): void {
    this._engine.accumulateEnergy(bonsaiId, energyUnit);
  }

  // ----------------------------------------------------------
  // runUpdateCycle（手動觸發或 cron 呼叫）
  // ----------------------------------------------------------

  async runUpdateCycle() {
    return this._engine.runUpdateCycle();
  }

  // ----------------------------------------------------------
  // has（內部輔助）
  // ----------------------------------------------------------

  /** 指定 id 是否存在（不論是否封存） */
  has(id: string): boolean {
    return this._meta.has(id);
  }

  // ----------------------------------------------------------
  // Private helpers
  // ----------------------------------------------------------

  private _toSummary(state: BonsaiState, meta: BonsaiMeta): BonsaiSummary {
    return {
      id: state.id,
      name: state.name,
      vitality: state.vitality,
      growthStage: state.growthStage,
      isDead: state.isDead,
      createdAt: state.createdAt,
      archivedAt: meta.archivedAt,
    };
  }
}

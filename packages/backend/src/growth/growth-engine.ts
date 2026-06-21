/**
 * Growth_Engine — 盆栽成長邏輯核心
 *
 * 負責：
 *   - 累積每株 Bonsai 的 Energy_Unit（正向/負向）
 *   - 每 60 秒批次更新 Vitality 與 Growth_Stage
 *   - per-Bonsai 互斥鎖防止並發更新
 *   - 管理 BonsaiState 的 in-memory 儲存
 *   - 追蹤 vitality0Since 並判斷 Dead 狀態
 *   - 記錄 bonsai_state_history
 *   - Withering 轉變時觸發 Notification_System
 *
 * Requirements: 3.1, 3.2, 3.3, 3.4, 3.5, 3.6, 3.7, 3.8
 */

import { v4 as uuidv4 } from 'uuid';
import type { BonsaiState, BonsaiStateChange, GrowthStage } from '../types';

// ============================================================
// Notification callback type
// ============================================================

/**
 * Withering 轉變通知回呼型別。
 * 當 Growth_Stage 首次轉為 'Withering' 時呼叫。
 */
export type NotificationCallback = (
  bonsaiId: string,
  vitality: number,
  timestamp: Date,
) => void;

// ============================================================
// BonsaiStateHistoryEntry
// ============================================================

/**
 * bonsai_state_history 的 in-memory 記錄結構。
 * 對應 Requirements 3.7：記錄每次狀態變更的 vitality、
 * growth_stage、triggered_by 與 changed_at。
 */
export interface BonsaiStateHistoryEntry {
  bonsaiId: string;
  vitality: number;
  growthStage: GrowthStage;
  triggeredBy: string;
  changedAt: Date;
}

// ============================================================
// Simple Promise-based per-Bonsai Mutex
// ============================================================

/**
 * 輕量的 Promise 鏈式互斥鎖。
 * 每個 Bonsai 持有一個 Mutex 實例，確保同一時間只有一個非同步
 * 更新週期在執行，避免並發競態。
 */
class Mutex {
  private _queue: Promise<void> = Promise.resolve();

  /**
   * 取得鎖並執行 `fn`。fn 結束後自動釋放鎖，無論成功或例外。
   */
  async runExclusive<T>(fn: () => Promise<T>): Promise<T> {
    let result!: T;
    // 將本次工作掛接到現有佇列尾端
    this._queue = this._queue.then(async () => {
      result = await fn();
    });
    await this._queue;
    return result;
  }
}

// ============================================================
// Helper: clamp
// ============================================================

/**
 * 將 `value` 限制在 [min, max] 範圍內。
 */
function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

// ============================================================
// GrowthEngine
// ============================================================

/**
 * GrowthEngine 介面（公開 API）
 */
export interface IGrowthEngine {
  accumulateEnergy(bonsaiId: string, energyUnit: number): void;
  runUpdateCycle(): Promise<BonsaiStateChange[]>;
  getBonsaiState(bonsaiId: string): BonsaiState;
  createBonsai(name: string): BonsaiState;
  deleteBonsai(bonsaiId: string): Promise<void>;
  getStateHistory(bonsaiId: string): BonsaiStateHistoryEntry[];
}

/**
 * in-memory GrowthEngine 實作。
 *
 * Task 9.1 的資料庫整合完成後，可將 `_store` 替換為 DB 呼叫，
 * 其餘業務邏輯無需修改。
 */
export class GrowthEngine implements IGrowthEngine {
  /** 所有 Bonsai 的 in-memory 儲存 */
  private readonly _store = new Map<string, BonsaiState>();

  /** per-Bonsai 互斥鎖 */
  private readonly _mutexes = new Map<string, Mutex>();

  /**
   * in-memory bonsai_state_history（Requirements 3.7）
   * key: bonsaiId, value: 按時間順序排列的歷程記錄陣列
   */
  private readonly _stateHistory = new Map<string, BonsaiStateHistoryEntry[]>();

  /** Withering 轉變通知回呼（Requirements 3.5, 3.8） */
  private readonly _onWithering?: NotificationCallback;

  /**
   * @param onWithering 可選的 Withering 轉變通知回呼
   */
  constructor(onWithering?: NotificationCallback) {
    this._onWithering = onWithering;
  }

  // ----------------------------------------------------------
  // createBonsai
  // ----------------------------------------------------------

  /**
   * 建立一株新 Bonsai，初始狀態：
   *   - vitality: 50
   *   - growthStage: 'Seedling'
   *   - isDead: false
   *   - vitality0Since: null
   *   - accumulatedPositiveEnergy / accumulatedNegativeEnergy: 0
   */
  createBonsai(name: string): BonsaiState {
    const state: BonsaiState = {
      id: uuidv4(),
      name,
      vitality: 50,
      growthStage: 'Seedling',
      isDead: false,
      createdAt: new Date(),
      vitality0Since: null,
      accumulatedPositiveEnergy: 0,
      accumulatedNegativeEnergy: 0,
    };
    this._store.set(state.id, state);
    this._mutexes.set(state.id, new Mutex());
    this._stateHistory.set(state.id, []);
    return state;
  }

  // ----------------------------------------------------------
  // deleteBonsai
  // ----------------------------------------------------------

  /**
   * 軟刪除（soft-delete）：將 Bonsai 標記為 archived。
   *
   * 本任務使用 in-memory 儲存，此處的 "soft-delete" 語意是：
   *   - 停止接受新的 Energy_Unit 累積（透過 isDead-like 旗標）
   *   - 保留資料以供查詢
   *
   * 以 `_archivedIds` Set 記錄已封存的 Bonsai，
   * 實際資料仍保留在 `_store` 供歷史查詢。
   */
  private readonly _archivedIds = new Set<string>();

  async deleteBonsai(bonsaiId: string): Promise<void> {
    const state = this._store.get(bonsaiId);
    if (!state) {
      throw new Error(`Bonsai not found: ${bonsaiId}`);
    }
    this._archivedIds.add(bonsaiId);
  }

  /** 判斷 Bonsai 是否已被封存（軟刪除） */
  isArchived(bonsaiId: string): boolean {
    return this._archivedIds.has(bonsaiId);
  }

  // ----------------------------------------------------------
  // getBonsaiState
  // ----------------------------------------------------------

  getBonsaiState(bonsaiId: string): BonsaiState {
    const state = this._store.get(bonsaiId);
    if (!state) {
      throw new Error(`Bonsai not found: ${bonsaiId}`);
    }
    return state;
  }

  // ----------------------------------------------------------
  // getStateHistory
  // ----------------------------------------------------------

  /**
   * 取得指定 Bonsai 的狀態變更歷程（in-memory bonsai_state_history）。
   * 依 changedAt 升冪排列（先加入的在前）。
   *
   * Requirements: 3.7
   */
  getStateHistory(bonsaiId: string): BonsaiStateHistoryEntry[] {
    return this._stateHistory.get(bonsaiId) ?? [];
  }

  // ----------------------------------------------------------
  // accumulateEnergy
  // ----------------------------------------------------------

  /**
   * 累積 Energy_Unit，**不**立即更新 Vitality。
   *
   * - energyUnit > 0 → 加至 accumulatedPositiveEnergy
   * - energyUnit < 0 → 將絕對值加至 accumulatedNegativeEnergy
   * - energyUnit === 0 → 不操作
   *
   * 若 Bonsai 已死亡（isDead）或已封存，忽略本次輸入。
   */
  accumulateEnergy(bonsaiId: string, energyUnit: number): void {
    const state = this._store.get(bonsaiId);
    if (!state) return;

    // Dead 或已封存的 Bonsai 不接受新能量
    if (state.isDead || this._archivedIds.has(bonsaiId)) return;

    if (energyUnit > 0) {
      state.accumulatedPositiveEnergy += energyUnit;
    } else if (energyUnit < 0) {
      state.accumulatedNegativeEnergy += Math.abs(energyUnit);
    }
  }

  // ----------------------------------------------------------
  // runUpdateCycle
  // ----------------------------------------------------------

  /**
   * 批次更新週期（設計上每 60 秒由 node-cron 呼叫一次）。
   *
   * 對每株非 Dead、非 archived 的 Bonsai：
   *   1. 以 per-Bonsai 互斥鎖序列化更新，防止並發
   *   2. 計算 positiveIncrease / negativeDecrease
   *   3. clamp(0, 100) 更新 Vitality
   *   4. 以 determineGrowthStage 計算新階段
   *   5. 重置累積器為 0
   *
   * @returns 本次週期中實際發生狀態變更的 BonsaiStateChange 陣列
   */
  async runUpdateCycle(): Promise<BonsaiStateChange[]> {
    const changes: BonsaiStateChange[] = [];

    const updatePromises = Array.from(this._store.entries()).map(
      async ([bonsaiId, state]) => {
        // 跳過已封存或已死亡的 Bonsai
        if (state.isDead || this._archivedIds.has(bonsaiId)) return;

        const mutex = this._getOrCreateMutex(bonsaiId);
        await mutex.runExclusive(async () => {
          const change = this._applyUpdateCycle(state);
          if (change) changes.push(change);
        });
      },
    );

    await Promise.all(updatePromises);
    return changes;
  }

  // ----------------------------------------------------------
  // determineGrowthStage（公開供測試與外部呼叫）
  // ----------------------------------------------------------

  /**
   * 依優先順序判斷 Growth_Stage。
   *
   * 優先順序：
   *   1. bonsaiAge ≤ 7 天 → 'Growing'（強制，無論 Vitality）
   *   2. Vitality 60–100 → 'Mature'
   *      Vitality 30–59  → 'Growing'
   *      Vitality 10–29  → 'Seedling'
   *      Vitality 0–9    → 'Withering'
   *
   * @param bonsaiAge Bonsai 存在天數（可為小數）
   * @param vitality  目前 Vitality（0–100）
   */
  determineGrowthStage(bonsaiAge: number, vitality: number): GrowthStage {
    // 優先條件：7 天內強制 Growing
    if (bonsaiAge <= 7) {
      return 'Growing';
    }

    // 依 Vitality 決定階段
    if (vitality >= 60) return 'Mature';
    if (vitality >= 30) return 'Growing';
    if (vitality >= 10) return 'Seedling';
    return 'Withering'; // vitality 0–9
  }

  // ----------------------------------------------------------
  // Private helpers
  // ----------------------------------------------------------

  /** 取得或建立指定 Bonsai 的互斥鎖 */
  private _getOrCreateMutex(bonsaiId: string): Mutex {
    let mutex = this._mutexes.get(bonsaiId);
    if (!mutex) {
      mutex = new Mutex();
      this._mutexes.set(bonsaiId, mutex);
    }
    return mutex;
  }

  /**
   * 對單株 Bonsai 套用一次更新週期的計算，並直接修改 `state`。
   * 回傳 BonsaiStateChange（若狀態有變動），否則回傳 null。
   *
   * Requirements: 3.5, 3.6, 3.7, 3.8
   */
  private _applyUpdateCycle(state: BonsaiState): BonsaiStateChange | null {
    // Requirements 3.8: Dead Bonsai 輸入攔截，跳過所有處理
    if (state.isDead) {
      return null;
    }

    // 快照舊狀態
    const prevVitality = state.vitality;
    const prevGrowthStage = state.growthStage;

    // 計算增減量
    const positiveIncrease = Math.min(
      10,
      Math.floor(state.accumulatedPositiveEnergy / 10),
    );
    const negativeDecrease = Math.min(
      20,
      Math.floor(state.accumulatedNegativeEnergy / 5),
    );

    // 更新 Vitality
    const newVitality = clamp(
      state.vitality + positiveIncrease - negativeDecrease,
      0,
      100,
    );

    // ----------------------------------------------------------
    // Requirements 3.6: vitality0Since 追蹤與 Dead 判斷
    // ----------------------------------------------------------
    const now = new Date();

    if (newVitality === 0 && state.vitality0Since === null) {
      // Vitality 首次歸零，記錄時間戳記
      state.vitality0Since = now;
    } else if (newVitality > 0) {
      // Vitality 從 0 回升，重置計時器
      state.vitality0Since = null;
    }

    // 若 vitality0Since 已設定且已超過 24 小時 → 標記 Dead
    if (
      state.vitality0Since !== null &&
      now.getTime() - state.vitality0Since.getTime() >= 24 * 60 * 60 * 1000
    ) {
      state.isDead = true;
    }

    // 計算 Bonsai 存在天數
    const ageMs = Date.now() - state.createdAt.getTime();
    const ageDays = ageMs / (1000 * 60 * 60 * 24);

    // 更新 Growth_Stage
    const newGrowthStage = this.determineGrowthStage(ageDays, newVitality);

    // 重置累積器
    state.accumulatedPositiveEnergy = 0;
    state.accumulatedNegativeEnergy = 0;

    // 寫回新狀態
    state.vitality = newVitality;
    state.growthStage = newGrowthStage;

    // 若狀態無變動，不產生 change 記錄
    if (newVitality === prevVitality && newGrowthStage === prevGrowthStage) {
      return null;
    }

    const changedAt = new Date();

    // ----------------------------------------------------------
    // Requirements 3.7: 寫入 bonsai_state_history
    // ----------------------------------------------------------
    const historyEntry: BonsaiStateHistoryEntry = {
      bonsaiId: state.id,
      vitality: newVitality,
      growthStage: newGrowthStage,
      triggeredBy: '60s energy cycle',
      changedAt,
    };
    const history = this._stateHistory.get(state.id);
    if (history !== undefined) {
      history.push(historyEntry);
    }

    // ----------------------------------------------------------
    // Requirements 3.5: Withering 轉變觸發通知
    // ----------------------------------------------------------
    if (prevGrowthStage !== 'Withering' && newGrowthStage === 'Withering') {
      this._onWithering?.(state.id, newVitality, changedAt);
    }

    return {
      bonsaiId: state.id,
      previousState: {
        vitality: prevVitality,
        growthStage: prevGrowthStage,
      },
      newState: {
        vitality: newVitality,
        growthStage: newGrowthStage,
      },
      triggeredBy: '60s energy cycle',
      changedAt,
    };
  }
}

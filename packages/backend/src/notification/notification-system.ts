/**
 * Notification_System — 閾值觸發邏輯、Withering 重複通知、靜音功能與 Webhook 發送重試
 *
 * Requirements: 6.1, 6.2, 6.3, 6.4, 6.5, 6.6, 6.7
 */

import { v4 as uuidv4 } from 'uuid';

// ============================================================
// Types（在此模組中定義以符合任務規格）
// ============================================================

export interface LogEventSummary {
  timestamp: Date;
  sourceIp: string;
  eventType: string;
  severity: number;
}

export interface AlertPayload {
  level: 'yellow' | 'red' | 'withering';
  bonsaiId: string;
  vitality: number;
  triggeringEvent?: LogEventSummary;
  timestamp: Date;
}

export interface AlertRecord {
  id: string;
  payload: AlertPayload;
  webhookStatus: 'pending' | 'sent' | 'failed';
  retryCount: number;
  createdAt: Date;
}

// ============================================================
// Per-bonsai state tracking
// ============================================================

interface BonsaiAlertState {
  /** 黃色警示已觸發（Vitality < 30），回升 >= 30 後重置 */
  yellowFired: boolean;
  /** 紅色警示已觸發（Vitality < 10），回升 >= 10 後重置 */
  redFired: boolean;
  /** 警示靜音到期時間（ms since epoch），null 表示未靜音 */
  muteExpiresAt: number | null;
  /** Withering 重複通知計時器 ID */
  witheringTimer: ReturnType<typeof setInterval> | null;
  /** 警示歷史記錄（最多 100 筆，FIFO） */
  alertHistory: AlertRecord[];
}

// ============================================================
// NotificationSystem constructor options
// ============================================================

export interface NotificationSystemOptions {
  onAlert?: (payload: AlertPayload) => void;
  webhookUrl?: string;
}

// ============================================================
// NotificationSystem
// ============================================================

const MAX_ALERT_HISTORY = 100;
const WITHERING_REPEAT_INTERVAL_MS = 30 * 60 * 1000; // 30 分鐘
const WEBHOOK_RETRY_INTERVAL_MS = 30 * 1000;          // 30 秒
const WEBHOOK_MAX_RETRIES = 3;
const WEBHOOK_TIMEOUT_MS = 10 * 1000;                 // 10 秒

export class NotificationSystem {
  private readonly onAlert?: (payload: AlertPayload) => void;
  private readonly webhookUrl?: string;
  private readonly bonsaiStates = new Map<string, BonsaiAlertState>();

  /**
   * Backward-compatible constructor.
   *
   * Accepts either:
   *   - `new NotificationSystem(onAlert?)` — legacy callback-only form
   *   - `new NotificationSystem({ onAlert?, webhookUrl? })` — options object form
   */
  constructor(onAlertOrOptions?: ((payload: AlertPayload) => void) | NotificationSystemOptions) {
    let configuredUrl: string | undefined;

    if (typeof onAlertOrOptions === 'function') {
      this.onAlert = onAlertOrOptions;
    } else if (onAlertOrOptions && typeof onAlertOrOptions === 'object') {
      this.onAlert = onAlertOrOptions.onAlert;
      configuredUrl = onAlertOrOptions.webhookUrl;
    }

    // Fall back to env var if no webhookUrl was provided via options
    this.webhookUrl = configuredUrl ?? process.env['WEBHOOK_URL'];
  }

  /**
   * Returns the configured Webhook URL (for testing purposes).
   */
  getWebhookUrl(): string | undefined {
    return this.webhookUrl;
  }

  /**
   * Finds an AlertRecord by its ID across all bonsais.
   */
  findAlertRecord(alertId: string): AlertRecord | undefined {
    for (const state of this.bonsaiStates.values()) {
      const record = state.alertHistory.find((r) => r.id === alertId);
      if (record) return record;
    }
    return undefined;
  }

  // ----------------------------------------------------------
  // Private helpers
  // ----------------------------------------------------------

  private getOrCreateState(bonsaiId: string): BonsaiAlertState {
    let state = this.bonsaiStates.get(bonsaiId);
    if (!state) {
      state = {
        yellowFired: false,
        redFired: false,
        muteExpiresAt: null,
        witheringTimer: null,
        alertHistory: [],
      };
      this.bonsaiStates.set(bonsaiId, state);
    }
    return state;
  }

  private fireAlert(bonsaiId: string, payload: AlertPayload): void {
    const state = this.getOrCreateState(bonsaiId);

    // 加入歷史記錄（FIFO，最多 100 筆）
    const record: AlertRecord = {
      id: uuidv4(),
      payload,
      webhookStatus: 'pending',
      retryCount: 0,
      createdAt: new Date(),
    };
    state.alertHistory.push(record);
    if (state.alertHistory.length > MAX_ALERT_HISTORY) {
      state.alertHistory.shift(); // FIFO 淘汰最舊一筆
    }

    // 靜音期間不發送通知
    if (this.isMuted(bonsaiId)) {
      return;
    }

    this.onAlert?.(payload);
  }

  private startWitheringTimer(bonsaiId: string): void {
    const state = this.getOrCreateState(bonsaiId);

    // 若已有計時器則不重複建立
    if (state.witheringTimer !== null) {
      return;
    }

    state.witheringTimer = setInterval(() => {
      const currentState = this.bonsaiStates.get(bonsaiId);
      if (!currentState) return;

      // 觸發 withering 重複通知（靜音時仍記錄但不回呼）
      const payload: AlertPayload = {
        level: 'withering',
        bonsaiId,
        vitality: 0, // 由外部最新狀態決定，這裡用 0 作為 withering 預設
        timestamp: new Date(),
      };
      this.fireAlert(bonsaiId, payload);
    }, WITHERING_REPEAT_INTERVAL_MS);
  }

  private stopWitheringTimer(bonsaiId: string): void {
    const state = this.bonsaiStates.get(bonsaiId);
    if (!state || state.witheringTimer === null) return;

    clearInterval(state.witheringTimer);
    state.witheringTimer = null;
  }

  // ----------------------------------------------------------
  // Public API
  // ----------------------------------------------------------

  /**
   * 檢查 Vitality 閾值並觸發對應警示。
   *
   * - 黃色警示：從 >= 30 跌破 30（首次穿越或回升後再次穿越）
   * - 紅色警示：從 >= 10 跌破 10（同上邏輯）
   * - 回升至 >= 30 → 重置 yellowFired；回升至 >= 10 → 重置 redFired
   * - Vitality < 30 時啟動 Withering 30 分鐘重複計時器；>= 30 時停止
   *
   * @param bonsaiId       目標 Bonsai 的識別碼
   * @param newVitality    更新後的 Vitality 值（0–100）
   * @param triggeringEvent 觸發此次 Vitality 變化的事件摘要（選填）
   */
  checkThresholds(
    bonsaiId: string,
    newVitality: number,
    triggeringEvent?: LogEventSummary,
  ): void {
    const state = this.getOrCreateState(bonsaiId);

    // ---- 回升重置邏輯 ----
    if (newVitality >= 30) {
      state.yellowFired = false;
      // 停止 Withering 重複計時器
      this.stopWitheringTimer(bonsaiId);
    }
    if (newVitality >= 10) {
      state.redFired = false;
    }

    // ---- 黃色警示觸發（Req 6.1） ----
    if (newVitality < 30 && !state.yellowFired) {
      state.yellowFired = true;
      const payload: AlertPayload = {
        level: 'yellow',
        bonsaiId,
        vitality: newVitality,
        triggeringEvent,
        timestamp: new Date(),
      };
      this.fireAlert(bonsaiId, payload);
    }

    // ---- 紅色警示觸發（Req 6.2） ----
    if (newVitality < 10 && !state.redFired) {
      state.redFired = true;
      const payload: AlertPayload = {
        level: 'red',
        bonsaiId,
        vitality: newVitality,
        triggeringEvent,
        timestamp: new Date(),
      };
      this.fireAlert(bonsaiId, payload);
    }

    // ---- Withering 重複計時器（Req 6.5） ----
    // Vitality < 30 表示處於 Withering 或接近 Withering 狀態，啟動重複通知
    if (newVitality < 30) {
      this.startWitheringTimer(bonsaiId);
    }
  }

  /**
   * 設定警示靜音。靜音期間抑制所有通知（Req 6.6）。
   *
   * @param bonsaiId 目標 Bonsai 識別碼
   * @param duration 靜音時長（小時），允許值：1 | 4 | 8
   */
  muteAlerts(bonsaiId: string, duration: 1 | 4 | 8): void {
    const state = this.getOrCreateState(bonsaiId);
    state.muteExpiresAt = Date.now() + duration * 3_600_000;
  }

  /**
   * 解除靜音。
   *
   * @param bonsaiId 目標 Bonsai 識別碼
   */
  unmuteAlerts(bonsaiId: string): void {
    const state = this.getOrCreateState(bonsaiId);
    state.muteExpiresAt = null;
  }

  /**
   * 檢查指定 Bonsai 是否正處於靜音期間。
   *
   * @param bonsaiId 目標 Bonsai 識別碼
   * @returns `true` 若目前在靜音期內，否則 `false`
   */
  isMuted(bonsaiId: string): boolean {
    const state = this.bonsaiStates.get(bonsaiId);
    if (!state || state.muteExpiresAt === null) return false;
    return Date.now() < state.muteExpiresAt;
  }

  /**
   * Sends an alert payload to the configured Webhook URL via HTTP POST.
   *
   * Retry policy (Req 6.7):
   * - On non-2xx response or timeout → retry after 30s, up to 3 total attempts
   * - After 3 failed attempts → set webhookStatus = 'failed', retryCount = 3
   * - On 2xx → set webhookStatus = 'sent'
   *
   * @param alertPayload The alert payload to send
   */
  async sendWebhook(alertPayload: AlertPayload): Promise<void> {
    if (!this.webhookUrl) {
      return;
    }

    // Locate the matching AlertRecord so we can update its status
    const record = this._findRecordByPayload(alertPayload);

    await this._attemptWebhookWithRetry(alertPayload, record, 0);
  }

  /**
   * Internal: recursively attempts the webhook POST, scheduling retries via
   * setTimeout so that fake-timer tests can advance time predictably.
   */
  private async _attemptWebhookWithRetry(
    alertPayload: AlertPayload,
    record: AlertRecord | undefined,
    attemptNumber: number,
  ): Promise<void> {
    const success = await this._doSingleWebhookAttempt(alertPayload);

    if (success) {
      if (record) {
        record.webhookStatus = 'sent';
      }
      return;
    }

    // This attempt failed
    const nextAttempt = attemptNumber + 1;

    if (nextAttempt >= WEBHOOK_MAX_RETRIES) {
      // All 3 attempts exhausted
      if (record) {
        record.webhookStatus = 'failed';
        record.retryCount = WEBHOOK_MAX_RETRIES;
      }
      return;
    }

    // Schedule a retry after 30 seconds
    await new Promise<void>((resolve) => {
      setTimeout(() => {
        this._attemptWebhookWithRetry(alertPayload, record, nextAttempt).then(resolve).catch(resolve);
      }, WEBHOOK_RETRY_INTERVAL_MS);
    });
  }

  /**
   * Performs a single HTTP POST to the webhook URL.
   * Returns true on 2xx, false on non-2xx / timeout / network error.
   */
  private async _doSingleWebhookAttempt(alertPayload: AlertPayload): Promise<boolean> {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), WEBHOOK_TIMEOUT_MS);

    try {
      const response = await fetch(this.webhookUrl!, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(alertPayload),
        signal: controller.signal,
      });
      return response.ok; // true for 2xx
    } catch {
      // Network error or AbortError (timeout)
      return false;
    } finally {
      clearTimeout(timeoutId);
    }
  }

  /**
   * Finds the most-recently-added AlertRecord whose payload matches the given payload
   * (by reference equality first, then by bonsaiId + timestamp fallback).
   */
  private _findRecordByPayload(alertPayload: AlertPayload): AlertRecord | undefined {
    for (const state of this.bonsaiStates.values()) {
      // Walk from newest to oldest
      for (let i = state.alertHistory.length - 1; i >= 0; i--) {
        const r = state.alertHistory[i]!;
        if (r.payload === alertPayload) return r;
      }
    }
    // Fallback: match by bonsaiId + timestamp value
    for (const state of this.bonsaiStates.values()) {
      for (let i = state.alertHistory.length - 1; i >= 0; i--) {
        const r = state.alertHistory[i]!;
        if (
          r.payload.bonsaiId === alertPayload.bonsaiId &&
          r.payload.timestamp.getTime() === alertPayload.timestamp.getTime()
        ) {
          return r;
        }
      }
    }
    return undefined;
  }

  /**
   * 取得指定 Bonsai 的警示歷史記錄（最近 100 筆）。
   *
   * @param bonsaiId 目標 Bonsai 識別碼
   * @returns 警示記錄陣列，依建立時間升冪排列
   */
  getAlertHistory(bonsaiId: string): AlertRecord[] {
    const state = this.bonsaiStates.get(bonsaiId);
    return state ? [...state.alertHistory] : [];
  }
}

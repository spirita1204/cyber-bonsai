/**
 * MLClassifierStrategy — 以外部 ML microservice 進行日誌分類的策略
 *
 * HTTP POST 至 ML service（URL 由環境變數 ML_SERVICE_URL 設定），
 * 帶有 30 秒 timeout；逾時或回傳非 2xx 時自動 fallback 至 RuleBasedStrategy。
 *
 * - 分類失敗時記錄至系統錯誤日誌
 * - 信心分數 < 0.6 時設 requiresReview = true 並加入 ReviewQueue
 * - 符合需求 2.5, 2.6, 2.8
 */

import { LogEvent, ClassifiedEvent, Classification, ReviewQueueItem } from '../types/index';
import { ClassifierStrategy } from './classifier-strategy';
import { RuleBasedStrategy } from './rule-based-strategy';
import { ReviewQueue } from './review-queue';

// ============================================================
// ML Service Response Shape
// ============================================================

/**
 * ML service 回傳的 JSON 結構
 */
interface MLServiceResponse {
  /** 分類結果：Normal、Anomaly 或 Attack */
  classification: Classification;
  /** 分類信心分數，範圍 0.0–1.0 */
  confidence: number;
}

// ============================================================
// Logger Interface（依賴注入，方便測試）
// ============================================================

/**
 * 系統錯誤日誌介面
 * 預設實作使用 console.error；測試時可注入 mock
 */
export interface ErrorLogger {
  error(message: string, ...args: unknown[]): void;
}

/** 預設 logger：使用 console.error */
const defaultLogger: ErrorLogger = {
  error: (message: string, ...args: unknown[]) => console.error(message, ...args),
};

// ============================================================
// MLClassifierStrategy 實作
// ============================================================

/**
 * ML 模型輔助分類策略
 *
 * 向外部 ML microservice 發送 HTTP POST，解析信心分數。
 * 逾時（30s）或非 2xx 回應時，fallback 至 RuleBasedStrategy。
 */
export class MLClassifierStrategy implements ClassifierStrategy {
  private readonly mlServiceUrl: string;
  private readonly fallbackStrategy: ClassifierStrategy;
  private readonly reviewQueue: ReviewQueue;
  private readonly logger: ErrorLogger;
  private readonly timeoutMs: number;

  /**
   * @param mlServiceUrl  ML service 的 URL（預設從 ML_SERVICE_URL 環境變數讀取）
   * @param reviewQueue   待審查佇列（外部注入，方便共用與測試）
   * @param logger        錯誤日誌介面（預設 console.error）
   * @param fallback      Fallback 策略（預設 RuleBasedStrategy）
   * @param timeoutMs     HTTP 逾時毫秒數（預設 30000）
   */
  constructor(
    mlServiceUrl: string = process.env['ML_SERVICE_URL'] ?? '',
    reviewQueue: ReviewQueue = new ReviewQueue(),
    logger: ErrorLogger = defaultLogger,
    fallback: ClassifierStrategy = new RuleBasedStrategy(),
    timeoutMs: number = 30_000,
  ) {
    this.mlServiceUrl = mlServiceUrl;
    this.reviewQueue = reviewQueue;
    this.logger = logger;
    this.fallbackStrategy = fallback;
    this.timeoutMs = timeoutMs;
  }

  /**
   * 分類單筆 LogEvent。
   *
   * 1. HTTP POST 至 ML service
   * 2. 逾時或非 2xx → fallback 至 RuleBasedStrategy，記錄錯誤
   * 3. confidence < 0.6 → requiresReview = true，加入 ReviewQueue
   *
   * @param event 已驗證的 LogEvent
   * @returns ClassifiedEvent
   */
  async classify(event: LogEvent): Promise<ClassifiedEvent> {
    let mlResult: MLServiceResponse | null = null;

    try {
      mlResult = await this.callMLService(event);
    } catch (err) {
      // 逾時或網路錯誤 → fallback
      this.logger.error(
        '[MLClassifierStrategy] Classification failed, falling back to RuleBasedStrategy.',
        { eventId: event.id, error: err instanceof Error ? err.message : String(err) },
      );
      return this.fallbackStrategy.classify(event);
    }

    // 確保信心分數在 [0, 1] 範圍內
    const confidence = Math.min(1.0, Math.max(0.0, mlResult.confidence));
    const requiresReview = confidence < 0.6;

    const classifiedEvent: ClassifiedEvent = {
      logEvent: event,
      classification: mlResult.classification,
      confidence,
      requiresReview,
      energyUnit: 0, // Growth_Engine 負責填充實際值
    };

    // 需求 2.6：信心分數 < 0.6 加入待審清單
    if (requiresReview) {
      const queueItem: ReviewQueueItem = {
        logEvent: event,
        classification: mlResult.classification,
        confidence,
        enqueuedAt: new Date(),
      };
      this.reviewQueue.enqueue(queueItem);
    }

    return classifiedEvent;
  }

  /**
   * 向 ML service 發送 HTTP POST，帶 30 秒 timeout。
   * 若回傳非 2xx，拋出錯誤（由 classify 捕捉並 fallback）。
   *
   * @param event 用於組成請求 body 的 LogEvent
   * @returns 解析後的 MLServiceResponse
   * @throws Error 當發生逾時、網路錯誤或非 2xx 回應時
   */
  private async callMLService(event: LogEvent): Promise<MLServiceResponse> {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), this.timeoutMs);

    let response: Response;
    try {
      response = await fetch(this.mlServiceUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: event.id,
          eventType: event.eventType,
          severity: event.severity,
          sourceIp: event.sourceIp,
          timestamp: event.timestamp.toISOString(),
        }),
        signal: controller.signal,
      });
    } catch (err) {
      // AbortError (timeout) 或網路錯誤
      const isTimeout =
        err instanceof Error && (err.name === 'AbortError' || err.message.includes('abort'));
      throw new Error(
        isTimeout
          ? `ML service request timed out after ${this.timeoutMs}ms`
          : `ML service request failed: ${err instanceof Error ? err.message : String(err)}`,
      );
    } finally {
      clearTimeout(timeoutId);
    }

    if (!response.ok) {
      throw new Error(
        `ML service returned non-2xx status: ${response.status} ${response.statusText}`,
      );
    }

    const data = (await response.json()) as MLServiceResponse;
    return data;
  }
}

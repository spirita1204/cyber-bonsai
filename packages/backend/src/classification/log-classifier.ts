/**
 * LogClassifier — 日誌分類器
 *
 * 使用策略模式封裝具體分類演算法，預設使用 RuleBasedStrategy。
 * 可在執行期間透過建構子注入替換策略（例如 MLClassifierStrategy）。
 *
 * 若分類過程中發生未預期例外，fallback 至 Normal（嚴重度 1），
 * 符合需求 2.8 的降級規格。
 *
 * 可選地注入 ReviewQueue，當分類信心分數 < 0.6 時自動加入待審清單（需求 2.6）。
 */

import { LogEvent, ClassifiedEvent, ReviewQueueItem } from '../types/index';
import { ClassifierStrategy } from './classifier-strategy';
import { RuleBasedStrategy } from './rule-based-strategy';
import { ReviewQueue } from './review-queue';

/**
 * 日誌分類器
 * 依注入的策略對 LogEvent 進行分類
 */
export class LogClassifier {
  private readonly strategy: ClassifierStrategy;
  private readonly reviewQueue: ReviewQueue | undefined;

  /**
   * @param strategy    分類策略，預設為 RuleBasedStrategy
   * @param reviewQueue 可選的待審查佇列；當信心分數 < 0.6 時自動加入
   */
  constructor(
    strategy: ClassifierStrategy = new RuleBasedStrategy(),
    reviewQueue?: ReviewQueue,
  ) {
    this.strategy = strategy;
    this.reviewQueue = reviewQueue;
  }

  /**
   * 分類單筆 LogEvent
   *
   * 若策略拋出例外（2.8 fallback 情境），回傳 Normal/confidence=1.0
   * 注意：呼叫端負責記錄錯誤日誌；此處僅負責 fallback 回傳值。
   *
   * 若有注入 ReviewQueue 且信心分數 < 0.6，自動將結果加入待審清單。
   *
   * @param event 已解析的 LogEvent
   * @returns ClassifiedEvent
   */
  async classify(event: LogEvent): Promise<ClassifiedEvent> {
    let result: ClassifiedEvent;
    try {
      result = await this.strategy.classify(event);
    } catch {
      // 需求 2.8：分類失敗時 fallback 為 Normal（嚴重度 1）
      // 呼叫端應記錄此失敗事件至系統錯誤日誌
      return {
        logEvent: event,
        classification: 'Normal',
        confidence: 1.0,
        requiresReview: false,
        energyUnit: 0,
      };
    }

    // 需求 2.6：若注入了 ReviewQueue 且信心分數 < 0.6，加入待審清單
    if (this.reviewQueue && result.requiresReview) {
      const queueItem: ReviewQueueItem = {
        logEvent: event,
        classification: result.classification,
        confidence: result.confidence,
        enqueuedAt: new Date(),
      };
      this.reviewQueue.enqueue(queueItem);
    }

    return result;
  }
}

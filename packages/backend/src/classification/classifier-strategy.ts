/**
 * ClassifierStrategy — 分類器策略介面
 *
 * 採用策略模式（Strategy Pattern），允許在執行期間切換分類演算法
 * （規則分類 RuleBasedStrategy 或 ML 分類 MLClassifierStrategy）。
 */

import { LogEvent, ClassifiedEvent } from '../types/index';

/**
 * 分類器策略介面
 * 所有具體分類策略均須實作此介面
 */
export interface ClassifierStrategy {
  /**
   * 將單筆 LogEvent 分類為 Normal、Anomaly 或 Attack
   * @param event 已解析並驗證的資安日誌事件
   * @returns Promise<ClassifiedEvent> 包含分類結果、信心分數、reviewFlag 與 energyUnit
   */
  classify(event: LogEvent): Promise<ClassifiedEvent>;
}

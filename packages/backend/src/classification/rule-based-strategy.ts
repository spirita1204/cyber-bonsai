/**
 * RuleBasedStrategy — 以 eventType 關鍵字為基礎的規則分類策略
 *
 * 依據事件類型字串中的關鍵字，將 LogEvent 分類為：
 * - Attack：包含已知攻擊手法關鍵字（SQL Injection、DDoS、BruteForce 等）
 * - Anomaly：包含異常行為關鍵字（anomaly、suspicious、port scan 等）
 * - Normal：不符合上述任何關鍵字
 *
 * confidence 固定為 1.0（確定性規則分類）
 * energyUnit 設為 0，由 Growth_Engine 在後續階段填充
 */

import { LogEvent, ClassifiedEvent, Classification } from '../types/index';
import { ClassifierStrategy } from './classifier-strategy';

// ============================================================
// 關鍵字規則表（全小寫，比對時統一轉小寫）
// ============================================================

/**
 * 攻擊類型關鍵字清單
 * 符合任一關鍵字 → Attack
 *
 * Note: 'rce' is matched as a whole word to avoid false positives
 * (e.g. "sou**rce**" in "port scan from external source").
 */
const ATTACK_KEYWORDS: readonly string[] = [
  'sql injection',
  'sqli',
  'ddos',
  'bruteforce',
  'brute force',
  'xss',
  'rce',
  'remote code execution',
  'buffer overflow',
  'privilege escalation',
  'ransomware',
  'malware',
];

/**
 * 異常行為關鍵字清單
 * 符合任一關鍵字 → Anomaly（僅在不符合 Attack 時）
 */
const ANOMALY_KEYWORDS: readonly string[] = [
  'anomaly',
  'unusual',
  'suspicious',
  'abnormal',
  'unauthorized',
  'port scan',
  'probe',
];

// ============================================================
// 規則比對輔助函式
// ============================================================

/**
 * 以不分大小寫方式，檢查字串是否包含清單中的任一關鍵字。
 * 對純字母縮寫關鍵字（如 'rce', 'xss'）使用單字邊界比對，
 * 避免誤符合較長單字中的片段（例如 "source" 包含 "rce"）。
 * @param text  要比對的字串
 * @param keywords 關鍵字清單（全小寫）
 */
function matchesAnyKeyword(text: string, keywords: readonly string[]): boolean {
  const lower = text.toLowerCase();
  return keywords.some((kw) => {
    // 純字母且長度 ≤ 4 的縮寫關鍵字，使用單字邊界確保精確比對
    if (/^[a-z]{2,4}$/.test(kw)) {
      return new RegExp(`\\b${kw}\\b`).test(lower);
    }
    return lower.includes(kw);
  });
}

/**
 * 依 eventType 字串決定分類結果
 * @param eventType 事件類型字串
 * @returns Classification ('Normal' | 'Anomaly' | 'Attack')
 */
function classifyByEventType(eventType: string): Classification {
  if (matchesAnyKeyword(eventType, ATTACK_KEYWORDS)) {
    return 'Attack';
  }
  if (matchesAnyKeyword(eventType, ANOMALY_KEYWORDS)) {
    return 'Anomaly';
  }
  return 'Normal';
}

// ============================================================
// RuleBasedStrategy 實作
// ============================================================

/**
 * 以事件類型關鍵字為基礎的確定性分類策略
 *
 * - confidence 固定為 1.0
 * - requiresReview = confidence < 0.6 → 永遠為 false
 * - energyUnit 設為 0（由 Growth_Engine 填充）
 */
export class RuleBasedStrategy implements ClassifierStrategy {
  async classify(event: LogEvent): Promise<ClassifiedEvent> {
    const classification = classifyByEventType(event.eventType);
    const confidence = 1.0;
    const requiresReview = confidence < 0.6; // false，因 confidence 恆為 1.0

    return {
      logEvent: event,
      classification,
      confidence,
      requiresReview,
      energyUnit: 0, // Growth_Engine 負責填充實際值
    };
  }
}

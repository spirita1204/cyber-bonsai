/**
 * JsonLogParser — 解析 JSON 格式的資安日誌
 *
 * 支援欄位別名：
 * - timestamp: "timestamp" | "ts" | "time" | "@timestamp"
 * - sourceIp:  "src_ip" | "source_ip" | "sourceIp" | "src"
 * - eventType: "event" | "event_type" | "eventType" | "type" | "action"
 * - severity:  "severity" | "level" | "sev" | "priority"
 */

import { NormalizedLog } from '../../types/index';

const TIMESTAMP_KEYS = ['timestamp', 'ts', 'time', '@timestamp'] as const;
const SOURCE_IP_KEYS = ['src_ip', 'source_ip', 'sourceIp', 'src'] as const;
const EVENT_TYPE_KEYS = ['event', 'event_type', 'eventType', 'type', 'action'] as const;
const SEVERITY_KEYS = ['severity', 'level', 'sev', 'priority'] as const;

const PARSER_TIMEOUT_MS = 490;

/**
 * 從物件中按候選鍵序找出第一個存在的值
 */
function extractField<T>(
  obj: Record<string, unknown>,
  keys: readonly string[],
): T | undefined {
  for (const key of keys) {
    if (Object.prototype.hasOwnProperty.call(obj, key) && obj[key] !== undefined) {
      return obj[key] as T;
    }
  }
  return undefined;
}

/**
 * 解析 severity 值：
 * - 數字直接使用
 * - 字串嘗試轉為數字
 * - 轉換失敗回傳 undefined
 * 最終 clamp 至 [1, 10] 並取整數
 */
function parseSeverity(raw: unknown): number | undefined {
  if (raw === null || raw === undefined) return undefined;
  const num = typeof raw === 'number' ? raw : Number(raw);
  if (!isFinite(num)) return undefined;
  return Math.min(10, Math.max(1, Math.round(num)));
}

/**
 * 解析 timestamp 值：接受 ISO 8601 字串或毫秒 Unix timestamp
 */
function parseTimestamp(raw: unknown): Date | undefined {
  if (raw === null || raw === undefined) return undefined;
  if (raw instanceof Date) return isNaN(raw.getTime()) ? undefined : raw;
  if (typeof raw === 'number') {
    const d = new Date(raw);
    return isNaN(d.getTime()) ? undefined : d;
  }
  if (typeof raw === 'string') {
    const d = new Date(raw);
    return isNaN(d.getTime()) ? undefined : d;
  }
  return undefined;
}

/**
 * 同步解析函式（供超時包裝使用）
 */
function parseSync(raw: string): NormalizedLog {
  let obj: Record<string, unknown>;
  try {
    const parsed = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
      return { rawPayload: raw };
    }
    obj = parsed as Record<string, unknown>;
  } catch {
    return { rawPayload: raw };
  }

  const rawTimestamp = extractField<unknown>(obj, TIMESTAMP_KEYS);
  const timestamp = parseTimestamp(rawTimestamp);

  const sourceIp = extractField<string>(obj, SOURCE_IP_KEYS);
  const eventType = extractField<string>(obj, EVENT_TYPE_KEYS);
  const rawSeverity = extractField<unknown>(obj, SEVERITY_KEYS);
  const severity = parseSeverity(rawSeverity);

  return {
    timestamp,
    sourceIp: typeof sourceIp === 'string' ? sourceIp : undefined,
    eventType: typeof eventType === 'string' ? eventType : undefined,
    severity,
    rawPayload: raw,
  };
}

/**
 * JsonLogParser
 * 解析 JSON 格式日誌，逾時或例外時回傳 { rawPayload: raw }
 */
export class JsonLogParser {
  /**
   * 解析原始 JSON 字串，回傳 NormalizedLog
   * 若解析超過 490ms 或發生例外，回傳 { rawPayload: raw }
   */
  async parse(raw: string): Promise<NormalizedLog> {
    return new Promise<NormalizedLog>((resolve) => {
      const timer = setTimeout(() => {
        resolve({ rawPayload: raw });
      }, PARSER_TIMEOUT_MS);

      try {
        const result = parseSync(raw);
        clearTimeout(timer);
        resolve(result);
      } catch {
        clearTimeout(timer);
        resolve({ rawPayload: raw });
      }
    });
  }
}

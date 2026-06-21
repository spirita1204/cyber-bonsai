/**
 * CefLogParser — 解析 CEF（Common Event Format）格式的資安日誌
 *
 * CEF 格式：
 *   CEF:Version|Device Vendor|Device Product|Device Version|Signature ID|Name|Severity|Extension
 *
 * 欄位映射：
 * - Name（第 6 個 pipe 欄位，index 5）→ eventType
 * - Severity（第 7 個 pipe 欄位，index 6，0–10）→ severity（clamp 至 [1, 10]）
 * - Extension 中 "src=" → sourceIp
 * - Extension 中 "rt=" 或 "start=" → timestamp
 */

import { NormalizedLog } from '../../types/index';

const PARSER_TIMEOUT_MS = 490;

/**
 * 解析 CEF extension 字串（key=value 對，空白分隔）
 * 注意：value 中若含空白，CEF 規範使用 \= 轉義等號；這裡採用簡單的貪心解析
 */
function parseExtension(ext: string): Map<string, string> {
  const result = new Map<string, string>();
  if (!ext || !ext.trim()) return result;

  // CEF extension 格式：key1=value1 key2=value2
  // value 中可能含空白，key 不含空白或等號
  // 使用正規表達式找出所有 key=value 對
  const keyValueRegex = /(\w+)=((?:[^=\\]|\\.)*?)(?=\s+\w+=|$)/g;
  let match: RegExpExecArray | null;

  while ((match = keyValueRegex.exec(ext)) !== null) {
    result.set(match[1], match[2].trim());
  }

  return result;
}

/**
 * 解析 timestamp：接受 Unix timestamp（毫秒）或 ISO 8601
 */
function parseTimestamp(raw: string): Date | undefined {
  if (!raw) return undefined;
  // 嘗試數字（Unix ms）
  const num = Number(raw);
  if (!isNaN(num) && isFinite(num)) {
    const d = new Date(num);
    return isNaN(d.getTime()) ? undefined : d;
  }
  // 嘗試 ISO 8601 或其他可解析格式
  const d = new Date(raw);
  return isNaN(d.getTime()) ? undefined : d;
}

/**
 * 同步解析 CEF 日誌
 */
function parseSync(raw: string): NormalizedLog {
  const trimmed = raw.trim();

  // 必須以 "CEF:" 開頭
  if (!trimmed.startsWith('CEF:')) {
    return { rawPayload: raw };
  }

  // 找出 "CEF:" 後面的版本號與 pipe 分隔的欄位
  // 格式：CEF:Version|f1|f2|f3|f4|Name|Severity|Extension
  const afterPrefix = trimmed.slice(4); // 去掉 "CEF:"

  // 切割 pipe（注意：Extension 欄位中可能有 pipe，所以只切前 7 個）
  const parts = afterPrefix.split('|');

  // 至少需要 8 個部分（Version + 7 個 pipe 欄位）
  if (parts.length < 7) {
    return { rawPayload: raw };
  }

  // parts[0] = Version
  // parts[1] = Device Vendor
  // parts[2] = Device Product
  // parts[3] = Device Version
  // parts[4] = Signature ID
  // parts[5] = Name → eventType
  // parts[6] = Severity
  // parts[7..] = Extension（可能被 split 切開，需重新合併）

  const name = parts[5]?.trim() ?? '';
  const severityRaw = parts[6]?.trim() ?? '';
  const extensionRaw = parts.slice(7).join('|').trim();

  // 解析 eventType
  const eventType = name || undefined;

  // 解析 severity（0–10 clamp 至 1–10）
  let severity: number | undefined;
  const severityNum = Number(severityRaw);
  if (!isNaN(severityNum) && isFinite(severityNum)) {
    severity = Math.min(10, Math.max(1, Math.round(severityNum)));
  }

  // 解析 Extension
  const extMap = parseExtension(extensionRaw);

  // sourceIp：從 Extension 中的 "src" 鍵取得
  const sourceIp = extMap.get('src');

  // timestamp：從 Extension 中的 "rt" 或 "start" 鍵取得
  const rtRaw = extMap.get('rt') ?? extMap.get('start');
  const timestamp = rtRaw ? parseTimestamp(rtRaw) : undefined;

  return {
    timestamp,
    sourceIp: sourceIp || undefined,
    eventType: eventType || undefined,
    severity,
    rawPayload: raw,
  };
}

/**
 * CefLogParser
 * 解析 CEF 格式日誌，逾時或例外時回傳 { rawPayload: raw }
 */
export class CefLogParser {
  /**
   * 解析原始 CEF 字串，回傳 NormalizedLog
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

/**
 * SyslogParser — 解析 RFC 5424 / BSD Syslog 格式的資安日誌
 *
 * RFC 5424 格式：
 *   <PRI>VERSION TIMESTAMP HOSTNAME APP-NAME PROCID MSGID STRUCTURED-DATA MSG
 *
 * BSD Syslog 格式：
 *   <PRI>TIMESTAMP HOSTNAME TAG: MESSAGE
 *
 * PRI = Facility * 8 + Severity（RFC 5424 severity 0–7）
 *
 * RFC 5424 Severity 映射（→ 系統 1–10）：
 *   0 (Emergency)    → 10
 *   1 (Alert)        → 9
 *   2 (Critical)     → 8
 *   3 (Error)        → 7
 *   4 (Warning)      → 6
 *   5 (Notice)       → 4
 *   6 (Informational)→ 2
 *   7 (Debug)        → 1
 *
 * APP-NAME 或 TAG → eventType
 * HOSTNAME → sourceIp（若不是 IP，設為原始字串讓 engine 層處理）
 */

import { NormalizedLog } from '../../types/index';

const PARSER_TIMEOUT_MS = 490;

/**
 * RFC 5424 severity 0–7 對應至系統 1–10 的映射表
 */
const SEVERITY_MAP: Record<number, number> = {
  0: 10, // Emergency
  1: 9,  // Alert
  2: 8,  // Critical
  3: 7,  // Error
  4: 6,  // Warning
  5: 4,  // Notice
  6: 2,  // Informational
  7: 1,  // Debug
};

/**
 * 從 PRI 值中解析 severity（RFC 5424 severity = PRI mod 8）
 * 映射至系統 1–10 整數
 */
function mapSeverityFromPri(pri: number): number {
  const syslogSev = pri % 8;
  return SEVERITY_MAP[syslogSev] ?? 1;
}

/**
 * 嘗試解析 RFC 5424 格式
 * <PRI>VERSION TIMESTAMP HOSTNAME APP-NAME PROCID MSGID STRUCTURED-DATA MSG
 */
function tryParseRfc5424(raw: string): NormalizedLog | null {
  // <PRI>VERSION TIMESTAMP HOSTNAME APP-NAME ...
  // PRI 為 <數字>，VERSION 為數字（通常為 1）
  const rfc5424Regex =
    /^<(\d{1,3})>(\d+)\s+(\S+)\s+(\S+)\s+(\S+)\s+(\S+)\s+(\S+)\s+(\S+)(?:\s+(.*))?$/;

  const match = rfc5424Regex.exec(raw.trim());
  if (!match) return null;

  const pri = parseInt(match[1], 10);
  // match[2] = VERSION
  const timestampStr = match[3];
  const hostname = match[4];
  const appName = match[5];
  // match[6] = PROCID, match[7] = MSGID, match[8] = STRUCTURED-DATA

  if (isNaN(pri)) return null;

  const severity = mapSeverityFromPri(pri);

  // 解析 timestamp（RFC 5424 使用 ISO 8601，例如 2024-01-15T10:30:00Z 或 "-"）
  let timestamp: Date | undefined;
  if (timestampStr && timestampStr !== '-') {
    const d = new Date(timestampStr);
    timestamp = isNaN(d.getTime()) ? undefined : d;
  }

  // APP-NAME 為 "-" 表示未知
  const eventType = appName && appName !== '-' ? appName : undefined;

  // HOSTNAME → sourceIp（保留原始值，含 IP 或 FQDN）
  const sourceIp = hostname && hostname !== '-' ? hostname : undefined;

  return {
    timestamp,
    sourceIp,
    eventType,
    severity,
    rawPayload: raw,
  };
}

/**
 * 嘗試解析 BSD Syslog 格式
 * <PRI>TIMESTAMP HOSTNAME TAG: MESSAGE
 *
 * BSD syslog timestamp 格式：Mmm DD HH:MM:SS（月份縮寫，無年份）
 * 例如：Jan 15 10:30:00
 */
function tryParseBsdSyslog(raw: string): NormalizedLog | null {
  // <PRI>Mmm DD HH:MM:SS HOSTNAME TAG: MESSAGE
  const bsdRegex =
    /^<(\d{1,3})>([A-Za-z]{3}\s+\d{1,2}\s+\d{2}:\d{2}:\d{2})\s+(\S+)\s+([^:\s]+)(?::?\s+(.*))?$/;

  const match = bsdRegex.exec(raw.trim());
  if (!match) return null;

  const pri = parseInt(match[1], 10);
  const timestampStr = match[2]; // 例如 "Jan 15 10:30:00"
  const hostname = match[3];
  const tag = match[4];

  if (isNaN(pri)) return null;

  const severity = mapSeverityFromPri(pri);

  // BSD syslog 時間戳記缺少年份，補上當前年份
  let timestamp: Date | undefined;
  if (timestampStr) {
    const currentYear = new Date().getFullYear();
    const d = new Date(`${timestampStr} ${currentYear}`);
    timestamp = isNaN(d.getTime()) ? undefined : d;
  }

  // TAG → eventType（去除尾端的 [pid] 或數字）
  const eventType = tag ? tag.replace(/\[\d+\]$/, '').trim() || undefined : undefined;

  // HOSTNAME → sourceIp
  const sourceIp = hostname && hostname !== '-' ? hostname : undefined;

  return {
    timestamp,
    sourceIp,
    eventType,
    severity,
    rawPayload: raw,
  };
}

/**
 * 嘗試解析只有 <PRI> 前綴的最精簡 syslog（僅含 PRI）
 * 有些設備可能輸出非標準格式
 */
function tryParseSimpleSyslog(raw: string): NormalizedLog | null {
  // 最後嘗試：以 <數字> 開頭即視為 syslog，盡量提取資訊
  const simpleRegex = /^<(\d{1,3})>(.*)$/s;
  const match = simpleRegex.exec(raw.trim());
  if (!match) return null;

  const pri = parseInt(match[1], 10);
  if (isNaN(pri)) return null;

  const severity = mapSeverityFromPri(pri);
  const remainder = match[2].trim();

  // 嘗試從剩餘字串中提取 HOSTNAME 和 TAG
  const parts = remainder.split(/\s+/);
  let sourceIp: string | undefined;
  let eventType: string | undefined;
  let timestamp: Date | undefined;

  if (parts.length >= 1) {
    // 第一個 token 可能是 timestamp，第二個是 hostname，第三個是 tag
    // 嘗試解析第一個 token 為時間
    const maybeDate = new Date(parts[0]);
    if (!isNaN(maybeDate.getTime())) {
      timestamp = maybeDate;
      sourceIp = parts[1];
      eventType = parts[2]?.replace(/[:\[\]]/g, '').trim() || undefined;
    } else {
      sourceIp = parts[0];
      eventType = parts[1]?.replace(/[:\[\]]/g, '').trim() || undefined;
    }
  }

  return {
    timestamp,
    sourceIp: sourceIp || undefined,
    eventType: eventType || undefined,
    severity,
    rawPayload: raw,
  };
}

/**
 * 同步解析 Syslog 日誌
 * 依序嘗試 RFC 5424 → BSD Syslog → 簡單 PRI-only 格式
 */
function parseSync(raw: string): NormalizedLog {
  if (!raw || !raw.trim().startsWith('<')) {
    return { rawPayload: raw };
  }

  return (
    tryParseRfc5424(raw) ??
    tryParseBsdSyslog(raw) ??
    tryParseSimpleSyslog(raw) ??
    { rawPayload: raw }
  );
}

/**
 * SyslogParser
 * 解析 RFC 5424 / BSD Syslog 格式日誌，逾時或例外時回傳 { rawPayload: raw }
 */
export class SyslogParser {
  /**
   * 解析原始 Syslog 字串，回傳 NormalizedLog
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

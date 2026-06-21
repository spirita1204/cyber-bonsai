/**
 * LogIngestionEngine — 資安日誌接收引擎
 *
 * 負責接收原始日誌字串，呼叫對應格式的 Parser，驗證必要欄位，
 * 並組裝成完整的 LogEvent（含 UUID 與 receivedAt）。
 *
 * 支援格式：JSON、CEF、Syslog
 *
 * 錯誤碼：
 *  - MISSING_FIELDS：格式有效但缺少必要欄位（timestamp、sourceIp、eventType、severity）
 *  - BATCH_OVERFLOW：批次提交超過 1000 筆
 *
 * 時間戳記修正：
 *  - 若 timestamp 無效（NaN、超出範圍 0~2147483647000 ms、無法解析），
 *    以 receivedAt 替代，並設置 timestampCorrected = true
 */

import { v4 as uuidv4 } from 'uuid';
import {
  LogEvent,
  IngestionError,
  BatchResult,
  LogFormat,
  NormalizedLog,
} from '../types/index';
import { JsonLogParser } from './parsers/json-log-parser';
import { CefLogParser } from './parsers/cef-log-parser';
import { SyslogParser } from './parsers/syslog-parser';

/**
 * Unix timestamp 有效範圍（毫秒）：0 ~ 2147483647000（2038 年 1 月 19 日前）
 */
const TIMESTAMP_MIN_MS = 0;
const TIMESTAMP_MAX_MS = 2147483647000;

/**
 * 判斷 Date 物件是否為有效的時間戳記
 * 有效條件：非 NaN，且換算成毫秒後在 [0, 2147483647000] 範圍內
 */
function isValidTimestamp(date: Date | undefined): date is Date {
  if (!date) return false;
  const ms = date.getTime();
  if (isNaN(ms)) return false;
  if (ms < TIMESTAMP_MIN_MS || ms > TIMESTAMP_MAX_MS) return false;
  return true;
}

/**
 * LogIngestionEngine
 *
 * 呼叫對應 Parser 解析原始日誌，驗證必要欄位，組裝 LogEvent。
 */
export class LogIngestionEngine {
  private readonly jsonParser = new JsonLogParser();
  private readonly cefParser = new CefLogParser();
  private readonly syslogParser = new SyslogParser();

  /**
   * 選擇對應格式的 Parser
   */
  private selectParser(format: LogFormat) {
    switch (format) {
      case 'json':
        return this.jsonParser;
      case 'cef':
        return this.cefParser;
      case 'syslog':
        return this.syslogParser;
    }
  }

  /**
   * 提交單筆日誌
   *
   * @param rawLog 原始日誌字串
   * @param format 日誌格式（'json' | 'cef' | 'syslog'）
   * @param bonsaiId 所屬 Bonsai ID（選填，預設使用 placeholder）
   * @returns LogEvent（成功）或 IngestionError（失敗）
   */
  async submitLog(
    rawLog: string,
    format: LogFormat,
    bonsaiId = 'unassigned',
  ): Promise<LogEvent | IngestionError> {
    const receivedAt = new Date();
    const parser = this.selectParser(format);
    const normalized: NormalizedLog = await parser.parse(rawLog);

    // 驗證必要欄位，收集所有缺失欄位名稱
    const missingFields: string[] = [];

    if (normalized.sourceIp === undefined || normalized.sourceIp === null || normalized.sourceIp === '') {
      missingFields.push('sourceIp');
    }
    if (normalized.eventType === undefined || normalized.eventType === null || normalized.eventType === '') {
      missingFields.push('eventType');
    }
    if (normalized.severity === undefined || normalized.severity === null) {
      missingFields.push('severity');
    }
    // timestamp 缺失時（undefined）也計入 missingFields
    const hasTimestampField = normalized.timestamp !== undefined;
    if (!hasTimestampField) {
      missingFields.push('timestamp');
    }

    if (missingFields.length > 0) {
      return {
        code: 'MISSING_FIELDS',
        message: `缺少必要欄位：${missingFields.join(', ')}`,
        missingFields,
      } satisfies IngestionError;
    }

    // 時間戳記有效性修正
    let timestamp: Date;
    let timestampCorrected = false;

    if (isValidTimestamp(normalized.timestamp)) {
      timestamp = normalized.timestamp;
    } else {
      // 無效時間戳記（NaN、超出範圍）：以 receivedAt 替代
      timestamp = receivedAt;
      timestampCorrected = true;
    }

    const logEvent: LogEvent = {
      id: uuidv4(),
      bonsaiId,
      timestamp,
      timestampCorrected,
      sourceIp: normalized.sourceIp!,
      eventType: normalized.eventType!,
      severity: normalized.severity!,
      rawPayload: normalized.rawPayload,
      receivedAt,
    };

    return logEvent;
  }

  /**
   * 批次提交日誌
   *
   * @param logs 日誌陣列，每筆含 raw（原始字串）與 format（格式）
   * @returns BatchResult（含 accepted 與 rejected）或 IngestionError（BATCH_OVERFLOW）
   */
  async submitBatch(
    logs: Array<{ raw: string; format: LogFormat; bonsaiId?: string }>,
  ): Promise<BatchResult | IngestionError> {
    if (logs.length > 1000) {
      return {
        code: 'BATCH_OVERFLOW',
        message: `批次提交數量（${logs.length}）超過上限 1000 筆`,
      } satisfies IngestionError;
    }

    const results = await Promise.all(
      logs.map((entry) => this.submitLog(entry.raw, entry.format, entry.bonsaiId)),
    );

    const accepted: LogEvent[] = [];
    const rejected: IngestionError[] = [];

    for (const result of results) {
      if ('id' in result) {
        accepted.push(result);
      } else {
        rejected.push(result);
      }
    }

    return { accepted, rejected } satisfies BatchResult;
  }
}

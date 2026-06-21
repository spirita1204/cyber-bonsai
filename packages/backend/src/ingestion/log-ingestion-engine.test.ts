/**
 * LogIngestionEngine 單元測試
 *
 * 測試範圍：
 *  - submitLog：各格式解析、必要欄位驗證、時間戳記修正
 *  - submitBatch：BATCH_OVERFLOW 限制、批次結果分類
 */

import { LogIngestionEngine } from './log-ingestion-engine';
import { LogEvent, IngestionError, BatchResult } from '../types/index';

// ── 輔助函式 ──────────────────────────────────────────────

function isLogEvent(result: LogEvent | IngestionError): result is LogEvent {
  return 'id' in result;
}

function isIngestionError(result: LogEvent | IngestionError | BatchResult): result is IngestionError {
  return 'code' in result;
}

function isBatchResult(result: BatchResult | IngestionError): result is BatchResult {
  return 'accepted' in result && 'rejected' in result;
}

// ── 測試 ──────────────────────────────────────────────────

describe('LogIngestionEngine', () => {
  let engine: LogIngestionEngine;

  beforeEach(() => {
    engine = new LogIngestionEngine();
  });

  // ── submitLog：JSON 格式 ──────────────────────────────

  describe('submitLog — JSON format', () => {
    test('有效 JSON 日誌應成功回傳 LogEvent，並含 UUID 和 receivedAt', async () => {
      const raw = JSON.stringify({
        timestamp: new Date('2024-01-15T10:30:00Z').getTime(),
        src_ip: '192.168.1.1',
        event_type: 'LOGIN',
        severity: 5,
      });

      const result = await engine.submitLog(raw, 'json');

      expect(isLogEvent(result)).toBe(true);
      const event = result as LogEvent;
      expect(event.id).toMatch(
        /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i,
      );
      expect(event.sourceIp).toBe('192.168.1.1');
      expect(event.eventType).toBe('LOGIN');
      expect(event.severity).toBe(5);
      expect(event.timestampCorrected).toBe(false);
      expect(event.receivedAt).toBeInstanceOf(Date);
      expect(event.rawPayload).toBe(raw);
    });

    test('JSON 日誌缺少 sourceIp 應回傳 MISSING_FIELDS 錯誤並列出缺失欄位', async () => {
      const raw = JSON.stringify({
        timestamp: new Date('2024-01-15T10:30:00Z').getTime(),
        event_type: 'LOGIN',
        severity: 3,
        // 缺少 src_ip / sourceIp 等
      });

      const result = await engine.submitLog(raw, 'json');

      expect(isIngestionError(result)).toBe(true);
      const err = result as IngestionError;
      expect(err.code).toBe('MISSING_FIELDS');
      expect(err.missingFields).toContain('sourceIp');
      expect(err.missingFields).not.toContain('eventType');
      expect(err.missingFields).not.toContain('severity');
      expect(err.missingFields).not.toContain('timestamp');
    });

    test('JSON 日誌缺少所有必要欄位應精確列出全部四個缺失欄位', async () => {
      const raw = JSON.stringify({ extra: 'data' });

      const result = await engine.submitLog(raw, 'json');

      expect(isIngestionError(result)).toBe(true);
      const err = result as IngestionError;
      expect(err.code).toBe('MISSING_FIELDS');
      expect(err.missingFields).toHaveLength(4);
      expect(err.missingFields).toEqual(
        expect.arrayContaining(['timestamp', 'sourceIp', 'eventType', 'severity']),
      );
    });

    test('JSON 日誌缺少 eventType 和 severity 應精確列出兩個缺失欄位', async () => {
      const raw = JSON.stringify({
        timestamp: new Date('2024-01-15T10:30:00Z').toISOString(),
        src_ip: '10.0.0.1',
        // 缺少 event_type, severity
      });

      const result = await engine.submitLog(raw, 'json');

      expect(isIngestionError(result)).toBe(true);
      const err = result as IngestionError;
      expect(err.code).toBe('MISSING_FIELDS');
      expect(err.missingFields).toHaveLength(2);
      expect(err.missingFields).toEqual(expect.arrayContaining(['eventType', 'severity']));
    });
  });

  // ── submitLog：時間戳記修正邏輯 ──────────────────────

  describe('submitLog — timestamp correction', () => {
    test('有效時間戳記（ISO 8601）不應被修正', async () => {
      const ts = '2024-06-01T00:00:00Z';
      const raw = JSON.stringify({
        timestamp: ts,
        src_ip: '1.2.3.4',
        event_type: 'TEST',
        severity: 1,
      });

      const result = await engine.submitLog(raw, 'json');

      expect(isLogEvent(result)).toBe(true);
      const event = result as LogEvent;
      expect(event.timestampCorrected).toBe(false);
      expect(event.timestamp.toISOString()).toBe(new Date(ts).toISOString());
    });

    test('超出範圍的 Unix timestamp（負值）應被修正，timestampCorrected = true，timestamp 等於 receivedAt', async () => {
      // 負數 ms 值：-1 ms（1970 年 1 月 1 日之前），超出有效範圍 [0, 2147483647000]
      const raw = JSON.stringify({
        timestamp: -1,
        src_ip: '1.2.3.4',
        event_type: 'TEST',
        severity: 1,
      });

      const before = new Date();
      const result = await engine.submitLog(raw, 'json');
      const after = new Date();

      expect(isLogEvent(result)).toBe(true);
      const event = result as LogEvent;
      expect(event.timestampCorrected).toBe(true);
      // timestamp 應等於 receivedAt
      expect(event.timestamp.getTime()).toBe(event.receivedAt.getTime());
      // receivedAt 應在測試執行區間內
      expect(event.receivedAt.getTime()).toBeGreaterThanOrEqual(before.getTime());
      expect(event.receivedAt.getTime()).toBeLessThanOrEqual(after.getTime());
    });

    test('超出範圍的 Unix timestamp（> 2147483647000 ms）應被修正', async () => {
      const outOfRangeMs = 2147483648000; // 超出上限 1 毫秒
      const raw = JSON.stringify({
        timestamp: outOfRangeMs,
        src_ip: '5.5.5.5',
        event_type: 'PROBE',
        severity: 2,
      });

      const result = await engine.submitLog(raw, 'json');

      expect(isLogEvent(result)).toBe(true);
      const event = result as LogEvent;
      expect(event.timestampCorrected).toBe(true);
      expect(event.timestamp.getTime()).toBe(event.receivedAt.getTime());
    });

    test('Unix timestamp = 0（合法邊界值）不應被修正', async () => {
      const raw = JSON.stringify({
        timestamp: 0,
        src_ip: '0.0.0.1',
        event_type: 'BOUNDARY',
        severity: 1,
      });

      const result = await engine.submitLog(raw, 'json');

      expect(isLogEvent(result)).toBe(true);
      const event = result as LogEvent;
      expect(event.timestampCorrected).toBe(false);
      expect(event.timestamp.getTime()).toBe(0);
    });

    test('Unix timestamp = 2147483647000（合法邊界值）不應被修正', async () => {
      const raw = JSON.stringify({
        timestamp: 2147483647000,
        src_ip: '9.9.9.9',
        event_type: 'BOUNDARY',
        severity: 1,
      });

      const result = await engine.submitLog(raw, 'json');

      expect(isLogEvent(result)).toBe(true);
      const event = result as LogEvent;
      expect(event.timestampCorrected).toBe(false);
      expect(event.timestamp.getTime()).toBe(2147483647000);
    });
  });

  // ── submitLog：CEF 格式 ───────────────────────────────

  describe('submitLog — CEF format', () => {
    test('有效 CEF 日誌應成功回傳 LogEvent', async () => {
      // CEF:Version|Vendor|Product|Version|SigID|Name|Severity|Extension
      const rt = new Date('2024-03-01T08:00:00Z').getTime();
      const raw = `CEF:0|TestVendor|TestProduct|1.0|100|SQL_INJECTION|8|src=10.10.10.10 rt=${rt}`;

      const result = await engine.submitLog(raw, 'cef');

      expect(isLogEvent(result)).toBe(true);
      const event = result as LogEvent;
      expect(event.sourceIp).toBe('10.10.10.10');
      expect(event.eventType).toBe('SQL_INJECTION');
      expect(event.severity).toBe(8);
      expect(event.timestampCorrected).toBe(false);
    });

    test('CEF 日誌缺少 src（sourceIp）應回傳 MISSING_FIELDS', async () => {
      const rt = new Date('2024-03-01T08:00:00Z').getTime();
      const raw = `CEF:0|TestVendor|TestProduct|1.0|100|DDoS|5|rt=${rt}`;

      const result = await engine.submitLog(raw, 'cef');

      expect(isIngestionError(result)).toBe(true);
      const err = result as IngestionError;
      expect(err.code).toBe('MISSING_FIELDS');
      expect(err.missingFields).toContain('sourceIp');
    });
  });

  // ── submitLog：Syslog 格式 ────────────────────────────

  describe('submitLog — syslog format', () => {
    test('有效 RFC 5424 syslog 應成功回傳 LogEvent', async () => {
      // <PRI>VERSION TIMESTAMP HOSTNAME APP-NAME PROCID MSGID STRUCTURED-DATA MSG
      const raw = '<34>1 2024-01-15T10:30:00Z 192.168.0.5 BRUTE_FORCE 1234 - - login failure detected';

      const result = await engine.submitLog(raw, 'syslog');

      expect(isLogEvent(result)).toBe(true);
      const event = result as LogEvent;
      expect(event.sourceIp).toBe('192.168.0.5');
      expect(event.eventType).toBe('BRUTE_FORCE');
      expect(event.severity).toBeGreaterThanOrEqual(1);
      expect(event.severity).toBeLessThanOrEqual(10);
    });
  });

  // ── submitLog：bonsaiId 參數 ──────────────────────────

  describe('submitLog — bonsaiId', () => {
    test('未傳入 bonsaiId 時應使用預設值 "unassigned"', async () => {
      const raw = JSON.stringify({
        timestamp: new Date('2024-01-15T10:30:00Z').getTime(),
        src_ip: '1.2.3.4',
        event_type: 'TEST',
        severity: 1,
      });

      const result = await engine.submitLog(raw, 'json');
      expect(isLogEvent(result)).toBe(true);
      expect((result as LogEvent).bonsaiId).toBe('unassigned');
    });

    test('傳入自訂 bonsaiId 應正確寫入 LogEvent', async () => {
      const raw = JSON.stringify({
        timestamp: new Date('2024-01-15T10:30:00Z').getTime(),
        src_ip: '1.2.3.4',
        event_type: 'TEST',
        severity: 1,
      });

      const result = await engine.submitLog(raw, 'json', 'my-bonsai-123');
      expect(isLogEvent(result)).toBe(true);
      expect((result as LogEvent).bonsaiId).toBe('my-bonsai-123');
    });
  });

  // ── submitLog：每次呼叫應產生唯一 UUID ───────────────

  describe('submitLog — UUID uniqueness', () => {
    test('連續提交兩筆相同日誌，各自應有唯一 id', async () => {
      const raw = JSON.stringify({
        timestamp: new Date('2024-01-15T10:30:00Z').getTime(),
        src_ip: '1.2.3.4',
        event_type: 'DUP',
        severity: 3,
      });

      const [r1, r2] = await Promise.all([
        engine.submitLog(raw, 'json'),
        engine.submitLog(raw, 'json'),
      ]);

      expect(isLogEvent(r1)).toBe(true);
      expect(isLogEvent(r2)).toBe(true);
      expect((r1 as LogEvent).id).not.toBe((r2 as LogEvent).id);
    });
  });

  // ── submitBatch：BATCH_OVERFLOW ───────────────────────

  describe('submitBatch — BATCH_OVERFLOW', () => {
    test('提交 1001 筆應回傳 BATCH_OVERFLOW 錯誤', async () => {
      const singleLog = JSON.stringify({
        timestamp: new Date('2024-01-15T10:30:00Z').getTime(),
        src_ip: '1.2.3.4',
        event_type: 'X',
        severity: 1,
      });
      const logs = Array.from({ length: 1001 }, () => ({ raw: singleLog, format: 'json' as const }));

      const result = await engine.submitBatch(logs);

      expect(isBatchResult(result)).toBe(false);
      expect(isIngestionError(result)).toBe(true);
      const err = result as IngestionError;
      expect(err.code).toBe('BATCH_OVERFLOW');
    });

    test('提交剛好 1000 筆不應回傳 BATCH_OVERFLOW', async () => {
      const singleLog = JSON.stringify({
        timestamp: new Date('2024-01-15T10:30:00Z').getTime(),
        src_ip: '1.2.3.4',
        event_type: 'X',
        severity: 1,
      });
      const logs = Array.from({ length: 1000 }, () => ({ raw: singleLog, format: 'json' as const }));

      const result = await engine.submitBatch(logs);

      expect(isBatchResult(result)).toBe(true);
      const batch = result as BatchResult;
      expect(batch.accepted).toHaveLength(1000);
      expect(batch.rejected).toHaveLength(0);
    });

    test('提交 0 筆應回傳空的 BatchResult', async () => {
      const result = await engine.submitBatch([]);

      expect(isBatchResult(result)).toBe(true);
      const batch = result as BatchResult;
      expect(batch.accepted).toHaveLength(0);
      expect(batch.rejected).toHaveLength(0);
    });
  });

  // ── submitBatch：混合有效與無效日誌 ──────────────────

  describe('submitBatch — mixed valid and invalid', () => {
    test('混合有效與缺少欄位的日誌，應正確分入 accepted 與 rejected', async () => {
      const validLog = JSON.stringify({
        timestamp: new Date('2024-01-15T10:30:00Z').getTime(),
        src_ip: '1.2.3.4',
        event_type: 'VALID',
        severity: 3,
      });
      const invalidLog = JSON.stringify({ note: 'no required fields' });

      const logs = [
        { raw: validLog, format: 'json' as const },
        { raw: invalidLog, format: 'json' as const },
        { raw: validLog, format: 'json' as const },
      ];

      const result = await engine.submitBatch(logs);

      expect(isBatchResult(result)).toBe(true);
      const batch = result as BatchResult;
      expect(batch.accepted).toHaveLength(2);
      expect(batch.rejected).toHaveLength(1);
      expect(batch.rejected[0].code).toBe('MISSING_FIELDS');
    });
  });

  // ── IngestionError 結構完整性 ─────────────────────────

  describe('IngestionError structure', () => {
    test('MISSING_FIELDS 錯誤應包含非空 message 和 missingFields 陣列', async () => {
      const raw = JSON.stringify({ dummy: true });
      const result = await engine.submitLog(raw, 'json');

      expect(isIngestionError(result)).toBe(true);
      const err = result as IngestionError;
      expect(err.message).toBeTruthy();
      expect(Array.isArray(err.missingFields)).toBe(true);
      expect(err.missingFields!.length).toBeGreaterThan(0);
    });

    test('BATCH_OVERFLOW 錯誤應含非空 message 且不含 missingFields', async () => {
      const logs = Array.from({ length: 1001 }, () => ({
        raw: '{}',
        format: 'json' as const,
      }));

      const result = await engine.submitBatch(logs);

      expect(isIngestionError(result)).toBe(true);
      const err = result as IngestionError;
      expect(err.code).toBe('BATCH_OVERFLOW');
      expect(err.message).toBeTruthy();
      expect(err.missingFields).toBeUndefined();
    });
  });
});

/**
 * Tests for NotificationSystem
 *
 * 涵蓋：
 * - 黃色警示閾值觸發（Req 6.1）
 * - 紅色警示閾值觸發（Req 6.2）
 * - 回升後重新觸發（re-crossing logic）
 * - Withering 30 分鐘重複通知（Req 6.5）
 * - 靜音功能（muteAlerts / unmuteAlerts / isMuted）（Req 6.6）
 * - 靜音期間不發送通知
 * - 警示歷史記錄（最多 100 筆 FIFO）
 * - sendWebhook stub
 * - getAlertHistory
 *
 * Requirements: 6.1, 6.2, 6.5, 6.6
 */

import { NotificationSystem, AlertPayload, LogEventSummary } from './notification-system';

// ============================================================
// Test helpers
// ============================================================

function makeTrigger(overrides?: Partial<LogEventSummary>): LogEventSummary {
  return {
    timestamp: new Date('2024-01-01T00:00:00Z'),
    sourceIp: '192.168.1.1',
    eventType: 'Attack',
    severity: 8,
    ...overrides,
  };
}

// ============================================================
// 1. 黃色警示觸發（Req 6.1）
// ============================================================

describe('checkThresholds — yellow alert (Req 6.1)', () => {
  test('fires yellow alert when vitality drops below 30', () => {
    const alerts: AlertPayload[] = [];
    const ns = new NotificationSystem((p) => alerts.push(p));

    ns.checkThresholds('b1', 29, makeTrigger());

    expect(alerts).toHaveLength(1);
    expect(alerts[0].level).toBe('yellow');
    expect(alerts[0].bonsaiId).toBe('b1');
    expect(alerts[0].vitality).toBe(29);
  });

  test('fires yellow alert exactly at vitality = 0', () => {
    const alerts: AlertPayload[] = [];
    const ns = new NotificationSystem((p) => alerts.push(p));

    ns.checkThresholds('b1', 0, makeTrigger());

    const yellowAlerts = alerts.filter((a) => a.level === 'yellow');
    expect(yellowAlerts.length).toBeGreaterThanOrEqual(1);
  });

  test('does NOT fire yellow alert when vitality = 30 (boundary)', () => {
    const alerts: AlertPayload[] = [];
    const ns = new NotificationSystem((p) => alerts.push(p));

    ns.checkThresholds('b1', 30);

    expect(alerts.filter((a) => a.level === 'yellow')).toHaveLength(0);
  });

  test('does NOT fire yellow alert twice without recovery', () => {
    const alerts: AlertPayload[] = [];
    const ns = new NotificationSystem((p) => alerts.push(p));

    ns.checkThresholds('b1', 25);
    ns.checkThresholds('b1', 20);
    ns.checkThresholds('b1', 15);

    expect(alerts.filter((a) => a.level === 'yellow')).toHaveLength(1);
  });

  test('re-fires yellow alert after vitality recovers to >= 30', () => {
    const alerts: AlertPayload[] = [];
    const ns = new NotificationSystem((p) => alerts.push(p));

    ns.checkThresholds('b1', 25); // first crossing → yellow fired
    ns.checkThresholds('b1', 30); // recovery → reset
    ns.checkThresholds('b1', 28); // second crossing → yellow fires again

    expect(alerts.filter((a) => a.level === 'yellow')).toHaveLength(2);
  });

  test('includes triggeringEvent in the yellow alert payload', () => {
    const alerts: AlertPayload[] = [];
    const ns = new NotificationSystem((p) => alerts.push(p));
    const event = makeTrigger({ eventType: 'SQL_INJECTION' });

    ns.checkThresholds('b1', 15, event);

    const yellow = alerts.find((a) => a.level === 'yellow');
    expect(yellow?.triggeringEvent).toBe(event);
  });
});

// ============================================================
// 2. 紅色警示觸發（Req 6.2）
// ============================================================

describe('checkThresholds — red alert (Req 6.2)', () => {
  test('fires red alert when vitality drops below 10', () => {
    const alerts: AlertPayload[] = [];
    const ns = new NotificationSystem((p) => alerts.push(p));

    ns.checkThresholds('b1', 9, makeTrigger());

    const redAlerts = alerts.filter((a) => a.level === 'red');
    expect(redAlerts).toHaveLength(1);
    expect(redAlerts[0].vitality).toBe(9);
  });

  test('does NOT fire red alert at vitality = 10 (boundary)', () => {
    const alerts: AlertPayload[] = [];
    const ns = new NotificationSystem((p) => alerts.push(p));

    ns.checkThresholds('b1', 10);

    expect(alerts.filter((a) => a.level === 'red')).toHaveLength(0);
  });

  test('does NOT fire red alert twice without recovery', () => {
    const alerts: AlertPayload[] = [];
    const ns = new NotificationSystem((p) => alerts.push(p));

    ns.checkThresholds('b1', 8);
    ns.checkThresholds('b1', 5);
    ns.checkThresholds('b1', 2);

    expect(alerts.filter((a) => a.level === 'red')).toHaveLength(1);
  });

  test('re-fires red alert after vitality recovers to >= 10', () => {
    const alerts: AlertPayload[] = [];
    const ns = new NotificationSystem((p) => alerts.push(p));

    ns.checkThresholds('b1', 5);  // first crossing → red fired
    ns.checkThresholds('b1', 10); // recovery (exact boundary) → reset redFired
    ns.checkThresholds('b1', 8);  // second crossing → red fires again

    expect(alerts.filter((a) => a.level === 'red')).toHaveLength(2);
  });

  test('fires both yellow and red when vitality drops directly below 10', () => {
    const alerts: AlertPayload[] = [];
    const ns = new NotificationSystem((p) => alerts.push(p));

    ns.checkThresholds('b1', 5);

    expect(alerts.filter((a) => a.level === 'yellow')).toHaveLength(1);
    expect(alerts.filter((a) => a.level === 'red')).toHaveLength(1);
  });

  test('independent state for different bonsaiIds', () => {
    const alerts: AlertPayload[] = [];
    const ns = new NotificationSystem((p) => alerts.push(p));

    ns.checkThresholds('bonsai-A', 25);
    ns.checkThresholds('bonsai-B', 25);

    const yellowA = alerts.filter((a) => a.level === 'yellow' && a.bonsaiId === 'bonsai-A');
    const yellowB = alerts.filter((a) => a.level === 'yellow' && a.bonsaiId === 'bonsai-B');
    expect(yellowA).toHaveLength(1);
    expect(yellowB).toHaveLength(1);
  });
});

// ============================================================
// 3. Withering 30 分鐘重複通知（Req 6.5）
// ============================================================

describe('checkThresholds — withering repeat notification (Req 6.5)', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.clearAllTimers();
    jest.useRealTimers();
  });

  test('fires withering repeat after 30 minutes when vitality < 30', () => {
    const alerts: AlertPayload[] = [];
    const ns = new NotificationSystem((p) => alerts.push(p));

    ns.checkThresholds('b1', 25);

    // 初始觸發黃色警示
    expect(alerts.filter((a) => a.level === 'yellow')).toHaveLength(1);

    // 推進 30 分鐘後應觸發 withering 重複通知
    jest.advanceTimersByTime(30 * 60 * 1000);

    expect(alerts.filter((a) => a.level === 'withering')).toHaveLength(1);
  });

  test('fires multiple withering repeats at 30-minute intervals', () => {
    const alerts: AlertPayload[] = [];
    const ns = new NotificationSystem((p) => alerts.push(p));

    ns.checkThresholds('b1', 5);

    // 推進 90 分鐘 → 3 次 withering 重複
    jest.advanceTimersByTime(3 * 30 * 60 * 1000);

    expect(alerts.filter((a) => a.level === 'withering')).toHaveLength(3);
  });

  test('stops withering repeat when vitality recovers to >= 30', () => {
    const alerts: AlertPayload[] = [];
    const ns = new NotificationSystem((p) => alerts.push(p));

    ns.checkThresholds('b1', 25);

    // 推進 30 分鐘 → 第 1 次 withering
    jest.advanceTimersByTime(30 * 60 * 1000);
    expect(alerts.filter((a) => a.level === 'withering')).toHaveLength(1);

    // 回升
    ns.checkThresholds('b1', 35);

    // 再推進 60 分鐘 → 不應再觸發
    jest.advanceTimersByTime(60 * 60 * 1000);
    expect(alerts.filter((a) => a.level === 'withering')).toHaveLength(1);
  });

  test('does not start duplicate withering timer on repeated low vitality calls', () => {
    const alerts: AlertPayload[] = [];
    const ns = new NotificationSystem((p) => alerts.push(p));

    // 多次呼叫 < 30，計時器只應建立一次
    ns.checkThresholds('b1', 25);
    ns.checkThresholds('b1', 20);
    ns.checkThresholds('b1', 15);

    jest.advanceTimersByTime(30 * 60 * 1000);

    // 應只觸發 1 次 withering（因為只建立一個 interval）
    expect(alerts.filter((a) => a.level === 'withering')).toHaveLength(1);
  });

  test('withering repeat records entry in alert history even when muted', () => {
    const alerts: AlertPayload[] = [];
    const ns = new NotificationSystem((p) => alerts.push(p));

    ns.checkThresholds('b1', 25);
    ns.muteAlerts('b1', 1); // 靜音 1 小時

    jest.advanceTimersByTime(30 * 60 * 1000);

    // 靜音期間 onAlert 不被呼叫
    expect(alerts.filter((a) => a.level === 'withering')).toHaveLength(0);

    // 但歷史記錄中應有該 withering 記錄
    const history = ns.getAlertHistory('b1');
    const witheringRecords = history.filter((r) => r.payload.level === 'withering');
    expect(witheringRecords).toHaveLength(1);
  });
});

// ============================================================
// 4. 靜音功能（Req 6.6）
// ============================================================

describe('muteAlerts / unmuteAlerts / isMuted (Req 6.6)', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.clearAllTimers();
    jest.useRealTimers();
  });

  test('isMuted returns false before any mute is set', () => {
    const ns = new NotificationSystem();
    expect(ns.isMuted('b1')).toBe(false);
  });

  test('isMuted returns true immediately after muting', () => {
    const ns = new NotificationSystem();
    ns.muteAlerts('b1', 1);
    expect(ns.isMuted('b1')).toBe(true);
  });

  test('isMuted returns false after mute duration expires (1 hour)', () => {
    const ns = new NotificationSystem();
    ns.muteAlerts('b1', 1);
    jest.advanceTimersByTime(1 * 60 * 60 * 1000 + 1);
    expect(ns.isMuted('b1')).toBe(false);
  });

  test('isMuted returns false after mute duration expires (4 hours)', () => {
    const ns = new NotificationSystem();
    ns.muteAlerts('b1', 4);
    jest.advanceTimersByTime(4 * 60 * 60 * 1000 + 1);
    expect(ns.isMuted('b1')).toBe(false);
  });

  test('isMuted returns false after mute duration expires (8 hours)', () => {
    const ns = new NotificationSystem();
    ns.muteAlerts('b1', 8);
    jest.advanceTimersByTime(8 * 60 * 60 * 1000 + 1);
    expect(ns.isMuted('b1')).toBe(false);
  });

  test('unmuteAlerts clears the mute immediately', () => {
    const ns = new NotificationSystem();
    ns.muteAlerts('b1', 8);
    ns.unmuteAlerts('b1');
    expect(ns.isMuted('b1')).toBe(false);
  });

  test('mute suppresses yellow alert', () => {
    const alerts: AlertPayload[] = [];
    const ns = new NotificationSystem((p) => alerts.push(p));

    ns.muteAlerts('b1', 1);
    ns.checkThresholds('b1', 25);

    expect(alerts).toHaveLength(0);
  });

  test('mute suppresses red alert', () => {
    const alerts: AlertPayload[] = [];
    const ns = new NotificationSystem((p) => alerts.push(p));

    ns.muteAlerts('b1', 1);
    ns.checkThresholds('b1', 5);

    expect(alerts).toHaveLength(0);
  });

  test('alerts fire again after mute expires', () => {
    const alerts: AlertPayload[] = [];
    const ns = new NotificationSystem((p) => alerts.push(p));

    ns.muteAlerts('b1', 1);
    ns.checkThresholds('b1', 25); // suppressed

    // Expire mute
    jest.advanceTimersByTime(1 * 60 * 60 * 1000 + 1);

    // Recovery and re-cross
    ns.checkThresholds('b1', 35); // reset yellowFired
    ns.checkThresholds('b1', 20); // now fires

    expect(alerts.filter((a) => a.level === 'yellow')).toHaveLength(1);
  });

  test('mute is independent per bonsaiId', () => {
    const alerts: AlertPayload[] = [];
    const ns = new NotificationSystem((p) => alerts.push(p));

    ns.muteAlerts('bonsai-A', 1); // only A is muted

    ns.checkThresholds('bonsai-A', 25); // suppressed
    ns.checkThresholds('bonsai-B', 25); // should fire

    expect(alerts.filter((a) => a.bonsaiId === 'bonsai-A')).toHaveLength(0);
    expect(alerts.filter((a) => a.bonsaiId === 'bonsai-B')).toHaveLength(1);
  });
});

// ============================================================
// 5. 警示歷史記錄（Req 6.4）
// ============================================================

describe('getAlertHistory', () => {
  test('returns empty array for unknown bonsaiId', () => {
    const ns = new NotificationSystem();
    expect(ns.getAlertHistory('nonexistent')).toEqual([]);
  });

  test('records alerts in history (including muted)', () => {
    const ns = new NotificationSystem();
    ns.muteAlerts('b1', 1); // muted — history still recorded
    ns.checkThresholds('b1', 25);

    const history = ns.getAlertHistory('b1');
    expect(history.length).toBeGreaterThan(0);
  });

  test('FIFO eviction: history stays at max 100 records', () => {
    const ns = new NotificationSystem();

    // Generate > 100 records by crossing / recovering many times
    for (let i = 0; i < 60; i++) {
      ns.checkThresholds('b1', 5);  // fires yellow + red (2 records)
      ns.checkThresholds('b1', 50); // recovery — resets flags
    }

    const history = ns.getAlertHistory('b1');
    expect(history.length).toBeLessThanOrEqual(100);
  });

  test('oldest records are evicted first when limit exceeded', () => {
    const ns = new NotificationSystem();

    // Fire many yellow alerts by crossing the threshold repeatedly
    let firstId: string | undefined;
    for (let i = 0; i < 60; i++) {
      ns.checkThresholds('b1', 5);  // fires yellow + red
      if (i === 0) {
        firstId = ns.getAlertHistory('b1')[0]?.id;
      }
      ns.checkThresholds('b1', 50); // recovery
    }

    const history = ns.getAlertHistory('b1');
    // The very first record should have been evicted
    expect(history.find((r) => r.id === firstId)).toBeUndefined();
  });

  test('returned history is a copy (mutations do not affect internal state)', () => {
    const ns = new NotificationSystem();
    ns.checkThresholds('b1', 25);

    const history = ns.getAlertHistory('b1');
    const originalLength = history.length;
    history.push({} as never); // mutate copy

    expect(ns.getAlertHistory('b1')).toHaveLength(originalLength);
  });

  test('alert records have correct shape', () => {
    const ns = new NotificationSystem();
    ns.checkThresholds('b1', 25, makeTrigger());

    const history = ns.getAlertHistory('b1');
    const record = history[0];

    expect(record).toHaveProperty('id');
    expect(record).toHaveProperty('payload');
    expect(record).toHaveProperty('webhookStatus', 'pending');
    expect(record).toHaveProperty('retryCount', 0);
    expect(record).toHaveProperty('createdAt');
    expect(record.payload.level).toBe('yellow');
    expect(record.payload.bonsaiId).toBe('b1');
  });
});

// ============================================================
// 6. sendWebhook stub
// ============================================================

describe('sendWebhook (stub)', () => {
  test('resolves without error', async () => {
    const ns = new NotificationSystem();
    const payload: AlertPayload = {
      level: 'yellow',
      bonsaiId: 'b1',
      vitality: 25,
      timestamp: new Date(),
    };
    await expect(ns.sendWebhook(payload)).resolves.toBeUndefined();
  });
});

// ============================================================
// 7. 無 onAlert 回呼時不拋出錯誤
// ============================================================

describe('NotificationSystem without onAlert callback', () => {
  test('does not throw when no callback is provided', () => {
    const ns = new NotificationSystem(); // no callback
    expect(() => ns.checkThresholds('b1', 5)).not.toThrow();
  });

  test('still records history without callback', () => {
    const ns = new NotificationSystem();
    ns.checkThresholds('b1', 5);
    expect(ns.getAlertHistory('b1').length).toBeGreaterThan(0);
  });
});

// ============================================================
// 8. 邊界條件
// ============================================================

describe('boundary conditions', () => {
  test('vitality exactly 29 triggers yellow alert', () => {
    const alerts: AlertPayload[] = [];
    const ns = new NotificationSystem((p) => alerts.push(p));
    ns.checkThresholds('b1', 29);
    expect(alerts.filter((a) => a.level === 'yellow')).toHaveLength(1);
  });

  test('vitality exactly 9 triggers both yellow and red alerts', () => {
    const alerts: AlertPayload[] = [];
    const ns = new NotificationSystem((p) => alerts.push(p));
    ns.checkThresholds('b1', 9);
    expect(alerts.filter((a) => a.level === 'yellow')).toHaveLength(1);
    expect(alerts.filter((a) => a.level === 'red')).toHaveLength(1);
  });

  test('red alert recovery at exactly vitality = 10 resets redFired', () => {
    const alerts: AlertPayload[] = [];
    const ns = new NotificationSystem((p) => alerts.push(p));

    ns.checkThresholds('b1', 5);  // red fired
    ns.checkThresholds('b1', 10); // exact recovery boundary
    ns.checkThresholds('b1', 8);  // should fire red again

    expect(alerts.filter((a) => a.level === 'red')).toHaveLength(2);
  });

  test('yellow alert recovery at exactly vitality = 30 resets yellowFired', () => {
    const alerts: AlertPayload[] = [];
    const ns = new NotificationSystem((p) => alerts.push(p));

    ns.checkThresholds('b1', 25); // yellow fired
    ns.checkThresholds('b1', 30); // exact recovery boundary
    ns.checkThresholds('b1', 25); // should fire yellow again

    expect(alerts.filter((a) => a.level === 'yellow')).toHaveLength(2);
  });
});

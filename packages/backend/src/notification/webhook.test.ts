/**
 * Tests for NotificationSystem — Webhook send & retry mechanism
 *
 * Covers:
 * - sendWebhook sends POST with correct body (mock fetch)
 * - 2xx response → webhookStatus = 'sent'
 * - Non-2xx response → retries 3 times, then webhookStatus = 'failed', retryCount = 3
 * - Timeout (AbortError) → retries 3 times, then webhookStatus = 'failed', retryCount = 3
 * - getWebhookUrl() returns configured URL
 * - findAlertRecord() locates record across all bonsais
 * - Constructor: options object form (webhookUrl + onAlert)
 * - Constructor: legacy callback-only form (backward-compatible)
 * - No-op when webhookUrl is not configured
 *
 * Requirements: 6.3, 6.4, 6.7
 */

import { NotificationSystem, AlertPayload } from './notification-system';

// ============================================================
// Helpers
// ============================================================

const WEBHOOK_URL = 'https://example.com/webhook';

function makePayload(overrides?: Partial<AlertPayload>): AlertPayload {
  return {
    level: 'yellow',
    bonsaiId: 'bonsai-1',
    vitality: 25,
    triggeringEvent: {
      timestamp: new Date('2024-01-01T00:00:00Z'),
      sourceIp: '10.0.0.1',
      eventType: 'PortScan',
      severity: 5,
    },
    timestamp: new Date('2024-01-01T00:00:01Z'),
    ...overrides,
  };
}

/** Build a mock Response with the given status code. */
function mockResponse(status: number): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: new Headers(),
  } as unknown as Response;
}

// ============================================================
// 1. Constructor & configuration
// ============================================================

describe('NotificationSystem — constructor & configuration', () => {
  afterEach(() => {
    delete process.env['WEBHOOK_URL'];
  });

  test('options object: webhookUrl is stored and returned by getWebhookUrl()', () => {
    const ns = new NotificationSystem({ webhookUrl: WEBHOOK_URL });
    expect(ns.getWebhookUrl()).toBe(WEBHOOK_URL);
  });

  test('legacy callback: getWebhookUrl() returns undefined when no URL configured', () => {
    const ns = new NotificationSystem(() => {});
    expect(ns.getWebhookUrl()).toBeUndefined();
  });

  test('falls back to WEBHOOK_URL env var when no options given', () => {
    process.env['WEBHOOK_URL'] = 'https://env.example.com/hook';
    const ns = new NotificationSystem();
    expect(ns.getWebhookUrl()).toBe('https://env.example.com/hook');
  });

  test('options object: onAlert callback fires on threshold crossing', () => {
    const alerts: AlertPayload[] = [];
    const ns = new NotificationSystem({
      onAlert: (p) => alerts.push(p),
      webhookUrl: WEBHOOK_URL,
    });
    ns.checkThresholds('b1', 25);
    expect(alerts).toHaveLength(1);
    expect(alerts[0]!.level).toBe('yellow');
  });
});

// ============================================================
// 2. sendWebhook — POST body & headers
// ============================================================

describe('sendWebhook — HTTP POST body and headers (Req 6.3)', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.clearAllTimers();
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  test('sends POST to webhookUrl with JSON body containing required fields', async () => {
    const fetchSpy = jest
      .spyOn(global, 'fetch')
      .mockResolvedValue(mockResponse(200));

    const ns = new NotificationSystem({ webhookUrl: WEBHOOK_URL });
    const payload = makePayload();
    await ns.sendWebhook(payload);

    expect(fetchSpy).toHaveBeenCalledTimes(1);

    const [url, init] = fetchSpy.mock.calls[0]!;
    expect(url).toBe(WEBHOOK_URL);
    expect((init as RequestInit).method).toBe('POST');
    expect((init as RequestInit).headers).toEqual(
      expect.objectContaining({ 'Content-Type': 'application/json' }),
    );

    const body = JSON.parse((init as RequestInit).body as string);
    expect(body).toMatchObject({
      level: payload.level,
      bonsaiId: payload.bonsaiId,
      vitality: payload.vitality,
    });
    expect(body).toHaveProperty('triggeringEvent');
    expect(body).toHaveProperty('timestamp');
  });

  test('does not call fetch when no webhookUrl is configured', async () => {
    const fetchSpy = jest.spyOn(global, 'fetch').mockResolvedValue(mockResponse(200));

    const ns = new NotificationSystem(); // no webhook URL
    delete process.env['WEBHOOK_URL'];
    await ns.sendWebhook(makePayload());

    expect(fetchSpy).not.toHaveBeenCalled();
  });
});

// ============================================================
// 3. 2xx response → webhookStatus = 'sent'
// ============================================================

describe('sendWebhook — 2xx response sets webhookStatus = sent (Req 6.3)', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.clearAllTimers();
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  test('sets webhookStatus = sent on 200 response', async () => {
    jest.spyOn(global, 'fetch').mockResolvedValue(mockResponse(200));

    const ns = new NotificationSystem({ webhookUrl: WEBHOOK_URL });
    // Fire an alert to create an AlertRecord
    ns.checkThresholds('b1', 25);
    const history = ns.getAlertHistory('b1');
    const record = history[history.length - 1]!;
    expect(record.webhookStatus).toBe('pending');

    await ns.sendWebhook(record.payload);

    // Record is mutated in-place
    expect(record.webhookStatus).toBe('sent');
    expect(record.retryCount).toBe(0);
  });

  test('sets webhookStatus = sent on 201 response', async () => {
    jest.spyOn(global, 'fetch').mockResolvedValue(mockResponse(201));

    const ns = new NotificationSystem({ webhookUrl: WEBHOOK_URL });
    ns.checkThresholds('b1', 25);
    const record = ns.getAlertHistory('b1')[0]!;

    await ns.sendWebhook(record.payload);

    expect(record.webhookStatus).toBe('sent');
  });

  test('fetch is called exactly once on success', async () => {
    const fetchSpy = jest.spyOn(global, 'fetch').mockResolvedValue(mockResponse(200));

    const ns = new NotificationSystem({ webhookUrl: WEBHOOK_URL });
    await ns.sendWebhook(makePayload());

    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });
});

// ============================================================
// 4. Non-2xx response → retry 3 times → webhookStatus = 'failed'
// ============================================================

describe('sendWebhook — non-2xx retries 3 times then fails (Req 6.7)', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.clearAllTimers();
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  test('retries 3 times (total 3 attempts) on 500 response, sets failed + retryCount=3', async () => {
    const fetchSpy = jest.spyOn(global, 'fetch').mockResolvedValue(mockResponse(500));

    const ns = new NotificationSystem({ webhookUrl: WEBHOOK_URL });
    ns.checkThresholds('b1', 25);
    const record = ns.getAlertHistory('b1')[0]!;

    // Start the webhook send (will be pending retries)
    const sendPromise = ns.sendWebhook(record.payload);

    // Advance time by 30s twice to trigger the two scheduled retries
    // (attempt 0 runs immediately, retries at +30s and +60s)
    await jest.advanceTimersByTimeAsync(30_000);
    await jest.advanceTimersByTimeAsync(30_000);

    await sendPromise;

    expect(fetchSpy).toHaveBeenCalledTimes(3);
    expect(record.webhookStatus).toBe('failed');
    expect(record.retryCount).toBe(3);
  });

  test('retries 3 times on 404 response', async () => {
    const fetchSpy = jest.spyOn(global, 'fetch').mockResolvedValue(mockResponse(404));

    const ns = new NotificationSystem({ webhookUrl: WEBHOOK_URL });
    ns.checkThresholds('b1', 5);
    const record = ns.getAlertHistory('b1')[0]!; // yellow alert

    const sendPromise = ns.sendWebhook(record.payload);
    await jest.advanceTimersByTimeAsync(30_000);
    await jest.advanceTimersByTimeAsync(30_000);
    await sendPromise;

    expect(fetchSpy).toHaveBeenCalledTimes(3);
    expect(record.webhookStatus).toBe('failed');
    expect(record.retryCount).toBe(3);
  });

  test('succeeds on second attempt (2xx after one failure)', async () => {
    const fetchSpy = jest
      .spyOn(global, 'fetch')
      .mockResolvedValueOnce(mockResponse(503))
      .mockResolvedValueOnce(mockResponse(200));

    const ns = new NotificationSystem({ webhookUrl: WEBHOOK_URL });
    ns.checkThresholds('b1', 25);
    const record = ns.getAlertHistory('b1')[0]!;

    const sendPromise = ns.sendWebhook(record.payload);

    // Advance 30s to trigger first retry (which succeeds)
    await jest.advanceTimersByTimeAsync(30_000);
    await sendPromise;

    expect(fetchSpy).toHaveBeenCalledTimes(2);
    expect(record.webhookStatus).toBe('sent');
  });
});

// ============================================================
// 5. Timeout (AbortError) → retry 3 times → webhookStatus = 'failed'
// ============================================================

describe('sendWebhook — timeout/AbortError retries 3 times then fails (Req 6.7)', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.clearAllTimers();
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  test('AbortError counts as failure; retries 3 times and sets failed', async () => {
    // Simulate a network error (like abort/timeout) — use a plain Error with name 'AbortError'
    // since DOMException is not available in the Node/ES2020 lib config
    const abortError = Object.assign(new Error('The operation was aborted'), { name: 'AbortError' });
    const fetchSpy = jest.spyOn(global, 'fetch').mockRejectedValue(abortError);

    const ns = new NotificationSystem({ webhookUrl: WEBHOOK_URL });
    ns.checkThresholds('b1', 25);
    const record = ns.getAlertHistory('b1')[0]!;

    const sendPromise = ns.sendWebhook(record.payload);
    await jest.advanceTimersByTimeAsync(30_000);
    await jest.advanceTimersByTimeAsync(30_000);
    await sendPromise;

    expect(fetchSpy).toHaveBeenCalledTimes(3);
    expect(record.webhookStatus).toBe('failed');
    expect(record.retryCount).toBe(3);
  });

  test('generic network error (TypeError) also retries and sets failed', async () => {
    const fetchSpy = jest
      .spyOn(global, 'fetch')
      .mockRejectedValue(new TypeError('Failed to fetch'));

    const ns = new NotificationSystem({ webhookUrl: WEBHOOK_URL });
    ns.checkThresholds('b1', 25);
    const record = ns.getAlertHistory('b1')[0]!;

    const sendPromise = ns.sendWebhook(record.payload);
    await jest.advanceTimersByTimeAsync(30_000);
    await jest.advanceTimersByTimeAsync(30_000);
    await sendPromise;

    expect(fetchSpy).toHaveBeenCalledTimes(3);
    expect(record.webhookStatus).toBe('failed');
    expect(record.retryCount).toBe(3);
  });
});

// ============================================================
// 6. findAlertRecord helper
// ============================================================

describe('findAlertRecord', () => {
  test('returns undefined for unknown ID', () => {
    const ns = new NotificationSystem({ webhookUrl: WEBHOOK_URL });
    expect(ns.findAlertRecord('non-existent-id')).toBeUndefined();
  });

  test('finds record by ID across bonsais', () => {
    const ns = new NotificationSystem({ webhookUrl: WEBHOOK_URL });
    ns.checkThresholds('bonsai-A', 25);
    ns.checkThresholds('bonsai-B', 25);

    const historyA = ns.getAlertHistory('bonsai-A');
    const targetId = historyA[0]!.id;

    const found = ns.findAlertRecord(targetId);
    expect(found).toBeDefined();
    expect(found!.id).toBe(targetId);
  });
});

// ============================================================
// 7. getAlertHistory integrates with webhook status updates
// ============================================================

describe('getAlertHistory — reflects webhook status updates (Req 6.4)', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.clearAllTimers();
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  test('alert history record reflects sent status after successful webhook', async () => {
    jest.spyOn(global, 'fetch').mockResolvedValue(mockResponse(200));

    const ns = new NotificationSystem({ webhookUrl: WEBHOOK_URL });
    ns.checkThresholds('b1', 25);

    const history = ns.getAlertHistory('b1');
    expect(history[0]!.webhookStatus).toBe('pending');

    await ns.sendWebhook(history[0]!.payload);

    // History is a copy but the underlying record was mutated
    const updatedHistory = ns.getAlertHistory('b1');
    expect(updatedHistory[0]!.webhookStatus).toBe('sent');
  });

  test('alert history record reflects failed status after all retries exhausted', async () => {
    jest.spyOn(global, 'fetch').mockResolvedValue(mockResponse(500));

    const ns = new NotificationSystem({ webhookUrl: WEBHOOK_URL });
    ns.checkThresholds('b1', 25);
    const record = ns.getAlertHistory('b1')[0]!;

    const sendPromise = ns.sendWebhook(record.payload);
    await jest.advanceTimersByTimeAsync(30_000);
    await jest.advanceTimersByTimeAsync(30_000);
    await sendPromise;

    const updatedHistory = ns.getAlertHistory('b1');
    expect(updatedHistory[0]!.webhookStatus).toBe('failed');
    expect(updatedHistory[0]!.retryCount).toBe(3);
  });
});

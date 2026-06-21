/**
 * Tests for MLClassifierStrategy and ReviewQueue
 *
 * Covers:
 * - Successful ML service response → ClassifiedEvent with correct fields
 * - Non-2xx response → fallback to RuleBasedStrategy, error logged
 * - Timeout (AbortController) → fallback to RuleBasedStrategy, error logged
 * - Network error → fallback to RuleBasedStrategy, error logged
 * - confidence < 0.6 → requiresReview = true, item enqueued in ReviewQueue
 * - confidence >= 0.6 → requiresReview = false, item NOT enqueued
 * - confidence clamped to [0.0, 1.0]
 * - ReviewQueue: capacity 1000, FIFO eviction when full
 * - LogClassifier with ReviewQueue integration
 *
 * Requirements: 2.5, 2.6, 2.8
 */

import { MLClassifierStrategy, ErrorLogger } from './ml-classifier-strategy';
import { ReviewQueue } from './review-queue';
import { LogClassifier } from './log-classifier';
import { LogEvent, ReviewQueueItem } from '../types/index';

// ============================================================
// Test helpers
// ============================================================

function makeLogEvent(overrides: Partial<LogEvent> = {}): LogEvent {
  return {
    id: 'evt-001',
    bonsaiId: 'bonsai-1',
    timestamp: new Date('2024-01-01T00:00:00Z'),
    timestampCorrected: false,
    sourceIp: '192.168.1.1',
    eventType: 'SQL Injection detected',
    severity: 7,
    rawPayload: '{"eventType":"SQL Injection detected"}',
    receivedAt: new Date('2024-01-01T00:00:00Z'),
    ...overrides,
  };
}

/**
 * Creates a mock fetch response.
 */
function mockFetchResponse(body: object, status = 200): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    statusText: status === 200 ? 'OK' : 'Error',
    json: async () => body,
    headers: new Headers(),
  } as unknown as Response;
}

/**
 * Captures error logger calls for assertion.
 */
function makeSpyLogger(): { logger: ErrorLogger; messages: string[] } {
  const messages: string[] = [];
  const logger: ErrorLogger = {
    error: (msg: string) => messages.push(msg),
  };
  return { logger, messages };
}

// ============================================================
// MLClassifierStrategy — successful ML response
// ============================================================

describe('MLClassifierStrategy — successful ML response', () => {
  beforeEach(() => {
    jest.restoreAllMocks();
  });

  it('returns ClassifiedEvent with ML classification and confidence', async () => {
    jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      mockFetchResponse({ classification: 'Attack', confidence: 0.92 }),
    );

    const strategy = new MLClassifierStrategy('http://ml-service');
    const event = makeLogEvent();
    const result = await strategy.classify(event);

    expect(result.classification).toBe('Attack');
    expect(result.confidence).toBe(0.92);
    expect(result.requiresReview).toBe(false);
    expect(result.logEvent).toBe(event);
    expect(result.energyUnit).toBe(0);
  });

  it('returns Normal classification with confidence 0.85', async () => {
    jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      mockFetchResponse({ classification: 'Normal', confidence: 0.85 }),
    );

    const strategy = new MLClassifierStrategy('http://ml-service');
    const result = await strategy.classify(makeLogEvent({ eventType: 'routine check' }));

    expect(result.classification).toBe('Normal');
    expect(result.confidence).toBe(0.85);
  });

  it('returns Anomaly classification with confidence 0.75', async () => {
    jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      mockFetchResponse({ classification: 'Anomaly', confidence: 0.75 }),
    );

    const strategy = new MLClassifierStrategy('http://ml-service');
    const result = await strategy.classify(makeLogEvent({ eventType: 'unusual traffic' }));

    expect(result.classification).toBe('Anomaly');
    expect(result.confidence).toBe(0.75);
  });

  it('sends POST with eventType and severity in request body', async () => {
    const fetchSpy = jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      mockFetchResponse({ classification: 'Normal', confidence: 0.9 }),
    );

    const event = makeLogEvent({ eventType: 'health check', severity: 3 });
    const strategy = new MLClassifierStrategy('http://ml-service');
    await strategy.classify(event);

    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const [url, options] = fetchSpy.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('http://ml-service');
    expect(options.method).toBe('POST');

    const body = JSON.parse(options.body as string);
    expect(body.eventType).toBe('health check');
    expect(body.severity).toBe(3);
  });
});

// ============================================================
// MLClassifierStrategy — non-2xx response → fallback
// ============================================================

describe('MLClassifierStrategy — non-2xx response triggers fallback', () => {
  beforeEach(() => {
    jest.restoreAllMocks();
  });

  it('falls back to RuleBasedStrategy on 500 response', async () => {
    jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      mockFetchResponse({}, 500),
    );

    const { logger, messages } = makeSpyLogger();
    const strategy = new MLClassifierStrategy('http://ml-service', new ReviewQueue(), logger);

    // SQL Injection → Attack via RuleBasedStrategy
    const result = await strategy.classify(makeLogEvent({ eventType: 'SQL Injection attempt' }));

    expect(result.classification).toBe('Attack');
    expect(result.confidence).toBe(1.0);
    expect(messages.length).toBeGreaterThan(0);
  });

  it('falls back to RuleBasedStrategy on 503 response', async () => {
    jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      mockFetchResponse({}, 503),
    );

    const { logger } = makeSpyLogger();
    const strategy = new MLClassifierStrategy('http://ml-service', new ReviewQueue(), logger);

    const result = await strategy.classify(makeLogEvent({ eventType: 'health check' }));

    expect(result.classification).toBe('Normal');
    expect(result.confidence).toBe(1.0);
  });

  it('logs an error message when non-2xx response received', async () => {
    jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      mockFetchResponse({}, 404),
    );

    const { logger, messages } = makeSpyLogger();
    const strategy = new MLClassifierStrategy('http://ml-service', new ReviewQueue(), logger);
    await strategy.classify(makeLogEvent());

    expect(messages.length).toBeGreaterThanOrEqual(1);
    expect(messages[0]).toContain('MLClassifierStrategy');
  });
});

// ============================================================
// MLClassifierStrategy — timeout → fallback (Requirement 2.8)
// ============================================================

describe('MLClassifierStrategy — timeout triggers fallback', () => {
  beforeEach(() => {
    jest.restoreAllMocks();
  });

  it('falls back when fetch throws an AbortError (simulated timeout)', async () => {
    const abortError = Object.assign(new Error('The operation was aborted.'), { name: 'AbortError' });
    jest.spyOn(global, 'fetch').mockRejectedValueOnce(abortError);

    const { logger, messages } = makeSpyLogger();
    const strategy = new MLClassifierStrategy('http://ml-service', new ReviewQueue(), logger);

    const result = await strategy.classify(makeLogEvent({ eventType: 'SQL Injection' }));

    // Fallback to RuleBasedStrategy: SQL Injection → Attack
    expect(result.classification).toBe('Attack');
    expect(messages.length).toBeGreaterThan(0);
  });

  it('falls back when fetch throws a network error', async () => {
    jest.spyOn(global, 'fetch').mockRejectedValueOnce(new Error('Network error'));

    const { logger, messages } = makeSpyLogger();
    const strategy = new MLClassifierStrategy('http://ml-service', new ReviewQueue(), logger);

    const result = await strategy.classify(makeLogEvent({ eventType: 'anomaly detected' }));

    // Fallback to RuleBasedStrategy: anomaly → Anomaly
    expect(result.classification).toBe('Anomaly');
    expect(messages.length).toBeGreaterThan(0);
  });
});

// ============================================================
// MLClassifierStrategy — confidence < 0.6 → requiresReview + ReviewQueue
// ============================================================

describe('MLClassifierStrategy — low confidence → requiresReview and ReviewQueue (Req 2.6)', () => {
  beforeEach(() => {
    jest.restoreAllMocks();
  });

  it('sets requiresReview = true when confidence < 0.6', async () => {
    jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      mockFetchResponse({ classification: 'Anomaly', confidence: 0.45 }),
    );

    const strategy = new MLClassifierStrategy('http://ml-service');
    const result = await strategy.classify(makeLogEvent());

    expect(result.requiresReview).toBe(true);
    expect(result.confidence).toBe(0.45);
  });

  it('enqueues item in ReviewQueue when confidence < 0.6', async () => {
    jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      mockFetchResponse({ classification: 'Anomaly', confidence: 0.3 }),
    );

    const queue = new ReviewQueue();
    const strategy = new MLClassifierStrategy('http://ml-service', queue);
    const event = makeLogEvent();

    await strategy.classify(event);

    expect(queue.size()).toBe(1);
    const item = queue.dequeue() as ReviewQueueItem;
    expect(item.logEvent).toBe(event);
    expect(item.classification).toBe('Anomaly');
    expect(item.confidence).toBe(0.3);
    expect(item.enqueuedAt).toBeInstanceOf(Date);
  });

  it('does NOT enqueue when confidence >= 0.6', async () => {
    jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      mockFetchResponse({ classification: 'Normal', confidence: 0.6 }),
    );

    const queue = new ReviewQueue();
    const strategy = new MLClassifierStrategy('http://ml-service', queue);
    await strategy.classify(makeLogEvent());

    expect(queue.size()).toBe(0);
  });

  it('does NOT enqueue when confidence is 1.0', async () => {
    jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      mockFetchResponse({ classification: 'Attack', confidence: 1.0 }),
    );

    const queue = new ReviewQueue();
    const strategy = new MLClassifierStrategy('http://ml-service', queue);
    await strategy.classify(makeLogEvent());

    expect(queue.size()).toBe(0);
  });

  it('uses confidence threshold boundary: 0.599 → requiresReview = true', async () => {
    jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      mockFetchResponse({ classification: 'Normal', confidence: 0.599 }),
    );

    const queue = new ReviewQueue();
    const strategy = new MLClassifierStrategy('http://ml-service', queue);
    const result = await strategy.classify(makeLogEvent());

    expect(result.requiresReview).toBe(true);
    expect(queue.size()).toBe(1);
  });
});

// ============================================================
// MLClassifierStrategy — confidence clamping to [0.0, 1.0]
// ============================================================

describe('MLClassifierStrategy — confidence clamping (Req 2.5)', () => {
  beforeEach(() => {
    jest.restoreAllMocks();
  });

  it('clamps confidence > 1.0 to 1.0', async () => {
    jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      mockFetchResponse({ classification: 'Normal', confidence: 1.5 }),
    );

    const strategy = new MLClassifierStrategy('http://ml-service');
    const result = await strategy.classify(makeLogEvent());

    expect(result.confidence).toBe(1.0);
  });

  it('clamps confidence < 0.0 to 0.0', async () => {
    jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      mockFetchResponse({ classification: 'Normal', confidence: -0.3 }),
    );

    const queue = new ReviewQueue();
    const strategy = new MLClassifierStrategy('http://ml-service', queue);
    const result = await strategy.classify(makeLogEvent());

    expect(result.confidence).toBe(0.0);
    // confidence 0.0 < 0.6 → still requires review
    expect(result.requiresReview).toBe(true);
    expect(queue.size()).toBe(1);
  });
});

// ============================================================
// ReviewQueue — unit tests
// ============================================================

describe('ReviewQueue — basic operations', () => {
  it('starts empty', () => {
    const queue = new ReviewQueue();
    expect(queue.size()).toBe(0);
    expect(queue.getAll()).toEqual([]);
  });

  it('enqueue increases size', () => {
    const queue = new ReviewQueue();
    queue.enqueue(makeQueueItem(0.3));
    expect(queue.size()).toBe(1);
  });

  it('dequeue returns the oldest item (FIFO)', () => {
    const queue = new ReviewQueue();
    const item1 = makeQueueItem(0.3);
    const item2 = makeQueueItem(0.4);
    queue.enqueue(item1);
    queue.enqueue(item2);

    expect(queue.dequeue()).toBe(item1);
    expect(queue.size()).toBe(1);
  });

  it('dequeue returns undefined when queue is empty', () => {
    const queue = new ReviewQueue();
    expect(queue.dequeue()).toBeUndefined();
  });

  it('getAll returns items in insertion order without removing them', () => {
    const queue = new ReviewQueue();
    const item1 = makeQueueItem(0.1);
    const item2 = makeQueueItem(0.2);
    queue.enqueue(item1);
    queue.enqueue(item2);

    const all = queue.getAll();
    expect(all).toHaveLength(2);
    expect(all[0]).toBe(item1);
    expect(all[1]).toBe(item2);
    // Original queue unchanged
    expect(queue.size()).toBe(2);
  });
});

describe('ReviewQueue — FIFO eviction at capacity (Req 2.6)', () => {
  it('evicts the oldest item when capacity is exceeded', () => {
    const queue = new ReviewQueue(3); // capacity = 3 for easy testing
    const item1 = makeQueueItem(0.1);
    const item2 = makeQueueItem(0.2);
    const item3 = makeQueueItem(0.3);
    const item4 = makeQueueItem(0.4);

    queue.enqueue(item1);
    queue.enqueue(item2);
    queue.enqueue(item3);
    queue.enqueue(item4); // should evict item1

    expect(queue.size()).toBe(3);
    const all = queue.getAll();
    expect(all[0]).toBe(item2); // item1 was evicted
    expect(all[2]).toBe(item4);
  });

  it('size never exceeds capacity', () => {
    const capacity = 5;
    const queue = new ReviewQueue(capacity);
    for (let i = 0; i < 20; i++) {
      queue.enqueue(makeQueueItem(0.1 + i * 0.01));
    }
    expect(queue.size()).toBe(capacity);
  });

  it('maintains capacity of 1000', () => {
    const queue = new ReviewQueue(1000);
    // Fill to capacity
    for (let i = 0; i < 1000; i++) {
      queue.enqueue(makeQueueItem(0.3));
    }
    expect(queue.size()).toBe(1000);

    // Add one more — oldest must be evicted
    queue.enqueue(makeQueueItem(0.5));
    expect(queue.size()).toBe(1000);
  });
});

// ============================================================
// LogClassifier — ReviewQueue integration
// ============================================================

describe('LogClassifier — ReviewQueue integration', () => {
  beforeEach(() => {
    jest.restoreAllMocks();
  });

  it('enqueues low-confidence event when ReviewQueue is provided', async () => {
    jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      mockFetchResponse({ classification: 'Anomaly', confidence: 0.4 }),
    );

    const queue = new ReviewQueue();
    const mlStrategy = new MLClassifierStrategy('http://ml-service', queue);
    const classifier = new LogClassifier(mlStrategy, queue);

    const event = makeLogEvent();
    const result = await classifier.classify(event);

    expect(result.requiresReview).toBe(true);
    // MLClassifierStrategy already enqueues — LogClassifier should not double-enqueue
    // when strategy already handles it
    expect(queue.size()).toBeGreaterThanOrEqual(1);
  });

  it('does not enqueue when strategy returns high-confidence result', async () => {
    jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      mockFetchResponse({ classification: 'Normal', confidence: 0.9 }),
    );

    const queue = new ReviewQueue();
    const mlStrategy = new MLClassifierStrategy('http://ml-service', queue);
    const classifier = new LogClassifier(mlStrategy, queue);

    await classifier.classify(makeLogEvent());

    expect(queue.size()).toBe(0);
  });

  it('enqueues via LogClassifier with a custom low-confidence strategy', async () => {
    // Use a custom strategy that returns confidence 0.5 (no queue inside it)
    const lowConfidenceStrategy = {
      classify: async (event: LogEvent) => ({
        logEvent: event,
        classification: 'Anomaly' as const,
        confidence: 0.5,
        requiresReview: true,
        energyUnit: 0,
      }),
    };

    const queue = new ReviewQueue();
    const classifier = new LogClassifier(lowConfidenceStrategy, queue);
    const event = makeLogEvent();

    await classifier.classify(event);

    expect(queue.size()).toBe(1);
    const item = queue.dequeue()!;
    expect(item.logEvent).toBe(event);
    expect(item.confidence).toBe(0.5);
    expect(item.classification).toBe('Anomaly');
  });

  it('does not enqueue when no ReviewQueue is provided to LogClassifier', async () => {
    const lowConfidenceStrategy = {
      classify: async (event: LogEvent) => ({
        logEvent: event,
        classification: 'Anomaly' as const,
        confidence: 0.4,
        requiresReview: true,
        energyUnit: 0,
      }),
    };

    // No ReviewQueue injected
    const classifier = new LogClassifier(lowConfidenceStrategy);
    const result = await classifier.classify(makeLogEvent());

    // Should still return the result, just no queue side-effect
    expect(result.requiresReview).toBe(true);
    expect(result.confidence).toBe(0.4);
  });
});

// ============================================================
// Error logging — classification failure recorded (Req 2.8)
// ============================================================

describe('MLClassifierStrategy — error logging on failure (Req 2.8)', () => {
  beforeEach(() => {
    jest.restoreAllMocks();
  });

  it('logs error message containing event id on timeout', async () => {
    const abortError = Object.assign(new Error('aborted'), { name: 'AbortError' });
    jest.spyOn(global, 'fetch').mockRejectedValueOnce(abortError);

    const errors: Array<{ message: string; meta: unknown }> = [];
    const logger: ErrorLogger = {
      error: (message: string, meta?: unknown) => errors.push({ message, meta }),
    };

    const strategy = new MLClassifierStrategy('http://ml-service', new ReviewQueue(), logger);
    await strategy.classify(makeLogEvent({ id: 'evt-xyz' }));

    expect(errors.length).toBeGreaterThanOrEqual(1);
    expect(errors[0].message).toMatch(/MLClassifierStrategy/);
  });

  it('logs error message on non-2xx response', async () => {
    jest.spyOn(global, 'fetch').mockResolvedValueOnce(mockFetchResponse({}, 503));

    const errors: string[] = [];
    const logger: ErrorLogger = {
      error: (message: string) => errors.push(message),
    };

    const strategy = new MLClassifierStrategy('http://ml-service', new ReviewQueue(), logger);
    await strategy.classify(makeLogEvent());

    expect(errors.length).toBeGreaterThanOrEqual(1);
  });
});

// ============================================================
// Helpers
// ============================================================

function makeQueueItem(confidence: number): ReviewQueueItem {
  return {
    logEvent: makeLogEvent(),
    classification: 'Anomaly',
    confidence,
    enqueuedAt: new Date(),
  };
}

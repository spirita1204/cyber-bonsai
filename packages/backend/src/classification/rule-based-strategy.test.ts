/**
 * Tests for RuleBasedStrategy and LogClassifier
 *
 * Covers:
 * - Classification of Attack / Anomaly / Normal events by eventType keywords
 * - Case-insensitive matching
 * - confidence is always 1.0 for rule-based classification
 * - requiresReview is always false (confidence = 1.0 ≥ 0.6)
 * - energyUnit placeholder is 0
 * - LogClassifier defaults to RuleBasedStrategy
 * - LogClassifier fallback on strategy error (Requirement 2.8)
 */

import { LogEvent } from '../types/index';
import { RuleBasedStrategy } from './rule-based-strategy';
import { LogClassifier } from './log-classifier';
import { ClassifierStrategy } from './classifier-strategy';

// ============================================================
// Test helpers
// ============================================================

function makeLogEvent(eventType: string): LogEvent {
  return {
    id: 'test-id',
    bonsaiId: 'bonsai-1',
    timestamp: new Date('2024-01-01T00:00:00Z'),
    timestampCorrected: false,
    sourceIp: '127.0.0.1',
    eventType,
    severity: 5,
    rawPayload: `{"eventType":"${eventType}"}`,
    receivedAt: new Date('2024-01-01T00:00:00Z'),
  };
}

// ============================================================
// RuleBasedStrategy — Attack keywords
// ============================================================

describe('RuleBasedStrategy — Attack classification', () => {
  const strategy = new RuleBasedStrategy();

  const attackCases: string[] = [
    'SQL Injection detected',
    'SQLi attempt from external IP',
    'DDoS traffic spike observed',
    'BruteForce login attempt',
    'Brute Force password guessing',
    'XSS payload in request body',
    'RCE vulnerability exploited',
    'Remote Code Execution via deserialization',
    'Buffer Overflow in stack segment',
    'Privilege Escalation via SUID binary',
    'Ransomware file encryption started',
    'Malware dropper detected',
  ];

  it.each(attackCases)('classifies "%s" as Attack', async (eventType) => {
    const result = await strategy.classify(makeLogEvent(eventType));
    expect(result.classification).toBe('Attack');
  });

  it('sets confidence to 1.0 for Attack events', async () => {
    const result = await strategy.classify(makeLogEvent('SQL Injection'));
    expect(result.confidence).toBe(1.0);
  });

  it('sets requiresReview to false for Attack events', async () => {
    const result = await strategy.classify(makeLogEvent('DDoS flood'));
    expect(result.requiresReview).toBe(false);
  });
});

// ============================================================
// RuleBasedStrategy — Anomaly keywords
// ============================================================

describe('RuleBasedStrategy — Anomaly classification', () => {
  const strategy = new RuleBasedStrategy();

  const anomalyCases: string[] = [
    'Anomaly score threshold exceeded',
    'Unusual traffic pattern detected',
    'Suspicious connection attempt',
    'Abnormal user behaviour',
    'Unauthorized access attempt',
    'Port Scan from external source',
    'Network Probe activity detected',
  ];

  it.each(anomalyCases)('classifies "%s" as Anomaly', async (eventType) => {
    const result = await strategy.classify(makeLogEvent(eventType));
    expect(result.classification).toBe('Anomaly');
  });

  it('sets confidence to 1.0 for Anomaly events', async () => {
    const result = await strategy.classify(makeLogEvent('anomaly detected'));
    expect(result.confidence).toBe(1.0);
  });
});

// ============================================================
// RuleBasedStrategy — Normal (no keyword match)
// ============================================================

describe('RuleBasedStrategy — Normal classification', () => {
  const strategy = new RuleBasedStrategy();

  const normalCases: string[] = [
    'User login successful',
    'File uploaded',
    'Health check passed',
    'API request processed',
    '',                           // empty eventType → Normal
    'routine maintenance task',
  ];

  it.each(normalCases)('classifies "%s" as Normal', async (eventType) => {
    const result = await strategy.classify(makeLogEvent(eventType));
    expect(result.classification).toBe('Normal');
  });

  it('sets confidence to 1.0 for Normal events', async () => {
    const result = await strategy.classify(makeLogEvent('user login'));
    expect(result.confidence).toBe(1.0);
  });
});

// ============================================================
// RuleBasedStrategy — Case-insensitive matching
// ============================================================

describe('RuleBasedStrategy — case-insensitive matching', () => {
  const strategy = new RuleBasedStrategy();

  it('matches "SQL INJECTION" (uppercase) as Attack', async () => {
    const result = await strategy.classify(makeLogEvent('SQL INJECTION'));
    expect(result.classification).toBe('Attack');
  });

  it('matches "sql injection" (lowercase) as Attack', async () => {
    const result = await strategy.classify(makeLogEvent('sql injection'));
    expect(result.classification).toBe('Attack');
  });

  it('matches "Ddos" (mixed case) as Attack', async () => {
    const result = await strategy.classify(makeLogEvent('Ddos flood event'));
    expect(result.classification).toBe('Attack');
  });

  it('matches "ANOMALY" (uppercase) as Anomaly', async () => {
    const result = await strategy.classify(makeLogEvent('ANOMALY DETECTED'));
    expect(result.classification).toBe('Anomaly');
  });

  it('matches "Suspicious" (title case) as Anomaly', async () => {
    const result = await strategy.classify(makeLogEvent('Suspicious login pattern'));
    expect(result.classification).toBe('Anomaly');
  });
});

// ============================================================
// RuleBasedStrategy — Attack takes priority over Anomaly
// ============================================================

describe('RuleBasedStrategy — Attack keyword takes priority over Anomaly', () => {
  const strategy = new RuleBasedStrategy();

  it('classifies event containing both attack and anomaly keywords as Attack', async () => {
    // "suspicious sql injection attempt" contains both "suspicious" (Anomaly) and "sql injection" (Attack)
    const result = await strategy.classify(makeLogEvent('suspicious sql injection attempt'));
    expect(result.classification).toBe('Attack');
  });
});

// ============================================================
// RuleBasedStrategy — logEvent is preserved in output
// ============================================================

describe('RuleBasedStrategy — output shape', () => {
  const strategy = new RuleBasedStrategy();

  it('preserves the original logEvent in the result', async () => {
    const event = makeLogEvent('DDoS attack');
    const result = await strategy.classify(event);
    expect(result.logEvent).toBe(event);
  });

  it('sets energyUnit to 0 (placeholder for Growth_Engine)', async () => {
    const result = await strategy.classify(makeLogEvent('Normal traffic'));
    expect(result.energyUnit).toBe(0);
  });
});

// ============================================================
// LogClassifier — defaults to RuleBasedStrategy
// ============================================================

describe('LogClassifier — default strategy (RuleBasedStrategy)', () => {
  it('classifies an Attack event correctly with no explicit strategy', async () => {
    const classifier = new LogClassifier();
    const result = await classifier.classify(makeLogEvent('SQL Injection attempt'));
    expect(result.classification).toBe('Attack');
    expect(result.confidence).toBe(1.0);
  });

  it('classifies a Normal event correctly with no explicit strategy', async () => {
    const classifier = new LogClassifier();
    const result = await classifier.classify(makeLogEvent('routine health check'));
    expect(result.classification).toBe('Normal');
  });
});

// ============================================================
// LogClassifier — fallback on strategy error (Requirement 2.8)
// ============================================================

describe('LogClassifier — fallback on classification error (Req 2.8)', () => {
  it('returns Normal classification when strategy throws an error', async () => {
    const failingStrategy: ClassifierStrategy = {
      classify: async () => {
        throw new Error('ML service unavailable');
      },
    };

    const classifier = new LogClassifier(failingStrategy);
    const event = makeLogEvent('SQL Injection');
    const result = await classifier.classify(event);

    expect(result.classification).toBe('Normal');
    expect(result.confidence).toBe(1.0);
    expect(result.requiresReview).toBe(false);
    expect(result.logEvent).toBe(event);
  });

  it('preserves the original logEvent in the fallback result', async () => {
    const failingStrategy: ClassifierStrategy = {
      classify: async () => {
        throw new Error('timeout');
      },
    };

    const classifier = new LogClassifier(failingStrategy);
    const event = makeLogEvent('DDoS flood');
    const result = await classifier.classify(event);

    expect(result.logEvent).toBe(event);
    expect(result.energyUnit).toBe(0);
  });
});

// ============================================================
// LogClassifier — custom strategy injection
// ============================================================

describe('LogClassifier — custom strategy injection', () => {
  it('uses the injected strategy for classification', async () => {
    const customStrategy: ClassifierStrategy = {
      classify: async (event) => ({
        logEvent: event,
        classification: 'Anomaly',
        confidence: 0.8,
        requiresReview: false,
        energyUnit: 0,
      }),
    };

    const classifier = new LogClassifier(customStrategy);
    const result = await classifier.classify(makeLogEvent('anything'));
    expect(result.classification).toBe('Anomaly');
    expect(result.confidence).toBe(0.8);
  });
});

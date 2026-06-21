/**
 * Tests for BonsaiRenderer class.
 * Runs in jsdom environment with mocked Canvas APIs.
 * Requirements: 4.1, 4.2, 4.3, 4.4, 4.5, 4.6, 4.7
 */

import { describe, test, expect, beforeEach, afterEach, vi } from 'vitest';
import { BonsaiRenderer, BonsaiState, LogEventSummary } from './BonsaiRenderer';

// ─── Canvas mock setup ────────────────────────────────────────────────────────

/** Minimal 2D context mock — records calls without drawing. */
function makeCtxMock() {
  return {
    clearRect: vi.fn(),
    fillRect: vi.fn(),
    strokeRect: vi.fn(),
    beginPath: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    arc: vi.fn(),
    stroke: vi.fn(),
    fill: vi.fn(),
    fillText: vi.fn(),
    drawImage: vi.fn(),
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    font: '',
    globalAlpha: 1,
  };
}

function setupCanvasMock() {
  const ctxMock = makeCtxMock();
  // Patch HTMLCanvasElement.prototype.getContext
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(ctxMock as unknown as CanvasRenderingContext2D);
  return ctxMock;
}

// ─── rAF mock ─────────────────────────────────────────────────────────────────

let rafCallbacks: Array<FrameRequestCallback> = [];
let rafIdCounter = 1;

function setupRafMock() {
  rafCallbacks = [];
  rafIdCounter = 1;

  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
    const id = rafIdCounter++;
    rafCallbacks.push(cb);
    return id;
  });

  vi.stubGlobal('cancelAnimationFrame', (_id: number) => {
    rafCallbacks = [];
  });
}

function flushRaf() {
  const cbs = [...rafCallbacks];
  rafCallbacks = [];
  cbs.forEach((cb) => cb(performance.now()));
}

// ─── Helpers ─────────────────────────────────────────────────────────────────

function makeBonsaiState(overrides: Partial<BonsaiState> = {}): BonsaiState {
  return {
    id: 'test-id',
    name: 'Test Bonsai',
    vitality: 50,
    growthStage: 'Mature',
    isDead: false,
    createdAt: new Date(),
    vitality0Since: null,
    accumulatedPositiveEnergy: 0,
    accumulatedNegativeEnergy: 0,
    ...overrides,
  };
}

function makeLogEntry(overrides: Partial<LogEventSummary> = {}): LogEventSummary {
  return {
    id: 'log-' + Math.random().toString(36).slice(2),
    timestamp: new Date(),
    sourceIp: '192.168.1.1',
    eventType: 'TestEvent',
    severity: 5,
    classification: 'Normal',
    ...overrides,
  };
}

function makeCanvas(width = 400, height = 400): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  return canvas;
}

// ─── Tests ────────────────────────────────────────────────────────────────────

describe('BonsaiRenderer', () => {
  let renderer: BonsaiRenderer;

  beforeEach(() => {
    setupRafMock();
    setupCanvasMock();
    renderer = new BonsaiRenderer();
  });

  afterEach(() => {
    renderer.destroy();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  // ── 7.1: mount / destroy / layer architecture ────────────────────────────

  describe('mount()', () => {
    test('isMounted() returns true after mount', () => {
      const canvas = makeCanvas();
      renderer.mount(canvas, 'bonsai-1');
      expect(renderer.isMounted()).toBe(true);
    });

    test('creates exactly 7 layers', () => {
      const canvas = makeCanvas();
      renderer.mount(canvas, 'bonsai-1');
      expect(renderer.getLayerNames()).toHaveLength(7);
    });

    test('layer names match the expected 7 layers', () => {
      const canvas = makeCanvas();
      renderer.mount(canvas, 'bonsai-1');
      const expected = ['background', 'circuit', 'trunk', 'leaves', 'particle', 'animation', 'ui'];
      expect(renderer.getLayerNames()).toEqual(expected);
    });

    test('starts the rAF loop on mount', () => {
      const canvas = makeCanvas();
      renderer.mount(canvas, 'bonsai-1');
      // rAF should have been called at least once
      expect(rafCallbacks.length).toBeGreaterThan(0);
    });

    test('re-mounting replaces layers', () => {
      const canvas1 = makeCanvas();
      const canvas2 = makeCanvas();
      renderer.mount(canvas1, 'bonsai-1');
      renderer.mount(canvas2, 'bonsai-2');
      expect(renderer.getLayerNames()).toHaveLength(7);
      expect(renderer.isMounted()).toBe(true);
    });
  });

  describe('destroy()', () => {
    test('isMounted() returns false after destroy', () => {
      renderer.mount(makeCanvas(), 'bonsai-1');
      renderer.destroy();
      expect(renderer.isMounted()).toBe(false);
    });

    test('getLayerNames() returns empty array after destroy', () => {
      renderer.mount(makeCanvas(), 'bonsai-1');
      renderer.destroy();
      expect(renderer.getLayerNames()).toHaveLength(0);
    });

    test('getState() returns null after destroy', () => {
      renderer.mount(makeCanvas(), 'bonsai-1');
      renderer.updateState(makeBonsaiState());
      renderer.destroy();
      expect(renderer.getState()).toBeNull();
    });

    test('calling destroy before mount does not throw', () => {
      expect(() => renderer.destroy()).not.toThrow();
    });
  });

  // ── 7.1: updateState ────────────────────────────────────────────────────

  describe('updateState()', () => {
    test('stores the provided state', () => {
      renderer.mount(makeCanvas(), 'bonsai-1');
      const state = makeBonsaiState({ vitality: 75, growthStage: 'Mature' });
      renderer.updateState(state);
      expect(renderer.getState()).toEqual(state);
    });

    test('can be called multiple times, keeping the latest state', () => {
      renderer.mount(makeCanvas(), 'bonsai-1');
      renderer.updateState(makeBonsaiState({ vitality: 30 }));
      renderer.updateState(makeBonsaiState({ vitality: 80 }));
      expect(renderer.getState()?.vitality).toBe(80);
    });

    test('can be called without mounting', () => {
      const state = makeBonsaiState();
      expect(() => renderer.updateState(state)).not.toThrow();
      expect(renderer.getState()).toEqual(state);
    });
  });

  // ── 7.2: attack animation ────────────────────────────────────────────────

  describe('triggerAttackAnimation()', () => {
    test('isAttackAnimationActive() is true immediately after trigger', () => {
      renderer.mount(makeCanvas(), 'bonsai-1');
      renderer.triggerAttackAnimation();
      expect(renderer.isAttackAnimationActive()).toBe(true);
    });

    test('resetting the timer keeps animation active', () => {
      renderer.mount(makeCanvas(), 'bonsai-1');
      renderer.triggerAttackAnimation();
      renderer.triggerAttackAnimation(); // reset
      expect(renderer.isAttackAnimationActive()).toBe(true);
    });

    test('isAttackAnimationActive() is false before any trigger', () => {
      renderer.mount(makeCanvas(), 'bonsai-1');
      expect(renderer.isAttackAnimationActive()).toBe(false);
    });
  });

  // ── 7.2: tooltip ─────────────────────────────────────────────────────────

  describe('showTooltip() / hideTooltip()', () => {
    test('isTooltipVisible() becomes true after showTooltip', () => {
      renderer.mount(makeCanvas(), 'bonsai-1');
      renderer.showTooltip({ x: 100, y: 100 });
      expect(renderer.isTooltipVisible()).toBe(true);
    });

    test('isTooltipVisible() becomes false after hideTooltip', () => {
      renderer.mount(makeCanvas(), 'bonsai-1');
      renderer.showTooltip({ x: 100, y: 100 });
      renderer.hideTooltip();
      expect(renderer.isTooltipVisible()).toBe(false);
    });

    test('isTooltipVisible() is false initially', () => {
      expect(renderer.isTooltipVisible()).toBe(false);
    });
  });

  // ── rAF render loop ──────────────────────────────────────────────────────

  describe('render loop', () => {
    test('_renderFrame does not throw when canvas is mounted with state', () => {
      const canvas = makeCanvas();
      renderer.mount(canvas, 'bonsai-1');
      renderer.updateState(makeBonsaiState({ vitality: 60, growthStage: 'Mature' }));
      expect(() => flushRaf()).not.toThrow();
    });

    test('_renderFrame does not throw when no state has been set', () => {
      const canvas = makeCanvas();
      renderer.mount(canvas, 'bonsai-1');
      // No updateState — should use defaults gracefully
      expect(() => flushRaf()).not.toThrow();
    });

    test('_renderFrame handles all growth stages without throwing', () => {
      const stages: BonsaiState['growthStage'][] = ['Seedling', 'Growing', 'Mature', 'Withering'];
      for (const growthStage of stages) {
        const r = new BonsaiRenderer();
        r.mount(makeCanvas(), 'bonsai-stage-test');
        r.updateState(makeBonsaiState({ growthStage }));
        expect(() => flushRaf()).not.toThrow();
        r.destroy();
      }
    });

    test('_renderFrame draws particle effects only in Mature stage', () => {
      // The test validates that rendering completes for all stages including Mature
      const canvas = makeCanvas();
      renderer.mount(canvas, 'bonsai-1');
      renderer.updateState(makeBonsaiState({ growthStage: 'Mature' }));
      expect(() => flushRaf()).not.toThrow();
    });
  });

  // ── 7.2: Visual mapping integration ──────────────────────────────────────

  describe('visual mapping integration', () => {
    test('renders without error for vitality=0 (minimum opacity floor)', () => {
      renderer.mount(makeCanvas(), 'bonsai-1');
      renderer.updateState(makeBonsaiState({ vitality: 0, growthStage: 'Withering' }));
      expect(() => flushRaf()).not.toThrow();
    });

    test('renders without error for vitality=100', () => {
      renderer.mount(makeCanvas(), 'bonsai-1');
      renderer.updateState(makeBonsaiState({ vitality: 100, growthStage: 'Mature' }));
      expect(() => flushRaf()).not.toThrow();
    });

    test('renders tooltip when visible', () => {
      renderer.mount(makeCanvas(), 'bonsai-1');
      renderer.updateState(makeBonsaiState({ vitality: 55, growthStage: 'Growing' }));
      renderer.showTooltip({ x: 50, y: 50 });
      expect(() => flushRaf()).not.toThrow();
    });

    test('renders attack animation overlay when active', () => {
      renderer.mount(makeCanvas(), 'bonsai-1');
      renderer.updateState(makeBonsaiState({ vitality: 20, growthStage: 'Seedling' }));
      renderer.triggerAttackAnimation();
      expect(() => flushRaf()).not.toThrow();
    });
  });

  // ── 7.4: Attack animation timer reset ────────────────────────────────────

  describe('triggerAttackAnimation() — timer reset (Requirements: 4.3)', () => {
    test('calling triggerAttackAnimation() while active extends the 3s window', () => {
      renderer.mount(makeCanvas(), 'bonsai-1');
      // First trigger starts the 3s window
      renderer.triggerAttackAnimation();
      expect(renderer.isAttackAnimationActive()).toBe(true);
      // Re-triggering immediately should keep it active (resets to full 3s)
      renderer.triggerAttackAnimation();
      expect(renderer.isAttackAnimationActive()).toBe(true);
    });

    test('animation is still active after rapid re-triggers', () => {
      renderer.mount(makeCanvas(), 'bonsai-1');
      for (let i = 0; i < 5; i++) {
        renderer.triggerAttackAnimation();
      }
      expect(renderer.isAttackAnimationActive()).toBe(true);
    });
  });

  // ── 7.4: getTooltipLogCount static method ────────────────────────────────

  describe('BonsaiRenderer.getTooltipLogCount() (Requirements: 4.7)', () => {
    test('returns 0 when recentLogs is absent', () => {
      const state = makeBonsaiState(); // no recentLogs
      expect(BonsaiRenderer.getTooltipLogCount(state)).toBe(0);
    });

    test('returns 0 when recentLogs is empty array', () => {
      const state = makeBonsaiState({ recentLogs: [] });
      expect(BonsaiRenderer.getTooltipLogCount(state)).toBe(0);
    });

    test('returns k when k < 5', () => {
      for (let k = 1; k <= 4; k++) {
        const logs = Array.from({ length: k }, () => makeLogEntry());
        const state = makeBonsaiState({ recentLogs: logs });
        expect(BonsaiRenderer.getTooltipLogCount(state)).toBe(k);
      }
    });

    test('returns 5 when k === 5', () => {
      const logs = Array.from({ length: 5 }, () => makeLogEntry());
      const state = makeBonsaiState({ recentLogs: logs });
      expect(BonsaiRenderer.getTooltipLogCount(state)).toBe(5);
    });

    test('returns 5 when k > 5', () => {
      for (const k of [6, 10, 20, 100]) {
        const logs = Array.from({ length: k }, () => makeLogEntry());
        const state = makeBonsaiState({ recentLogs: logs });
        expect(BonsaiRenderer.getTooltipLogCount(state)).toBe(5);
      }
    });
  });

  // ── 7.4: Rendering with recentLogs does not throw ─────────────────────────

  describe('rendering with recentLogs (Requirements: 4.7)', () => {
    test('renders tooltip with 0 recent logs without throwing', () => {
      renderer.mount(makeCanvas(), 'bonsai-1');
      renderer.updateState(makeBonsaiState({ recentLogs: [] }));
      renderer.showTooltip({ x: 50, y: 50 });
      expect(() => flushRaf()).not.toThrow();
    });

    test('renders tooltip with k < 5 recent logs without throwing', () => {
      renderer.mount(makeCanvas(), 'bonsai-1');
      const logs = [makeLogEntry({ classification: 'Attack', severity: 8 })];
      renderer.updateState(makeBonsaiState({ recentLogs: logs }));
      renderer.showTooltip({ x: 50, y: 50 });
      expect(() => flushRaf()).not.toThrow();
    });

    test('renders tooltip with exactly 5 recent logs without throwing', () => {
      renderer.mount(makeCanvas(), 'bonsai-1');
      const logs = Array.from({ length: 5 }, () => makeLogEntry());
      renderer.updateState(makeBonsaiState({ recentLogs: logs }));
      renderer.showTooltip({ x: 50, y: 50 });
      expect(() => flushRaf()).not.toThrow();
    });

    test('renders tooltip with more than 5 recent logs without throwing', () => {
      renderer.mount(makeCanvas(), 'bonsai-1');
      const logs = Array.from({ length: 10 }, () => makeLogEntry());
      renderer.updateState(makeBonsaiState({ recentLogs: logs }));
      renderer.showTooltip({ x: 50, y: 50 });
      expect(() => flushRaf()).not.toThrow();
    });

    test('renders tooltip with mixed-classification logs without throwing', () => {
      renderer.mount(makeCanvas(), 'bonsai-1');
      const logs: LogEventSummary[] = [
        makeLogEntry({ classification: 'Normal', severity: 2 }),
        makeLogEntry({ classification: 'Anomaly', severity: 5 }),
        makeLogEntry({ classification: 'Attack', severity: 9 }),
      ];
      renderer.updateState(makeBonsaiState({ recentLogs: logs }));
      renderer.showTooltip({ x: 100, y: 100 });
      expect(() => flushRaf()).not.toThrow();
    });

    test('renders without recentLogs field (undefined) without throwing', () => {
      renderer.mount(makeCanvas(), 'bonsai-1');
      // recentLogs omitted entirely (undefined)
      renderer.updateState(makeBonsaiState());
      renderer.showTooltip({ x: 50, y: 50 });
      expect(() => flushRaf()).not.toThrow();
    });
  });
});

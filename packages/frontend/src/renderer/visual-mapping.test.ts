/**
 * Tests for visual-mapping pure functions.
 * Covers unit tests and property-based tests.
 * Requirements: 4.1, 4.2, 4.4
 */

import { describe, test, expect } from 'vitest';
import * as fc from 'fast-check';
import {
  getNeonOpacity,
  getGlowIntensity,
  getBranchDensity,
  getLeafDensity,
  GrowthStage,
  BranchDensity,
  LeafDensity,
} from './visual-mapping';

// ─── Unit tests: getNeonOpacity ───────────────────────────────────────────────

describe('getNeonOpacity', () => {
  test('vitality 0 returns minimum 0.10', () => {
    expect(getNeonOpacity(0)).toBe(0.10);
  });

  test('vitality 10 returns max(0.10, 0.10) = 0.10', () => {
    expect(getNeonOpacity(10)).toBe(0.10);
  });

  test('vitality 50 returns 0.50', () => {
    expect(getNeonOpacity(50)).toBeCloseTo(0.50);
  });

  test('vitality 100 returns 1.0', () => {
    expect(getNeonOpacity(100)).toBe(1.0);
  });

  test('vitality below 10 is clamped to 0.10', () => {
    expect(getNeonOpacity(5)).toBe(0.10);
    expect(getNeonOpacity(1)).toBe(0.10);
  });
});

// ─── Unit tests: getGlowIntensity ─────────────────────────────────────────────

describe('getGlowIntensity', () => {
  test('vitality 0 returns 0.0', () => {
    expect(getGlowIntensity(0)).toBe(0.0);
  });

  test('vitality 50 returns 0.50', () => {
    expect(getGlowIntensity(50)).toBeCloseTo(0.50);
  });

  test('vitality 100 returns 1.0', () => {
    expect(getGlowIntensity(100)).toBe(1.0);
  });
});

// ─── Unit tests: getBranchDensity ─────────────────────────────────────────────

describe('getBranchDensity', () => {
  const cases: Array<[GrowthStage, BranchDensity]> = [
    ['Seedling', 'sparse'],
    ['Growing', 'medium'],
    ['Mature', 'full'],
    ['Withering', 'drooping'],
  ];
  test.each(cases)('stage %s → %s', (stage, expected) => {
    expect(getBranchDensity(stage)).toBe(expected);
  });
});

// ─── Unit tests: getLeafDensity ───────────────────────────────────────────────

describe('getLeafDensity', () => {
  const cases: Array<[GrowthStage, LeafDensity]> = [
    ['Seedling', 'minimal'],
    ['Growing', 'moderate'],
    ['Mature', 'dense'],
    ['Withering', 'sparse_drooping'],
  ];
  test.each(cases)('stage %s → %s', (stage, expected) => {
    expect(getLeafDensity(stage)).toBe(expected);
  });
});

// ─── Property-based tests ─────────────────────────────────────────────────────

/**
 * Property 15: Visual intensity mapping linearity
 * For any Vitality v (0 ≤ v ≤ 100):
 *   - neon opacity = max(0.10, v/100)
 *   - glow intensity = v/100
 * **Validates: Requirements 4.2, 4.4**
 */
describe('Property 15 – visual intensity mapping', () => {
  test('getNeonOpacity equals max(0.10, v/100) for all v in [0,100]', () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 100 }), (v) => {
        const expected = Math.max(0.10, v / 100);
        expect(getNeonOpacity(v)).toBeCloseTo(expected, 10);
      }),
      { numRuns: 100 }
    );
  });

  test('getGlowIntensity equals v/100 for all v in [0,100]', () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 100 }), (v) => {
        const expected = v / 100;
        expect(getGlowIntensity(v)).toBeCloseTo(expected, 10);
      }),
      { numRuns: 100 }
    );
  });

  test('getNeonOpacity is always at least 0.10', () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 100 }), (v) => {
        expect(getNeonOpacity(v)).toBeGreaterThanOrEqual(0.10);
      }),
      { numRuns: 100 }
    );
  });

  test('getNeonOpacity is always at most 1.0', () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 100 }), (v) => {
        expect(getNeonOpacity(v)).toBeLessThanOrEqual(1.0);
      }),
      { numRuns: 100 }
    );
  });

  test('getGlowIntensity is monotonically non-decreasing with vitality', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 99 }),
        (v) => {
          expect(getGlowIntensity(v + 1)).toBeGreaterThanOrEqual(getGlowIntensity(v));
        }
      ),
      { numRuns: 100 }
    );
  });

  test('getBranchDensity always returns a valid BranchDensity', () => {
    const validBranchDensities: BranchDensity[] = ['sparse', 'medium', 'full', 'drooping'];
    const stages: GrowthStage[] = ['Seedling', 'Growing', 'Mature', 'Withering'];
    fc.assert(
      fc.property(fc.constantFrom(...stages), (stage) => {
        expect(validBranchDensities).toContain(getBranchDensity(stage));
      }),
      { numRuns: 100 }
    );
  });

  test('getLeafDensity always returns a valid LeafDensity', () => {
    const validLeafDensities: LeafDensity[] = ['minimal', 'moderate', 'dense', 'sparse_drooping'];
    const stages: GrowthStage[] = ['Seedling', 'Growing', 'Mature', 'Withering'];
    fc.assert(
      fc.property(fc.constantFrom(...stages), (stage) => {
        expect(validLeafDensities).toContain(getLeafDensity(stage));
      }),
      { numRuns: 100 }
    );
  });
});

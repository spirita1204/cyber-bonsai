/**
 * Unit tests for calculateEnergy()
 *
 * 驗證 Energy_Unit 計算公式對三種分類（Normal / Anomaly / Attack）
 * 在邊界值（s=1, s=10）與中間值的正確性。
 *
 * Requirements: 2.2, 2.3, 2.4
 */

import { calculateEnergy } from './energy-calculator';

describe('calculateEnergy', () => {
  // ----------------------------------------------------------------
  // Normal：+floor(5 - (s-1) * 4/9)
  // ----------------------------------------------------------------
  describe('Normal classification', () => {
    test('severity 1 → +5', () => {
      expect(calculateEnergy('Normal', 1)).toBe(5);
    });

    test('severity 5 → +3', () => {
      // floor(5 - 4 * 4/9) = floor(5 - 1.777...) = floor(3.222...) = 3
      expect(calculateEnergy('Normal', 5)).toBe(3);
    });

    test('severity 10 → +1', () => {
      // floor(5 - 9 * 4/9) = floor(5 - 4) = floor(1) = 1
      expect(calculateEnergy('Normal', 10)).toBe(1);
    });

    test('returns positive integer for all severities 1–10', () => {
      for (let s = 1; s <= 10; s++) {
        const energy = calculateEnergy('Normal', s);
        expect(energy).toBeGreaterThan(0);
        expect(Number.isInteger(energy)).toBe(true);
      }
    });
  });

  // ----------------------------------------------------------------
  // Anomaly：-floor(3 + (s-1) * 7/9)
  // ----------------------------------------------------------------
  describe('Anomaly classification', () => {
    test('severity 1 → -3', () => {
      // -floor(3 + 0) = -3
      expect(calculateEnergy('Anomaly', 1)).toBe(-3);
    });

    test('severity 5 → -6', () => {
      // -floor(3 + 4 * 7/9) = -floor(3 + 3.111...) = -floor(6.111...) = -6
      expect(calculateEnergy('Anomaly', 5)).toBe(-6);
    });

    test('severity 10 → -10', () => {
      // -floor(3 + 9 * 7/9) = -floor(3 + 7) = -floor(10) = -10
      expect(calculateEnergy('Anomaly', 10)).toBe(-10);
    });

    test('returns negative integer for all severities 1–10', () => {
      for (let s = 1; s <= 10; s++) {
        const energy = calculateEnergy('Anomaly', s);
        expect(energy).toBeLessThan(0);
        expect(Number.isInteger(energy)).toBe(true);
      }
    });
  });

  // ----------------------------------------------------------------
  // Attack：-floor(15 + (s-1) * 35/9)
  // ----------------------------------------------------------------
  describe('Attack classification', () => {
    test('severity 1 → -15', () => {
      // -floor(15 + 0) = -15
      expect(calculateEnergy('Attack', 1)).toBe(-15);
    });

    test('severity 5 → -30', () => {
      // -floor(15 + 4 * 35/9) = -floor(15 + 140/9) = -floor(15 + 15.555...) = -floor(30.555...) = -30
      expect(calculateEnergy('Attack', 5)).toBe(-30);
    });

    test('severity 10 → -50', () => {
      // -floor(15 + 9 * 35/9) = -floor(15 + 35) = -floor(50) = -50
      expect(calculateEnergy('Attack', 10)).toBe(-50);
    });

    test('returns negative integer for all severities 1–10', () => {
      for (let s = 1; s <= 10; s++) {
        const energy = calculateEnergy('Attack', s);
        expect(energy).toBeLessThan(0);
        expect(Number.isInteger(energy)).toBe(true);
      }
    });
  });

  // ----------------------------------------------------------------
  // 跨類型：嚴重度相同時，能量絕對值 Attack > Anomaly > 0 > Normal
  // ----------------------------------------------------------------
  describe('cross-classification ordering', () => {
    test('for any severity, |Attack energy| > |Anomaly energy| > 0 < Normal energy', () => {
      for (let s = 1; s <= 10; s++) {
        const normal = calculateEnergy('Normal', s);
        const anomaly = calculateEnergy('Anomaly', s);
        const attack = calculateEnergy('Attack', s);

        expect(normal).toBeGreaterThan(0);
        expect(anomaly).toBeLessThan(0);
        expect(attack).toBeLessThan(anomaly); // attack 更負
      }
    });
  });
});

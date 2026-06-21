/**
 * Energy_Unit 計算公式
 *
 * 根據日誌分類與嚴重度計算能量單位（Energy_Unit）。
 * 嚴重度為 1–10 的整數（1 為最低，10 為最高）。
 */

import type { Classification } from '../types';

/**
 * 根據分類與嚴重度計算 Energy_Unit。
 *
 * - Normal：`+floor(5 - (severity - 1) × 4/9)`  → s=1: +5, s=10: +1
 * - Anomaly：`-floor(3 + (severity - 1) × 7/9)`  → s=1: -3, s=10: -10
 * - Attack：`-floor(15 + (severity - 1) × 35/9)` → s=1: -15, s=10: -50
 *
 * @param classification 事件分類：'Normal' | 'Anomaly' | 'Attack'
 * @param severity 嚴重度，整數範圍 1–10
 * @returns 對應的 Energy_Unit 整數值
 */
export function calculateEnergy(
  classification: Classification,
  severity: number,
): number {
  switch (classification) {
    case 'Normal':
      // 正向能量：嚴重度越高，正向能量越少
      return Math.floor(5 - ((severity - 1) * 4) / 9);

    case 'Anomaly':
      // 負向能量：嚴重度越高，負向能量越大
      return -Math.floor(3 + ((severity - 1) * 7) / 9);

    case 'Attack':
      // 強負向能量：嚴重度越高，負向能量越大
      return -Math.floor(15 + ((severity - 1) * 35) / 9);
  }
}

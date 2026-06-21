/**
 * Pure functions for visual mapping of BonsaiState to rendering parameters.
 * Requirements: 4.1, 4.2, 4.4
 */

export type GrowthStage = 'Seedling' | 'Growing' | 'Mature' | 'Withering';
export type BranchDensity = 'sparse' | 'medium' | 'full' | 'drooping';
export type LeafDensity = 'minimal' | 'moderate' | 'dense' | 'sparse_drooping';

/**
 * Maps Vitality (0–100) to neon color opacity.
 * opacity = max(0.10, v / 100)
 * Vitality 0 → 0.10, Vitality 50 → 0.50, Vitality 100 → 1.0
 * Requirements: 4.2
 */
export function getNeonOpacity(vitality: number): number {
  return Math.max(0.10, vitality / 100);
}

/**
 * Maps Vitality (0–100) to circuit board glow intensity.
 * glow = v / 100
 * Vitality 0 → 0.0, Vitality 100 → 1.0
 * Requirements: 4.4
 */
export function getGlowIntensity(vitality: number): number {
  return vitality / 100;
}

/**
 * Maps Growth_Stage to branch structure density.
 * Requirements: 4.1
 */
export function getBranchDensity(stage: GrowthStage): BranchDensity {
  switch (stage) {
    case 'Seedling':   return 'sparse';
    case 'Growing':    return 'medium';
    case 'Mature':     return 'full';
    case 'Withering':  return 'drooping';
  }
}

/**
 * Maps Growth_Stage to leaf density.
 * Requirements: 4.1
 */
export function getLeafDensity(stage: GrowthStage): LeafDensity {
  switch (stage) {
    case 'Seedling':   return 'minimal';
    case 'Growing':    return 'moderate';
    case 'Mature':     return 'dense';
    case 'Withering':  return 'sparse_drooping';
  }
}

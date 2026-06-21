/**
 * Tests for GrowthEngine
 *
 * Covers:
 *   - createBonsai initial state
 *   - accumulateEnergy (positive / negative / zero / dead / archived)
 *   - determineGrowthStage priority rules
 *   - runUpdateCycle: vitality formula, stage update, accumulator reset
 *   - per-Bonsai isolation
 *   - deleteBonsai (soft-delete)
 *   - concurrent runUpdateCycle (mutex)
 *   - vitality0Since tracking and Dead detection (Requirements 3.5, 3.6)
 *   - Dead Bonsai input interception (Requirements 3.8)
 *   - bonsai_state_history recording (Requirements 3.7)
 *   - Withering notification callback (Requirements 3.5)
 *
 * Requirements: 3.1, 3.2, 3.3, 3.4, 3.5, 3.6, 3.7, 3.8
 */

import { GrowthEngine } from './growth-engine';

// ============================================================
// createBonsai
// ============================================================

describe('GrowthEngine.createBonsai', () => {
  it('should create a bonsai with correct initial state', () => {
    const engine = new GrowthEngine();
    const bonsai = engine.createBonsai('TestBonsai');

    expect(bonsai.name).toBe('TestBonsai');
    expect(bonsai.vitality).toBe(50);
    expect(bonsai.growthStage).toBe('Seedling');
    expect(bonsai.isDead).toBe(false);
    expect(bonsai.vitality0Since).toBeNull();
    expect(bonsai.accumulatedPositiveEnergy).toBe(0);
    expect(bonsai.accumulatedNegativeEnergy).toBe(0);
    expect(bonsai.id).toBeTruthy();
    expect(typeof bonsai.id).toBe('string');
    expect(bonsai.createdAt).toBeInstanceOf(Date);
  });

  it('should assign unique IDs to different bonsais', () => {
    const engine = new GrowthEngine();
    const a = engine.createBonsai('A');
    const b = engine.createBonsai('B');
    const c = engine.createBonsai('C');
    expect(a.id).not.toBe(b.id);
    expect(b.id).not.toBe(c.id);
    expect(a.id).not.toBe(c.id);
  });
});

// ============================================================
// accumulateEnergy
// ============================================================

describe('GrowthEngine.accumulateEnergy', () => {
  it('positive energyUnit should increase accumulatedPositiveEnergy', () => {
    const engine = new GrowthEngine();
    const bonsai = engine.createBonsai('B');

    engine.accumulateEnergy(bonsai.id, 5);
    expect(engine.getBonsaiState(bonsai.id).accumulatedPositiveEnergy).toBe(5);

    engine.accumulateEnergy(bonsai.id, 3);
    expect(engine.getBonsaiState(bonsai.id).accumulatedPositiveEnergy).toBe(8);
  });

  it('negative energyUnit should increase accumulatedNegativeEnergy (absolute value)', () => {
    const engine = new GrowthEngine();
    const bonsai = engine.createBonsai('B');

    engine.accumulateEnergy(bonsai.id, -10);
    expect(engine.getBonsaiState(bonsai.id).accumulatedNegativeEnergy).toBe(10);

    engine.accumulateEnergy(bonsai.id, -7);
    expect(engine.getBonsaiState(bonsai.id).accumulatedNegativeEnergy).toBe(17);
  });

  it('zero energyUnit should not change either accumulator', () => {
    const engine = new GrowthEngine();
    const bonsai = engine.createBonsai('B');

    engine.accumulateEnergy(bonsai.id, 0);
    const state = engine.getBonsaiState(bonsai.id);
    expect(state.accumulatedPositiveEnergy).toBe(0);
    expect(state.accumulatedNegativeEnergy).toBe(0);
  });

  it('should not accumulate energy for a dead bonsai', () => {
    const engine = new GrowthEngine();
    const bonsai = engine.createBonsai('B');

    // Manually mark as dead
    const state = engine.getBonsaiState(bonsai.id);
    state.isDead = true;

    engine.accumulateEnergy(bonsai.id, 100);
    engine.accumulateEnergy(bonsai.id, -100);

    const updated = engine.getBonsaiState(bonsai.id);
    expect(updated.accumulatedPositiveEnergy).toBe(0);
    expect(updated.accumulatedNegativeEnergy).toBe(0);
  });

  it('should not accumulate energy for an archived (deleted) bonsai', async () => {
    const engine = new GrowthEngine();
    const bonsai = engine.createBonsai('B');
    await engine.deleteBonsai(bonsai.id);

    engine.accumulateEnergy(bonsai.id, 50);
    engine.accumulateEnergy(bonsai.id, -50);

    const state = engine.getBonsaiState(bonsai.id);
    expect(state.accumulatedPositiveEnergy).toBe(0);
    expect(state.accumulatedNegativeEnergy).toBe(0);
  });
});

// ============================================================
// determineGrowthStage
// ============================================================

describe('GrowthEngine.determineGrowthStage', () => {
  const engine = new GrowthEngine();

  // Priority 1: age ≤ 7 days → always 'Growing'
  describe('Priority 1: bonsaiAge ≤ 7 days', () => {
    it('should return Growing when age is 0 days regardless of vitality', () => {
      expect(engine.determineGrowthStage(0, 0)).toBe('Growing');
      expect(engine.determineGrowthStage(0, 100)).toBe('Growing');
      expect(engine.determineGrowthStage(0, 50)).toBe('Growing');
    });

    it('should return Growing when age is exactly 7 days', () => {
      expect(engine.determineGrowthStage(7, 0)).toBe('Growing');
      expect(engine.determineGrowthStage(7, 5)).toBe('Growing');
      expect(engine.determineGrowthStage(7, 100)).toBe('Growing');
    });

    it('should return Growing for fractional days within 7', () => {
      expect(engine.determineGrowthStage(3.5, 95)).toBe('Growing');
      expect(engine.determineGrowthStage(6.999, 0)).toBe('Growing');
    });
  });

  // Priority 2: age > 7 days, stage depends on vitality
  describe('Priority 2: bonsaiAge > 7 days', () => {
    it('vitality 60–100 → Mature', () => {
      expect(engine.determineGrowthStage(8, 60)).toBe('Mature');
      expect(engine.determineGrowthStage(8, 80)).toBe('Mature');
      expect(engine.determineGrowthStage(8, 100)).toBe('Mature');
    });

    it('vitality 30–59 → Growing', () => {
      expect(engine.determineGrowthStage(8, 30)).toBe('Growing');
      expect(engine.determineGrowthStage(8, 45)).toBe('Growing');
      expect(engine.determineGrowthStage(8, 59)).toBe('Growing');
    });

    it('vitality 10–29 → Seedling', () => {
      expect(engine.determineGrowthStage(8, 10)).toBe('Seedling');
      expect(engine.determineGrowthStage(8, 20)).toBe('Seedling');
      expect(engine.determineGrowthStage(8, 29)).toBe('Seedling');
    });

    it('vitality 0–9 → Withering', () => {
      expect(engine.determineGrowthStage(8, 0)).toBe('Withering');
      expect(engine.determineGrowthStage(8, 5)).toBe('Withering');
      expect(engine.determineGrowthStage(8, 9)).toBe('Withering');
    });

    it('boundary: exactly age 8 days, vitality at boundary values', () => {
      // Boundary between Withering and Seedling
      expect(engine.determineGrowthStage(8, 9)).toBe('Withering');
      expect(engine.determineGrowthStage(8, 10)).toBe('Seedling');
      // Boundary between Seedling and Growing
      expect(engine.determineGrowthStage(8, 29)).toBe('Seedling');
      expect(engine.determineGrowthStage(8, 30)).toBe('Growing');
      // Boundary between Growing and Mature
      expect(engine.determineGrowthStage(8, 59)).toBe('Growing');
      expect(engine.determineGrowthStage(8, 60)).toBe('Mature');
    });
  });
});

// ============================================================
// runUpdateCycle — Vitality formula
// ============================================================

describe('GrowthEngine.runUpdateCycle — vitality formula', () => {
  it('positiveIncrease = min(10, floor(accPos / 10))', async () => {
    const engine = new GrowthEngine();
    // Use a bonsai older than 7 days so stage is vitality-driven
    const bonsai = engine.createBonsai('B');
    // Backdate createdAt to 10 days ago
    (bonsai as any).createdAt = new Date(Date.now() - 10 * 24 * 60 * 60 * 1000);
    bonsai.vitality = 50;

    // 30 positive energy → floor(30/10) = 3 increase
    engine.accumulateEnergy(bonsai.id, 30);
    await engine.runUpdateCycle();

    expect(engine.getBonsaiState(bonsai.id).vitality).toBe(53);
  });

  it('positiveIncrease is capped at 10', async () => {
    const engine = new GrowthEngine();
    const bonsai = engine.createBonsai('B');
    (bonsai as any).createdAt = new Date(Date.now() - 10 * 24 * 60 * 60 * 1000);
    bonsai.vitality = 50;

    // 200 positive energy → floor(200/10) = 20 but capped at 10
    engine.accumulateEnergy(bonsai.id, 200);
    await engine.runUpdateCycle();

    expect(engine.getBonsaiState(bonsai.id).vitality).toBe(60);
  });

  it('negativeDecrease = min(20, floor(accNeg / 5))', async () => {
    const engine = new GrowthEngine();
    const bonsai = engine.createBonsai('B');
    (bonsai as any).createdAt = new Date(Date.now() - 10 * 24 * 60 * 60 * 1000);
    bonsai.vitality = 50;

    // 15 negative energy → floor(15/5) = 3 decrease
    engine.accumulateEnergy(bonsai.id, -15);
    await engine.runUpdateCycle();

    expect(engine.getBonsaiState(bonsai.id).vitality).toBe(47);
  });

  it('negativeDecrease is capped at 20', async () => {
    const engine = new GrowthEngine();
    const bonsai = engine.createBonsai('B');
    (bonsai as any).createdAt = new Date(Date.now() - 10 * 24 * 60 * 60 * 1000);
    bonsai.vitality = 50;

    // 500 negative energy → floor(500/5) = 100 but capped at 20
    engine.accumulateEnergy(bonsai.id, -500);
    await engine.runUpdateCycle();

    expect(engine.getBonsaiState(bonsai.id).vitality).toBe(30);
  });

  it('vitality should be clamped to 0 (not go negative)', async () => {
    const engine = new GrowthEngine();
    const bonsai = engine.createBonsai('B');
    (bonsai as any).createdAt = new Date(Date.now() - 10 * 24 * 60 * 60 * 1000);
    bonsai.vitality = 5;

    // Large negative: decrease capped at 20, vitality 5 - 20 = -15 → clamped to 0
    engine.accumulateEnergy(bonsai.id, -500);
    await engine.runUpdateCycle();

    expect(engine.getBonsaiState(bonsai.id).vitality).toBe(0);
  });

  it('vitality should be clamped to 100 (not exceed max)', async () => {
    const engine = new GrowthEngine();
    const bonsai = engine.createBonsai('B');
    (bonsai as any).createdAt = new Date(Date.now() - 10 * 24 * 60 * 60 * 1000);
    bonsai.vitality = 95;

    // Large positive: increase capped at 10, vitality 95 + 10 = 105 → clamped to 100
    engine.accumulateEnergy(bonsai.id, 200);
    await engine.runUpdateCycle();

    expect(engine.getBonsaiState(bonsai.id).vitality).toBe(100);
  });

  it('simultaneous positive and negative energy are both applied', async () => {
    const engine = new GrowthEngine();
    const bonsai = engine.createBonsai('B');
    (bonsai as any).createdAt = new Date(Date.now() - 10 * 24 * 60 * 60 * 1000);
    bonsai.vitality = 50;

    // positive 20 → floor(20/10)=2 increase; negative 10 → floor(10/5)=2 decrease
    engine.accumulateEnergy(bonsai.id, 20);
    engine.accumulateEnergy(bonsai.id, -10);
    await engine.runUpdateCycle();

    // 50 + 2 - 2 = 50
    expect(engine.getBonsaiState(bonsai.id).vitality).toBe(50);
  });

  it('accumulators should be reset to 0 after a cycle', async () => {
    const engine = new GrowthEngine();
    const bonsai = engine.createBonsai('B');
    (bonsai as any).createdAt = new Date(Date.now() - 10 * 24 * 60 * 60 * 1000);

    engine.accumulateEnergy(bonsai.id, 30);
    engine.accumulateEnergy(bonsai.id, -15);
    await engine.runUpdateCycle();

    const state = engine.getBonsaiState(bonsai.id);
    expect(state.accumulatedPositiveEnergy).toBe(0);
    expect(state.accumulatedNegativeEnergy).toBe(0);
  });
});

// ============================================================
// runUpdateCycle — Growth_Stage updates
// ============================================================

describe('GrowthEngine.runUpdateCycle — growthStage update', () => {
  it('new bonsai (age < 7 days) stays Growing regardless of vitality change', async () => {
    const engine = new GrowthEngine();
    const bonsai = engine.createBonsai('B');
    // createdAt is just now, age ≈ 0
    bonsai.vitality = 80;

    // Even high vitality would normally be Mature, but age ≤ 7 forces Growing
    engine.accumulateEnergy(bonsai.id, 10);
    await engine.runUpdateCycle();

    expect(engine.getBonsaiState(bonsai.id).growthStage).toBe('Growing');
  });

  it('old bonsai with vitality ≥ 60 becomes Mature', async () => {
    const engine = new GrowthEngine();
    const bonsai = engine.createBonsai('B');
    (bonsai as any).createdAt = new Date(Date.now() - 10 * 24 * 60 * 60 * 1000);
    bonsai.vitality = 55;

    // +50 positive → increase = min(10, floor(50/10)) = 5 → 55+5 = 60 → Mature
    engine.accumulateEnergy(bonsai.id, 50);
    await engine.runUpdateCycle();

    expect(engine.getBonsaiState(bonsai.id).vitality).toBe(60);
    expect(engine.getBonsaiState(bonsai.id).growthStage).toBe('Mature');
  });

  it('old bonsai with vitality 0–9 becomes Withering', async () => {
    const engine = new GrowthEngine();
    const bonsai = engine.createBonsai('B');
    (bonsai as any).createdAt = new Date(Date.now() - 10 * 24 * 60 * 60 * 1000);
    bonsai.vitality = 15;

    // -35 negative → decrease = min(20, floor(35/5)) = 7 → 15-7 = 8 → Withering
    engine.accumulateEnergy(bonsai.id, -35);
    await engine.runUpdateCycle();

    expect(engine.getBonsaiState(bonsai.id).vitality).toBe(8);
    expect(engine.getBonsaiState(bonsai.id).growthStage).toBe('Withering');
  });
});

// ============================================================
// runUpdateCycle — returns BonsaiStateChange
// ============================================================

describe('GrowthEngine.runUpdateCycle — BonsaiStateChange', () => {
  it('should return a change record when vitality changes', async () => {
    const engine = new GrowthEngine();
    const bonsai = engine.createBonsai('B');
    (bonsai as any).createdAt = new Date(Date.now() - 10 * 24 * 60 * 60 * 1000);
    bonsai.vitality = 50;

    engine.accumulateEnergy(bonsai.id, 20);
    const changes = await engine.runUpdateCycle();

    expect(changes).toHaveLength(1);
    expect(changes[0].bonsaiId).toBe(bonsai.id);
    expect(changes[0].previousState.vitality).toBe(50);
    expect(changes[0].newState.vitality).toBe(52);
    expect(changes[0].triggeredBy).toBe('60s energy cycle');
    expect(changes[0].changedAt).toBeInstanceOf(Date);
  });

  it('should return empty array when no vitality change occurs', async () => {
    const engine = new GrowthEngine();
    const bonsai = engine.createBonsai('B');
    (bonsai as any).createdAt = new Date(Date.now() - 10 * 24 * 60 * 60 * 1000);
    bonsai.vitality = 50;

    // 4 positive → floor(4/10) = 0 increase; 4 negative → floor(4/5) = 0 decrease → no change
    engine.accumulateEnergy(bonsai.id, 4);
    engine.accumulateEnergy(bonsai.id, -4);
    const changes = await engine.runUpdateCycle();

    // Stage also stays the same (50 → Growing for old bonsai, but bonsai starts as Seedling)
    // Only vitality-driven stage could change — but 50 is Growing, initial is Seedling
    // So actually stage DOES change here. Let's just check that bonsai is processed.
    // The real edge: no energy → no accumulator change → no vitality change
    // But stage change alone also yields a change
    // Remove energy accumulation and rely purely on zero accumulators
    const changes2 = await engine.runUpdateCycle();
    expect(changes2).toHaveLength(0);
  });
});

// ============================================================
// Per-Bonsai isolation
// ============================================================

describe('GrowthEngine — per-Bonsai isolation', () => {
  it('energy accumulated for bonsai A should not affect bonsai B', async () => {
    const engine = new GrowthEngine();
    const a = engine.createBonsai('A');
    const b = engine.createBonsai('B');
    (a as any).createdAt = new Date(Date.now() - 10 * 24 * 60 * 60 * 1000);
    (b as any).createdAt = new Date(Date.now() - 10 * 24 * 60 * 60 * 1000);
    a.vitality = 50;
    b.vitality = 50;

    engine.accumulateEnergy(a.id, 100); // only for A

    const bBefore = engine.getBonsaiState(b.id);
    expect(bBefore.accumulatedPositiveEnergy).toBe(0);
    expect(bBefore.accumulatedNegativeEnergy).toBe(0);

    await engine.runUpdateCycle();

    const aAfter = engine.getBonsaiState(a.id);
    const bAfter = engine.getBonsaiState(b.id);

    expect(aAfter.vitality).toBe(60); // 50 + min(10, floor(100/10)=10) = 60
    expect(bAfter.vitality).toBe(50); // unchanged
  });
});

// ============================================================
// deleteBonsai
// ============================================================

describe('GrowthEngine.deleteBonsai', () => {
  it('should soft-delete a bonsai (mark as archived)', async () => {
    const engine = new GrowthEngine();
    const bonsai = engine.createBonsai('B');
    await engine.deleteBonsai(bonsai.id);

    expect(engine.isArchived(bonsai.id)).toBe(true);
  });

  it('should stop processing energy for archived bonsai in runUpdateCycle', async () => {
    const engine = new GrowthEngine();
    const bonsai = engine.createBonsai('B');
    (bonsai as any).createdAt = new Date(Date.now() - 10 * 24 * 60 * 60 * 1000);
    bonsai.vitality = 50;

    await engine.deleteBonsai(bonsai.id);
    engine.accumulateEnergy(bonsai.id, 200); // should be ignored

    await engine.runUpdateCycle();

    // Vitality should remain 50 (archived bonsai is skipped)
    expect(engine.getBonsaiState(bonsai.id).vitality).toBe(50);
  });

  it('should throw if bonsai not found', async () => {
    const engine = new GrowthEngine();
    await expect(engine.deleteBonsai('non-existent-id')).rejects.toThrow(
      'Bonsai not found: non-existent-id',
    );
  });
});

// ============================================================
// getBonsaiState
// ============================================================

describe('GrowthEngine.getBonsaiState', () => {
  it('should throw if bonsai not found', () => {
    const engine = new GrowthEngine();
    expect(() => engine.getBonsaiState('missing-id')).toThrow(
      'Bonsai not found: missing-id',
    );
  });
});

// ============================================================
// Concurrent runUpdateCycle (mutex)
// ============================================================

describe('GrowthEngine — concurrent runUpdateCycle (mutex)', () => {
  it('concurrent runUpdateCycle calls should not corrupt vitality', async () => {
    const engine = new GrowthEngine();
    const bonsai = engine.createBonsai('B');
    (bonsai as any).createdAt = new Date(Date.now() - 10 * 24 * 60 * 60 * 1000);
    bonsai.vitality = 50;

    // Accumulate energy then fire two concurrent cycles
    engine.accumulateEnergy(bonsai.id, 30);

    const [c1, c2] = await Promise.all([
      engine.runUpdateCycle(),
      engine.runUpdateCycle(),
    ]);

    // First cycle: +3 (floor(30/10)), second cycle: 0 (accumulator reset)
    const finalState = engine.getBonsaiState(bonsai.id);
    expect(finalState.vitality).toBe(53);
    expect(finalState.accumulatedPositiveEnergy).toBe(0);
  });
});

// ============================================================
// vitality0Since tracking (Requirements 3.6)
// ============================================================

describe('GrowthEngine — vitality0Since tracking', () => {
  it('vitality going to 0 sets vitality0Since', async () => {
    const engine = new GrowthEngine();
    const bonsai = engine.createBonsai('B');
    (bonsai as any).createdAt = new Date(Date.now() - 10 * 24 * 60 * 60 * 1000);
    bonsai.vitality = 5;

    // -500 negative → decrease capped at 20, 5 - 20 = -15 → clamped to 0
    engine.accumulateEnergy(bonsai.id, -500);
    await engine.runUpdateCycle();

    const state = engine.getBonsaiState(bonsai.id);
    expect(state.vitality).toBe(0);
    expect(state.vitality0Since).toBeInstanceOf(Date);
  });

  it('vitality recovering from 0 resets vitality0Since to null', async () => {
    const engine = new GrowthEngine();
    const bonsai = engine.createBonsai('B');
    (bonsai as any).createdAt = new Date(Date.now() - 10 * 24 * 60 * 60 * 1000);
    bonsai.vitality = 5;

    // First cycle: bring to 0
    engine.accumulateEnergy(bonsai.id, -500);
    await engine.runUpdateCycle();

    let state = engine.getBonsaiState(bonsai.id);
    expect(state.vitality).toBe(0);
    expect(state.vitality0Since).not.toBeNull();

    // Second cycle: add enough positive energy to recover vitality
    engine.accumulateEnergy(bonsai.id, 100); // +10 increase
    await engine.runUpdateCycle();

    state = engine.getBonsaiState(bonsai.id);
    expect(state.vitality).toBeGreaterThan(0);
    expect(state.vitality0Since).toBeNull();
  });

  it('vitality staying at 0 for 24 hours sets isDead = true', async () => {
    const engine = new GrowthEngine();
    const bonsai = engine.createBonsai('B');
    (bonsai as any).createdAt = new Date(Date.now() - 10 * 24 * 60 * 60 * 1000);
    bonsai.vitality = 5;

    // Bring vitality to 0
    engine.accumulateEnergy(bonsai.id, -500);
    await engine.runUpdateCycle();

    let state = engine.getBonsaiState(bonsai.id);
    expect(state.vitality).toBe(0);
    expect(state.isDead).toBe(false);

    // Manually backdate vitality0Since to 25 hours ago to simulate 24h elapsed
    state.vitality0Since = new Date(Date.now() - 25 * 60 * 60 * 1000);

    // Another cycle with no positive energy: vitality stays 0, 24h check triggers isDead
    await engine.runUpdateCycle();

    state = engine.getBonsaiState(bonsai.id);
    expect(state.isDead).toBe(true);
    expect(state.vitality).toBe(0);
  });
});

// ============================================================
// Dead Bonsai input interception (Requirements 3.8)
// ============================================================

describe('GrowthEngine — Dead Bonsai behaviour', () => {
  it('dead bonsai ignores all energy input via accumulateEnergy', () => {
    const engine = new GrowthEngine();
    const bonsai = engine.createBonsai('B');
    const state = engine.getBonsaiState(bonsai.id);
    state.isDead = true;
    state.vitality = 0;

    engine.accumulateEnergy(bonsai.id, 1000);
    engine.accumulateEnergy(bonsai.id, -1000);

    expect(state.accumulatedPositiveEnergy).toBe(0);
    expect(state.accumulatedNegativeEnergy).toBe(0);
  });

  it('dead bonsai vitality stays 0 permanently after runUpdateCycle', async () => {
    const engine = new GrowthEngine();
    const bonsai = engine.createBonsai('B');
    (bonsai as any).createdAt = new Date(Date.now() - 10 * 24 * 60 * 60 * 1000);

    // Manually mark as dead with vitality 0
    const state = engine.getBonsaiState(bonsai.id);
    state.isDead = true;
    state.vitality = 0;

    // Even if somehow energy was accumulated, cycle should skip processing
    state.accumulatedPositiveEnergy = 500;

    await engine.runUpdateCycle();

    expect(engine.getBonsaiState(bonsai.id).vitality).toBe(0);
  });

  it('dead bonsai is skipped by runUpdateCycle (returns no change)', async () => {
    const engine = new GrowthEngine();
    const bonsai = engine.createBonsai('B');
    const state = engine.getBonsaiState(bonsai.id);
    state.isDead = true;
    state.vitality = 0;

    engine.accumulateEnergy(bonsai.id, 100);
    const changes = await engine.runUpdateCycle();

    // No changes produced because dead bonsai is skipped entirely
    expect(changes.filter((c) => c.bonsaiId === bonsai.id)).toHaveLength(0);
    expect(engine.getBonsaiState(bonsai.id).vitality).toBe(0);
  });
});

// ============================================================
// bonsai_state_history recording (Requirements 3.7)
// ============================================================

describe('GrowthEngine — state history recording', () => {
  it('state history records each vitality/growthStage change', async () => {
    const engine = new GrowthEngine();
    const bonsai = engine.createBonsai('B');
    (bonsai as any).createdAt = new Date(Date.now() - 10 * 24 * 60 * 60 * 1000);
    bonsai.vitality = 50;

    // Initial history is empty
    expect(engine.getStateHistory(bonsai.id)).toHaveLength(0);

    // First change: vitality 50 → 52
    engine.accumulateEnergy(bonsai.id, 20);
    await engine.runUpdateCycle();

    let history = engine.getStateHistory(bonsai.id);
    expect(history).toHaveLength(1);
    expect(history[0].bonsaiId).toBe(bonsai.id);
    expect(history[0].vitality).toBe(52);
    expect(history[0].triggeredBy).toBe('60s energy cycle');
    expect(history[0].changedAt).toBeInstanceOf(Date);

    // Second change: vitality 52 → 55
    engine.accumulateEnergy(bonsai.id, 30);
    await engine.runUpdateCycle();

    history = engine.getStateHistory(bonsai.id);
    expect(history).toHaveLength(2);
    expect(history[1].vitality).toBe(55);
  });

  it('no history entry when state does not change', async () => {
    const engine = new GrowthEngine();
    const bonsai = engine.createBonsai('B');
    (bonsai as any).createdAt = new Date(Date.now() - 10 * 24 * 60 * 60 * 1000);
    bonsai.vitality = 50;
    bonsai.growthStage = 'Growing';

    // Energy too small to cause change: floor(4/10)=0 increase, floor(4/5)=0 decrease
    engine.accumulateEnergy(bonsai.id, 4);
    engine.accumulateEnergy(bonsai.id, -4);
    await engine.runUpdateCycle();

    expect(engine.getStateHistory(bonsai.id)).toHaveLength(0);
  });

  it('dead bonsai does not accumulate new history entries', async () => {
    const engine = new GrowthEngine();
    const bonsai = engine.createBonsai('B');
    (bonsai as any).createdAt = new Date(Date.now() - 10 * 24 * 60 * 60 * 1000);

    const state = engine.getBonsaiState(bonsai.id);
    state.isDead = true;
    state.vitality = 0;
    state.accumulatedPositiveEnergy = 100;

    await engine.runUpdateCycle();

    expect(engine.getStateHistory(bonsai.id)).toHaveLength(0);
  });
});

// ============================================================
// Withering notification callback (Requirements 3.5)
// ============================================================

describe('GrowthEngine — Withering notification', () => {
  it('triggers onWithering callback when stage transitions to Withering', async () => {
    const notifications: { bonsaiId: string; vitality: number; timestamp: Date }[] = [];
    const engine = new GrowthEngine((bonsaiId, vitality, timestamp) => {
      notifications.push({ bonsaiId, vitality, timestamp });
    });

    const bonsai = engine.createBonsai('B');
    // Age > 7 days so Growth_Stage is vitality-driven
    (bonsai as any).createdAt = new Date(Date.now() - 10 * 24 * 60 * 60 * 1000);
    bonsai.vitality = 15;

    // -35 negative → decrease = min(20, floor(35/5)=7) → 15 - 7 = 8 → Withering
    engine.accumulateEnergy(bonsai.id, -35);
    await engine.runUpdateCycle();

    const state = engine.getBonsaiState(bonsai.id);
    expect(state.growthStage).toBe('Withering');
    expect(notifications).toHaveLength(1);
    expect(notifications[0].bonsaiId).toBe(bonsai.id);
    expect(notifications[0].vitality).toBe(8);
    expect(notifications[0].timestamp).toBeInstanceOf(Date);
  });

  it('does not trigger onWithering when stage stays in Withering', async () => {
    const notifications: { bonsaiId: string; vitality: number; timestamp: Date }[] = [];
    const engine = new GrowthEngine((bonsaiId, vitality, timestamp) => {
      notifications.push({ bonsaiId, vitality, timestamp });
    });

    const bonsai = engine.createBonsai('B');
    (bonsai as any).createdAt = new Date(Date.now() - 10 * 24 * 60 * 60 * 1000);
    bonsai.vitality = 15;
    bonsai.growthStage = 'Withering'; // already in Withering

    // -35 negative → 8 → still Withering — no new transition
    engine.accumulateEnergy(bonsai.id, -35);
    await engine.runUpdateCycle();

    expect(notifications).toHaveLength(0);
  });

  it('triggers onWithering only on transition, not on every Withering cycle', async () => {
    const callCount = { value: 0 };
    const engine = new GrowthEngine(() => {
      callCount.value += 1;
    });

    const bonsai = engine.createBonsai('B');
    (bonsai as any).createdAt = new Date(Date.now() - 10 * 24 * 60 * 60 * 1000);
    bonsai.vitality = 15;

    // First cycle: transition from Seedling → Withering (vitality 15 → 8)
    engine.accumulateEnergy(bonsai.id, -35);
    await engine.runUpdateCycle();
    expect(callCount.value).toBe(1);

    // Second cycle: already in Withering, vitality drops slightly (8 → 6)
    // No stage transition, so no extra notification
    engine.accumulateEnergy(bonsai.id, -10);
    await engine.runUpdateCycle();
    expect(callCount.value).toBe(1);
  });

  it('works without an onWithering callback (no error)', async () => {
    // No callback passed — should not throw
    const engine = new GrowthEngine();
    const bonsai = engine.createBonsai('B');
    (bonsai as any).createdAt = new Date(Date.now() - 10 * 24 * 60 * 60 * 1000);
    bonsai.vitality = 15;

    engine.accumulateEnergy(bonsai.id, -35);
    await expect(engine.runUpdateCycle()).resolves.not.toThrow();

    expect(engine.getBonsaiState(bonsai.id).growthStage).toBe('Withering');
  });
});

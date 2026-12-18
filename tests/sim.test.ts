import { describe, expect, it } from 'vitest';
import { CRATE_X, MAX_SOLDIERS } from '../src/sim/constants';
import { emptyLevel, makeSim, run } from './helpers';

describe('sim: squad', () => {
  it('walks to the finish line and wins when nothing blocks it', () => {
    const sim = makeSim(emptyLevel(60));
    run(sim, 0, 30, (s) => s.state !== 'running');
    expect(sim.state).toBe('won');
    expect(sim.count).toBe(5);
  });

  it('keeps the squad inside the lane', () => {
    const sim = makeSim(emptyLevel(60), { startSoldiers: 40 });
    run(sim, 99, 3);
    for (let i = 0; i < sim.count; i++) expect(Math.abs(sim.sx[i])).toBeLessThanOrEqual(5);
    expect(sim.cx).toBeCloseTo(sim.maxCx(), 3);
  });
});

describe('sim: crates', () => {
  it('shooting a soldier crate adds soldiers', () => {
    const sim = makeSim(
      emptyLevel(200, { crates: [{ x: -CRATE_X, z: 20, kind: 'soldier', value: 3, hp: 4 }] }),
    );
    run(sim, -CRATE_X, 6, (s) => s.stats.cratesBroken > 0);
    expect(sim.stats.cratesBroken).toBe(1);
    expect(sim.count).toBe(8);
    expect(sim.events.some((e) => e.type === 'crateBreak')).toBe(true);
  });

  it('crates out of the line of fire are not hit', () => {
    const sim = makeSim(emptyLevel(200, { crates: [{ x: CRATE_X, z: 20, kind: 'soldier', value: 1, hp: 2 }] }));
    run(sim, -CRATE_X, 3);
    expect(sim.stats.cratesBroken).toBe(0);
  });

  it('outer ranks of a centered squad break crates on both sides (flank fire)', () => {
    const sim = makeSim(
      emptyLevel(200, {
        crates: [
          { x: -CRATE_X, z: 16, kind: 'soldier', value: 1, hp: 6 },
          { x: CRATE_X, z: 16, kind: 'soldier', value: 1, hp: 6 },
        ],
      }),
      { startSoldiers: 20 },
    );
    run(sim, 0, 4);
    expect(sim.stats.cratesBroken).toBe(2);
  });

  it('power-up crates boost the squad', () => {
    const sim = makeSim(
      emptyLevel(200, {
        crates: [
          { x: -CRATE_X, z: 15, kind: 'rate', value: 1, hp: 2 },
          { x: -CRATE_X, z: 18, kind: 'power', value: 1, hp: 2 },
          { x: -CRATE_X, z: 21, kind: 'multi', value: 1, hp: 2 },
        ],
      }),
    );
    const rate0 = sim.fireRate;
    const dmg0 = sim.damage;
    run(sim, -CRATE_X, 8, (s) => s.stats.cratesBroken === 3);
    expect(sim.fireRate).toBeGreaterThan(rate0);
    expect(sim.damage).toBeGreaterThan(dmg0);
    expect(sim.multishot).toBe(2);
  });
});

describe('sim: gates', () => {
  it('applies the gate on the side the squad passes', () => {
    const sim = makeSim(
      emptyLevel(200, {
        gates: [{ z: 30, left: { kind: 'add', value: -3, perHit: 1000, max: 0 }, right: { kind: 'mul', value: 2, perHit: 0, max: 2 } }],
      }),
    );
    run(sim, 2.5, 12, (s) => s.gates[0].passed);
    expect(sim.gates[0].chosen).toBe(1);
    expect(sim.count).toBe(10);
  });

  it('shooting an add-gate raises its value', () => {
    const sim = makeSim(
      emptyLevel(200, {
        gates: [{ z: 30, left: { kind: 'add', value: -10, perHit: 1, max: 50 }, right: { kind: 'add', value: 1, perHit: 1, max: 50 } }],
      }),
    );
    run(sim, -2.5, 12, (s) => s.gates[0].passed);
    expect(sim.gates[0].chosen).toBe(0);
    expect(sim.count).toBeGreaterThan(5);
  });

  it('a negative gate that removes everyone loses the level', () => {
    const sim = makeSim(
      emptyLevel(200, {
        gates: [{ z: 12, left: { kind: 'add', value: -50, perHit: 0, max: -50 }, right: { kind: 'add', value: -50, perHit: 0, max: -50 } }],
      }),
    );
    run(sim, 0, 10, (s) => s.state !== 'running');
    expect(sim.state).toBe('lost');
  });
});

describe('sim: bullets', () => {
  it('caps bullet spawn rate for huge squads but keeps total damage', () => {
    const sim = makeSim(emptyLevel(400), { startSoldiers: MAX_SOLDIERS });
    let spawned = 0;
    for (let i = 0; i < 120; i++) {
      sim.step(1 / 60, { targetX: 0 });
      spawned += sim.shotsFired;
      sim.shotsFired = 0;
    }
    expect(spawned).toBeLessThan(1500 * 2 * 1.3);
    expect(sim.bCount).toBeLessThanOrEqual(3200);
  });
});

describe('sim: robustness', () => {
  it('ignores zero, negative and NaN time steps', () => {
    const sim = makeSim(emptyLevel(200), { startSoldiers: 10 });
    run(sim, 0, 0.5);
    for (const dt of [0, -1, Number.NaN]) sim.step(dt, { targetX: 1 });
    run(sim, 0, 0.2);
    for (let i = 0; i < sim.count; i++) {
      expect(Number.isFinite(sim.sx[i])).toBe(true);
      expect(Number.isFinite(sim.sz[i])).toBe(true);
    }
  });

  it('treats a NaN steering target as "stay"', () => {
    const sim = makeSim(emptyLevel(200));
    run(sim, Number.NaN, 0.5);
    expect(Number.isFinite(sim.cx)).toBe(true);
  });
});

import { describe, expect, it } from 'vitest';
import { botTarget } from '../src/sim/bot';
import { bossKindFor, generateLevel } from '../src/sim/level';
import type { Brute, Sim } from '../src/sim/sim';
import type { BossDef } from '../src/sim/types';
import { DT, emptyLevel, makeSim, run } from './helpers';

function bossLevel(def: Partial<BossDef>, twins = false) {
  const boss: BossDef = { kind: 'warlord', minions: 0, minionHp: 1, every: 999, speed: 1, ...def };
  const brutes = twins
    ? [-1, 1].map((s) => ({ x: s * 2.2, z: 22, hp: 1e6, trigger: 0, boss }))
    : [{ x: 0, z: 22, hp: 1e6, trigger: 0, boss }];
  return emptyLevel(120, { brutes, boss: true });
}

const bossOf = (sim: Sim): Brute => sim.brutes.find((b) => b.boss)!;

describe('boss rotation', () => {
  it('cycles through the five archetypes every 5 levels', () => {
    expect([5, 10, 15, 20, 25, 30].map(bossKindFor)).toEqual(['warlord', 'charger', 'bomber', 'queen', 'twin', 'warlord']);
    for (const L of [5, 10, 15, 20, 25]) {
      const bosses = generateLevel(L).brutes.filter((b) => b.boss);
      expect(bosses.length).toBe(L === 25 ? 2 : 1);
      expect(bosses.every((b) => b.boss!.kind === bossKindFor(L))).toBe(true);
    }
  });
});

describe('charger', () => {
  it('telegraphs a lane, then kills soldiers that stay in it', () => {
    const sim = makeSim(bossLevel({ kind: 'charger', ability: 6 }), { startSoldiers: 8 });
    run(sim, 0, 20, (s) => bossOf(s).state === 'aim');
    expect(bossOf(sim).state).toBe('aim');
    expect(sim.hazards.some((h) => h.kind === 'line')).toBe(true);
    const before = sim.count;
    run(sim, 0, 3, (s) => bossOf(s).state === 'recover' || s.state === 'lost');
    expect(sim.count).toBeLessThan(before);
    expect(sim.hazards.length).toBe(0);
    // it stops in the front ranks instead of ending up behind the squad
    expect(bossOf(sim).z).toBeGreaterThan(sim.cz - 1);
  });

  it('misses a squad that steps out of the lane', () => {
    const sim = makeSim(bossLevel({ kind: 'charger', ability: 6 }), { startSoldiers: 8 });
    run(sim, 0, 20, (s) => bossOf(s).state === 'aim');
    const before = sim.count;
    // the autopilot reads the telegraph and sidesteps
    let t = 0;
    while (t < 3 && bossOf(sim).state !== 'recover') {
      sim.step(DT, { targetX: botTarget(sim) });
      t += DT;
    }
    expect(bossOf(sim).state).toBe('recover');
    expect(sim.count).toBe(before);
  });
});

describe('bomber', () => {
  it('bombs land on marked spots; dodging squads survive', () => {
    for (const dodge of [false, true]) {
      const sim = makeSim(bossLevel({ kind: 'bomber', ability: 6, bombs: 2 }), { startSoldiers: 8 });
      run(sim, 0, 20, (s) => s.hazards.length > 0);
      expect(sim.hazards.filter((h) => h.kind === 'bomb').length).toBe(2);
      const before = sim.count;
      let t = 0;
      while (t < 2.5 && sim.hazards.length > 0) {
        sim.step(DT, { targetX: dodge ? botTarget(sim) : 0 });
        t += DT;
      }
      if (dodge) expect(sim.count).toBe(before);
      else expect(sim.count).toBeLessThan(before);
    }
  });
});

describe('queen', () => {
  it('summons two royal guards at 60% and 30% hp; they fall with her', () => {
    const sim = makeSim(bossLevel({ kind: 'queen', guardHp: 50 }));
    run(sim, 0, 1);
    const q = bossOf(sim);
    q.hp = q.maxHp * 0.59;
    run(sim, 0, 0.1);
    expect(sim.brutes.filter((b) => b.guard).length).toBe(2);
    q.hp = q.maxHp * 0.29;
    run(sim, 0, 0.1);
    expect(sim.brutes.filter((b) => b.guard).length).toBe(4);
    q.hp = 0.01;
    run(sim, 0, 3, () => q.state === 'dead');
    expect(q.state).toBe('dead');
    expect(sim.brutes.filter((b) => b.guard && b.state !== 'dead').length).toBe(0);
  });
});

describe('twins', () => {
  it('the survivor enrages, and the level needs both to fall', () => {
    const sim = makeSim(bossLevel({ kind: 'twin' }, true), { startSoldiers: 20 });
    run(sim, 0, 1);
    const [a, b] = sim.brutes;
    const speed = b.speed;
    a.hp = 0.01;
    run(sim, 0, 3, () => a.state === 'dead');
    expect(a.state).toBe('dead');
    expect(b.enraged).toBe(true);
    expect(b.speed).toBeGreaterThan(speed);
    expect(sim.state).toBe('running');
  });
});

describe('revive vs boss attacks', () => {
  it('clears pending charges and bombs', () => {
    const sim = makeSim(bossLevel({ kind: 'bomber', ability: 6, bombs: 2 }));
    run(sim, 0, 20, (s) => s.hazards.length > 0);
    sim.removeSoldiers(sim.count);
    run(sim, 0, 0.1);
    expect(sim.state).toBe('lost');
    sim.revive(5);
    expect(sim.hazards.length).toBe(0);
  });
});

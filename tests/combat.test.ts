import { describe, expect, it } from 'vitest';
import { CAGE_X } from '../src/sim/constants';
import type { PackDef } from '../src/sim/types';
import { emptyLevel, makeSim, run } from './helpers';

function packDef(extra: Partial<PackDef>): PackDef {
  return {
    x: 0,
    z: 20,
    w: 4,
    l: 4,
    count: 30,
    armored: 0,
    runners: 0,
    speed: 3,
    hp: 1,
    armorHp: 3,
    trigger: 0,
    ...extra,
  };
}

describe('sim: enemies', () => {
  it('spawns packs dormant until their trigger', () => {
    const sim = makeSim(emptyLevel(300, { packs: [packDef({ z: 80, trigger: 50 })] }));
    expect(sim.aliveEnemies).toBe(30);
    run(sim, 0, 1);
    expect(sim.groups[0].active).toBe(false);
    run(sim, 0, 15, (s) => s.groups[0].active);
    expect(sim.groups[0].active).toBe(true);
    expect(sim.cz).toBeGreaterThanOrEqual(50);
  });

  it('bullets kill enemies and award coins', () => {
    const sim = makeSim(emptyLevel(300, { packs: [packDef({ count: 20, z: 22 })] }), { startSoldiers: 20 });
    run(sim, 0, 20, (s) => s.aliveEnemies === 0);
    expect(sim.aliveEnemies).toBe(0);
    expect(sim.stats.kills).toBe(20);
    expect(sim.stats.coins).toBe(20);
  });

  it('enemies that reach the squad trade 1:1 with soldiers', () => {
    const sim = makeSim(emptyLevel(300, { packs: [packDef({ count: 12, z: 6, hp: 500 })] }), { startSoldiers: 30 });
    run(sim, 0, 12, (s) => s.aliveEnemies === 0);
    expect(sim.aliveEnemies).toBe(0);
    expect(sim.count).toBe(18);
    expect(sim.stats.soldiersLost).toBe(12);
  });

  it('the squad holds position while enemies are close', () => {
    const sim = makeSim(emptyLevel(300, { packs: [packDef({ count: 40, z: 14, hp: 50, speed: 0.5 })] }), {
      startSoldiers: 5,
    });
    run(sim, 0, 3);
    expect(sim.halted).toBe(true);
    expect(sim.speed).toBeLessThan(0.5);
  });

  it('losing every soldier to the swarm loses the level', () => {
    const sim = makeSim(emptyLevel(300, { packs: [packDef({ count: 200, z: 8, hp: 1000 })] }), { startSoldiers: 5 });
    run(sim, 0, 20, (s) => s.state !== 'running');
    expect(sim.state).toBe('lost');
  });
});

describe('sim: barrels, brutes, cages', () => {
  it('a shot barrel explodes and clears nearby enemies', () => {
    const sim = makeSim(
      emptyLevel(300, {
        packs: [packDef({ count: 40, z: 24, w: 3, l: 2, hp: 1000, speed: 0.01 })],
        barrels: [{ x: 0, z: 23.4 }],
      }),
      { startSoldiers: 10 },
    );
    run(sim, 0, 6, (s) => s.events.some((e) => e.type === 'explode'));
    expect(sim.events.some((e) => e.type === 'explode')).toBe(true);
    expect(sim.aliveEnemies).toBe(0);
  });

  it('a brute smashes several soldiers at once', () => {
    const sim = makeSim(emptyLevel(300, { brutes: [{ x: 0, z: 9, hp: 1e6, trigger: 0 }] }), { startSoldiers: 60 });
    run(sim, 0, 6, (s) => s.events.some((e) => e.type === 'bruteSmash'));
    const smash = sim.events.find((e) => e.type === 'bruteSmash');
    expect(smash).toBeDefined();
    expect(smash!.value).toBeGreaterThan(1);
    expect(sim.count).toBe(60 - smash!.value);
  });

  it('shooting a brute down awards coins', () => {
    const sim = makeSim(emptyLevel(300, { brutes: [{ x: 0, z: 25, hp: 30, trigger: 0 }] }), { startSoldiers: 20 });
    run(sim, 0, 10, (s) => s.brutes[0].state === 'dead');
    expect(sim.brutes[0].state).toBe('dead');
    expect(sim.stats.coins).toBeGreaterThan(0);
  });

  it('breaking a cage rescues its soldiers', () => {
    const sim = makeSim(emptyLevel(300, { cages: [{ x: -CAGE_X, z: 22, value: 12, hp: 20 }] }));
    run(sim, -CAGE_X, 10, (s) => !s.cages[0].alive);
    expect(sim.cages[0].alive).toBe(false);
    expect(sim.count).toBe(17);
    expect(sim.stats.rescued).toBe(12);
  });
});

describe('sim: boss', () => {
  const boss = { minions: 10, minionHp: 1, every: 1.5, speed: 3 };

  it('spawns minion waves and blocks the finish until it dies', () => {
    const sim = makeSim(emptyLevel(40, { brutes: [{ x: 0, z: 34, hp: 400, trigger: 0, boss }] }), { startSoldiers: 40 });
    run(sim, 0, 3);
    expect(sim.events.some((e) => e.type === 'bossSpawn')).toBe(true);
    expect(sim.groups.length).toBeGreaterThan(0);
    run(sim, 0, 60, (s) => s.state !== 'running');
    expect(sim.brutes[0].state).toBe('dead');
    expect(sim.state).toBe('won');
  });

  it('kills the remaining swarm when the boss falls', () => {
    // the boss starts out of bullet range so its first wave spawns before it can be hurt
    const sim = makeSim(emptyLevel(200, { brutes: [{ x: 0, z: 36, hp: 1e6, trigger: 0, boss: { ...boss, minions: 30, minionHp: 1000 } }] }), {
      startSoldiers: 20,
    });
    run(sim, 0, 2, (s) => s.aliveEnemies > 0);
    expect(sim.aliveEnemies).toBeGreaterThan(0);
    // pull the boss into range with almost no hp left; its minions are still far ahead
    sim.brutes[0].z = 14;
    sim.brutes[0].hp = 0.5;
    run(sim, 0, 2, (s) => s.brutes[0].state === 'dead');
    expect(sim.events.some((e) => e.type === 'bossDie')).toBe(true);
    expect(sim.aliveEnemies).toBe(0);
  });
});

describe('sim: regressions', () => {
  it('boss waves still spawn when enemy slots are nearly exhausted (dead slots are reused)', () => {
    const big = packDef({ z: 150, w: 8, l: 200, count: 5990, trigger: 1e9 });
    const sim = makeSim(
      emptyLevel(400, {
        packs: [big],
        brutes: [{ x: 0, z: 60, hp: 1e6, trigger: 0, boss: { minions: 40, minionHp: 1, every: 1, speed: 3 } }],
      }),
    );
    // simulate a long fight that already killed most of the swarm
    const g = sim.groups[0];
    for (let j = g.start; j < g.end - 100; j++) sim.estate[j] = 2;
    sim.aliveEnemies -= g.end - 100 - g.start;
    g.alive = 100;
    run(sim, 0, 2.5, (s) => s.events.some((e) => e.type === 'bossSpawn'));
    const spawn = sim.events.find((e) => e.type === 'bossSpawn');
    expect(spawn?.value).toBe(40);
    expect(sim.groups[0].alive).toBe(100);
    expect(sim.aliveEnemies).toBe(140);
  });

  it('bullets still in flight after a defeat do not grant rewards', () => {
    const sim = makeSim(emptyLevel(200, { crates: [{ x: 0, z: 10, kind: 'soldier', value: 5, hp: 1 }] }), {
      startSoldiers: 10,
    });
    run(sim, 0, 0.6);
    expect(sim.bCount).toBeGreaterThan(0);
    sim.removeSoldiers(sim.count);
    run(sim, 0, 2);
    expect(sim.state).toBe('lost');
    expect(sim.count).toBe(0);
  });
});

describe('sim: revive', () => {
  it('a defeated squad can continue: soldiers come back and the area is cleared', () => {
    const sim = makeSim(emptyLevel(300, { packs: [packDef({ count: 120, z: 8, w: 6, l: 12, hp: 1000 })] }), {
      startSoldiers: 5,
    });
    run(sim, 0, 20, (s) => s.state === 'lost');
    expect(sim.state).toBe('lost');
    const before = sim.aliveEnemies;
    const added = sim.revive(20);
    expect(added).toBe(20);
    expect(sim.state).toBe('running');
    expect(sim.count).toBe(20);
    expect(sim.aliveEnemies).toBeLessThan(before);
    for (const g of sim.groups) {
      for (let j = g.start; j < g.end; j++) {
        if (sim.estate[j] !== 1) continue;
        expect(Math.hypot(sim.ex[j] - sim.cx, sim.ez[j] - sim.cz)).toBeGreaterThanOrEqual(12);
      }
    }
    expect(sim.events.some((e) => e.type === 'revive')).toBe(true);
  });

  it('revive does nothing unless the squad was defeated', () => {
    const sim = makeSim(emptyLevel(100));
    expect(sim.revive(10)).toBe(0);
    expect(sim.count).toBe(5);
  });
});

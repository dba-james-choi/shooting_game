/// <reference types="node" />
import { writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { BASE_FIRE_RATE } from '../src/sim/constants';
import { createBot } from '../src/sim/bot';
import { generateLevel } from '../src/sim/level';
import { Sim } from '../src/sim/sim';
import { damageMul, expectedUpgrades, rateMul, startSoldiers } from '../src/sim/upgrades';

const VERBOSE = !!process.env.BALANCE;
const MAX_LEVEL = Number(process.env.BALANCE_LEVELS ?? 3);
const SEEDS = Number(process.env.BALANCE_SEEDS ?? 2);
const SKILL = Number(process.env.BALANCE_SKILL ?? 0.5);

/** Plays a level with a casual-skill bot that owns the upgrades the generator expects at that level. */
function playLevel(L: number, seed: number) {
  const lvl = generateLevel(L);
  const u = expectedUpgrades(L);
  const sim = new Sim(
    lvl,
    { startSoldiers: Math.round(startSoldiers(u)), fireRate: BASE_FIRE_RATE * rateMul(u), damage: damageMul(u) },
    seed,
  );
  const bot = createBot(SKILL, seed * 13 + L);
  let t = 0;
  while (sim.state === 'running' && t < 420) {
    sim.step(1 / 60, { targetX: bot(sim) });
    sim.events.length = 0;
    sim.deathCount = 0;
    sim.hitCount = 0;
    t += 1 / 60;
  }
  return { lvl, sim, t };
}

describe('balance (autopilot)', () => {
  it('early levels are beatable by a casual player with expected upgrades', () => {
    const rows: string[] = [];
    const wins = new Map<number, number>();
    for (let L = 1; L <= MAX_LEVEL; L++) {
      for (let seed = 1; seed <= SEEDS; seed++) {
        const { lvl, sim, t } = playLevel(L, seed);
        if (sim.state === 'won') wins.set(L, (wins.get(L) ?? 0) + 1);
        const enemies = lvl.packs.reduce((a, p) => a + p.count, 0);
        rows.push(
          `L${L} s${seed} enemies=${enemies} -> ${sim.state} t=${t.toFixed(0)}s count=${sim.count} ` +
            `max=${sim.stats.maxSoldiers} lost=${sim.stats.soldiersLost} kills=${sim.stats.kills}`,
        );
      }
    }
    if (VERBOSE) writeFileSync(process.env.BALANCE_OUT ?? 'balance-report.txt', rows.join('\n') + '\n');
    for (let L = 1; L <= Math.min(3, MAX_LEVEL); L++) expect(wins.get(L) ?? 0, `level ${L} wins`).toBe(SEEDS);
  }, 600000);
});

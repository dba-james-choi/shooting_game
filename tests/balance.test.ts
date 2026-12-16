/// <reference types="node" />
import { writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { botTarget } from '../src/sim/bot';
import { generateLevel } from '../src/sim/level';
import { Sim } from '../src/sim/sim';

const VERBOSE = !!process.env.BALANCE;
const MAX_LEVEL = Number(process.env.BALANCE_LEVELS ?? 6);

function playLevel(L: number, startSoldiers: number, fireRate = 2.5, damage = 1) {
  const lvl = generateLevel(L);
  const sim = new Sim(lvl, { startSoldiers, fireRate, damage }, 1);
  let t = 0;
  let atHorde = -1;
  while (sim.state === 'running' && t < 400) {
    if (atHorde < 0 && lvl.hordeZ !== undefined && sim.cz >= lvl.hordeZ) atHorde = sim.count;
    sim.step(1 / 60, { targetX: botTarget(sim) });
    sim.events.length = 0;
    sim.deathCount = 0;
    sim.hitCount = 0;
    t += 1 / 60;
  }
  return { lvl, sim, t, atHorde };
}

describe('balance (autopilot)', () => {
  it('early levels are beatable by the autopilot without upgrades', () => {
    const rows: string[] = [];
    const results: { L: number; state: string }[] = [];
    for (let L = 1; L <= MAX_LEVEL; L++) {
      const t0 = performance.now();
      const { lvl, sim, t, atHorde } = playLevel(L, 5);
      const ms = performance.now() - t0;
      const enemies = lvl.packs.reduce((a, p) => a + p.count, 0);
      rows.push(
        `L${L} len=${lvl.length} enemies=${enemies} brutes=${lvl.brutes.length} exp=${lvl.expectedSquad} atHorde=${atHorde} -> ${sim.state} ` +
          `t=${t.toFixed(0)}s count=${sim.count} max=${sim.stats.maxSoldiers} lost=${sim.stats.soldiersLost} kills=${sim.stats.kills} ` +
          `ms/step=${(ms / (t * 60)).toFixed(3)}`,
      );
      results.push({ L, state: sim.state });
    }
    if (VERBOSE) writeFileSync(process.env.BALANCE_OUT ?? 'balance-report.txt', rows.join('\n') + '\n');
    for (const r of results) if (r.L <= 3) expect(r.state, `level ${r.L}`).toBe('won');
  }, 600000);
});

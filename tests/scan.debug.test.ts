/// <reference types="node" />
import { writeFileSync } from 'node:fs';
import { it } from 'vitest';
import { botTarget } from '../src/sim/bot';
import { generateLevel, type Tuning } from '../src/sim/level';
import { Sim } from '../src/sim/sim';

function play(L: number, tune: Partial<Tuning>, start = 5) {
  const lvl = generateLevel(L, tune);
  const sim = new Sim(lvl, { startSoldiers: start, fireRate: 2.5, damage: 1 }, 1);
  let t = 0;
  let atHorde = -1;
  while (sim.state === 'running' && t < 400) {
    if (atHorde < 0 && lvl.hordeZ !== undefined && sim.cz >= lvl.hordeZ) atHorde = sim.count;
    sim.step(1 / 60, { targetX: botTarget(sim) });
    sim.events.length = 0;
    t += 1 / 60;
  }
  return { sim, atHorde, lvl };
}

it.skipIf(!process.env.SCAN)('scan', () => {
  const out: string[] = [];
  const levels = (process.env.SCAN_LEVELS ?? '1,2,3,4,5,6').split(',').map(Number);
  const key = (process.env.SCAN_KEY ?? 'hordeBase') as keyof Tuning;
  const vals = (process.env.SCAN_VALS ?? '8,12,16,20,24').split(',').map(Number);
  const fixed = JSON.parse(process.env.SCAN_FIXED ?? '{}') as Partial<Tuning>;
  for (const L of levels) {
    const cells: string[] = [];
    for (const v of vals) {
      const { sim, atHorde } = play(L, { ...fixed, [key]: v });
      cells.push(`${key}=${v}:${sim.state === 'won' ? 'W' : 'L'} h=${atHorde} end=${sim.count} lost=${sim.stats.soldiersLost}`);
    }
    out.push(`L${L} | ${cells.join(' | ')}`);
  }
  writeFileSync(process.env.SCAN_OUT ?? 'scan.txt', out.join('\n') + '\n');
}, 900000);

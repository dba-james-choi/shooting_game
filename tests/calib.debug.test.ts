/// <reference types="node" />
import { writeFileSync } from 'node:fs';
import { it } from 'vitest';
import { BASE_FIRE_RATE } from '../src/sim/constants';
import { createBot } from '../src/sim/bot';
import { generateLevel } from '../src/sim/level';
import { Sim } from '../src/sim/sim';
import { damageMul, expectedUpgrades, rateMul, startSoldiers } from '../src/sim/upgrades';

it.skipIf(!process.env.CALIB)('calibrate expected squad', () => {
  const skill = Number(process.env.CALIB_SKILL ?? 0.5);
  const out: string[] = [];
  const ratios = new Map<string, number[]>();
  for (let L = Number(process.env.CALIB_FROM ?? 1); L <= Number(process.env.CALIB_LEVELS ?? 12); L++) {
    const lvl = generateLevel(L);
    const u = expectedUpgrades(L);
    for (let seed = 1; seed <= 3; seed++) {
      const sim = new Sim(lvl, { startSoldiers: Math.round(startSoldiers(u)), fireRate: BASE_FIRE_RATE * rateMul(u), damage: damageMul(u) }, seed);
      const bot = createBot(skill, seed * 13 + L);
      const secs = lvl.sections ?? [];
      let si = 0;
      const row: string[] = [];
      let t = 0;
      while (sim.state === 'running' && t < 420) {
        while (si < secs.length && sim.cz >= secs[si].z) {
          const r = sim.count / Math.max(1, secs[si].expected);
          row.push(`${secs[si].kind}:${sim.count}/${secs[si].expected}`);
          const k = secs[si].kind;
          if (!ratios.has(k)) ratios.set(k, []);
          ratios.get(k)!.push(r);
          si++;
        }
        sim.step(1 / 60, { targetX: bot(sim) });
        sim.events.length = 0;
        sim.deathCount = 0;
        sim.hitCount = 0;
        t += 1 / 60;
      }
      out.push(`L${L} s${seed} ${sim.state} end=${sim.count} | ${row.join(' ')}`);
    }
  }
  out.push('--- mean actual/expected by section kind');
  for (const [k, v] of ratios) out.push(`${k}: ${(v.reduce((a, b) => a + b, 0) / v.length).toFixed(2)} (n=${v.length})`);
  writeFileSync(process.env.CALIB_OUT ?? 'calib.txt', out.join('\n') + '\n');
}, 3_600_000);

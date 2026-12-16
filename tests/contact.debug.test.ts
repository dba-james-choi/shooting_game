/// <reference types="node" />
import { writeFileSync } from 'node:fs';
import { it } from 'vitest';
import { botTarget } from '../src/sim/bot';
import { generateLevel } from '../src/sim/level';
import { Sim } from '../src/sim/sim';

it.skipIf(!process.env.CONTACT)('contact trace', () => {
  const L = Number(process.env.CONTACT);
  const lvl = generateLevel(L, process.env.HB ? { hordeBase: Number(process.env.HB) } : {});
  const sim = new Sim(lvl, { startSoldiers: 5, fireRate: 2.5, damage: 1 }, 1);
  const out: string[] = [];
  let t = 0;
  let next = 0;
  while (sim.state === 'running' && t < 400) {
    sim.step(1 / 60, { targetX: botTarget(sim) });
    sim.events.length = 0;
    t += 1 / 60;
    if (lvl.hordeZ !== undefined && sim.cz > lvl.hordeZ - 2 && t >= next) {
      next = t + 0.5;
      let minD = Infinity;
      let near = 0;
      let minAhead = Infinity;
      for (const g of sim.groups) {
        if (!g.active) continue;
        for (let j = g.start; j < g.end; j++) {
          if (sim.estate[j] !== 1) continue;
          const ahead = sim.ez[j] - sim.cz;
          if (ahead < minAhead) minAhead = ahead;
          if (ahead < 15) near++;
          for (let i = 0; i < sim.count; i++) {
            const d = Math.hypot(sim.sx[i] - sim.ex[j], sim.sz[i] - sim.ez[j]);
            if (d < minD) minD = d;
          }
        }
      }
      let vzSum = 0;
      let vzN = 0;
      for (const g of sim.groups) {
        if (!g.active) continue;
        for (let j = g.start; j < g.end; j++) {
          if (sim.estate[j] !== 1) continue;
          vzSum += sim.evz[j];
          vzN++;
        }
      }
      out.push(`avgVz=${(vzSum / Math.max(1, vzN)).toFixed(2)} t=${t.toFixed(1)} cz=${sim.cz.toFixed(1)} halted=${sim.halted} count=${sim.count} alive=${sim.aliveEnemies} near15=${near} minAhead=${minAhead.toFixed(1)} minDist=${minD.toFixed(2)} halfDepth=${sim.shape.halfDepth.toFixed(1)} bullets=${sim.bCount}`);
    }
  }
  writeFileSync(process.env.CONTACT_OUT ?? 'contact.txt', out.join('\n'));
});

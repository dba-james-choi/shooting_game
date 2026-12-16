/// <reference types="node" />
import { writeFileSync } from 'node:fs';
import { it } from 'vitest';
import { botTarget } from '../src/sim/bot';
import { generateLevel } from '../src/sim/level';
import { Sim } from '../src/sim/sim';

it.skipIf(!process.env.TRACE)('trace', () => {
  const L = Number(process.env.TRACE);
  const lvl = generateLevel(L);
  const out: string[] = [];
  out.push(`packs: ${lvl.packs.map((p) => `z=${p.z.toFixed(0)} n=${p.count} w=${p.w.toFixed(1)} l=${p.l.toFixed(1)}`).join(' | ')}`);
  out.push(`gates: ${lvl.gates.map((g) => `z=${g.z} L=${g.left.kind}${g.left.value} R=${g.right.kind}${g.right.value}`).join(' | ')}`);
  out.push(`crates: ${lvl.crates.length} first z=${lvl.crates[0]?.z} hp=${lvl.crates.slice(0, 12).map((c) => c.hp).join(',')}`);
  const sim = new Sim(lvl, { startSoldiers: 5, fireRate: 2.5, damage: 1 }, 1);
  let t = 0;
  let lastLog = -1;
  let sec = 0;
  const secs = lvl.sections ?? [];
  while (sim.state === 'running' && t < 400) {
    while (sec < secs.length && sim.cz >= secs[sec].z) {
      out.push(`SECTION ${secs[sec].kind} z=${secs[sec].z.toFixed(0)} expected=${secs[sec].expected} actual=${sim.count}`);
      sec++;
    }
    sim.step(1 / 60, { targetX: botTarget(sim) });
    for (const e of sim.events) if (e.type !== 'soldierDie' && e.type !== 'join') out.push(`t=${t.toFixed(1)} ${e.type} v=${e.value} z=${e.z.toFixed(0)} tag=${e.tag}`);
    sim.events.length = 0;
    t += 1 / 60;
    if (Math.floor(t) !== lastLog) {
      lastLog = Math.floor(t);
      out.push(`  t=${lastLog} cz=${sim.cz.toFixed(1)} cx=${sim.cx.toFixed(1)} count=${sim.count} halted=${sim.halted} alive=${sim.aliveEnemies} kills=${sim.stats.kills}`);
    }
  }
  out.push(`END ${sim.state} t=${t.toFixed(1)}`);
  writeFileSync(process.env.TRACE_OUT ?? 'trace.txt', out.join('\n'));
});

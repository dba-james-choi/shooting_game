/// <reference types="node" />
import { writeFileSync } from 'node:fs';
import { it } from 'vitest';
import { generateLevel } from '../src/sim/level';

it.skipIf(!process.env.PEEK)('peek', () => {
  const out: string[] = [];
  for (const hb of [6, 20]) {
    const lvl = generateLevel(Number(process.env.PEEK), { hordeBase: hb });
    out.push(`hordeBase=${hb} exp=${lvl.expectedSquad} hordeZ=${lvl.hordeZ} len=${lvl.length}`);
    for (const p of lvl.packs) out.push(`  pack z=${p.z.toFixed(0)} trig=${p.trigger.toFixed(0)} n=${p.count} w=${p.w.toFixed(1)} l=${p.l.toFixed(1)} hp=${p.hp} spd=${p.speed}`);
    out.push(`  sections ${JSON.stringify(lvl.sections)}`);
  }
  writeFileSync(process.env.PEEK_OUT ?? 'peek.txt', out.join('\n'));
});

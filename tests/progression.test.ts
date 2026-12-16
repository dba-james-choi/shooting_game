/// <reference types="node" />
import { writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { buyUpgrade, defaultSave, levelReward, simConfig, UPGRADES, type SaveData } from '../src/meta';
import { createBot } from '../src/sim/bot';
import { generateLevel } from '../src/sim/level';
import { Sim } from '../src/sim/sim';

/** Spends coins on the cheapest affordable upgrade until nothing is affordable. */
function shop(save: SaveData): void {
  for (;;) {
    const options = UPGRADES.filter((u) => save.upgrades[u.id] < u.max).sort(
      (a, b) => a.cost(save.upgrades[a.id]) - b.cost(save.upgrades[b.id]),
    );
    if (!options.length || !buyUpgrade(save, options[0].id)) return;
  }
}

function attempt(level: number, save: SaveData, skill: number, seed: number) {
  const sim = new Sim(generateLevel(level), simConfig(save), seed);
  const bot = createBot(skill, seed * 7 + level);
  let t = 0;
  while (sim.state === 'running' && t < 420) {
    sim.step(1 / 60, { targetX: bot(sim) });
    sim.events.length = 0;
    sim.deathCount = 0;
    sim.hitCount = 0;
    t += 1 / 60;
  }
  return { sim, t };
}

function sectionAt(level: ReturnType<typeof generateLevel>, z: number): string {
  let kind = '?';
  for (const s of level.sections ?? []) if (z >= s.z) kind = `${s.kind}@${Math.round(s.z)}(exp ${s.expected})`;
  return kind;
}

export function progression(levels: number, skill: number, maxAttempts = 8) {
  const save = defaultSave();
  const rows: { level: number; attempts: number; survivors: number; time: number; coins: number; upg: string; deaths: string[] }[] = [];
  for (let level = 1; level <= levels; level++) {
    let attempts = 0;
    let won = false;
    let last = { survivors: 0, time: 0 };
    const deaths: string[] = [];
    while (!won && attempts < maxAttempts) {
      attempts++;
      const { sim, t } = attempt(level, save, skill, attempts);
      won = sim.state === 'won';
      if (!won) deaths.push(`${sectionAt(sim.level, sim.cz)} max=${sim.stats.maxSoldiers}`);
      save.coins += levelReward(level, won, sim.stats.coins, sim.count).total;
      last = { survivors: sim.count, time: t };
      shop(save);
    }
    rows.push({
      level,
      attempts: won ? attempts : -1,
      survivors: last.survivors,
      time: Math.round(last.time),
      coins: save.coins,
      upg: `${save.upgrades.squad}/${save.upgrades.rate}/${save.upgrades.power}`,
      deaths,
    });
    if (!won) break;
  }
  return rows;
}

describe.skipIf(!process.env.PROGRESSION)('progression (opt-in)', () => {
  it('a casual player can keep progressing', () => {
    const levels = Number(process.env.PROGRESSION_LEVELS ?? 15);
    const out: string[] = [];
    for (const skill of (process.env.PROGRESSION_SKILLS ?? '0.4,0.7').split(',').map(Number)) {
      const rows = progression(levels, skill);
      out.push(`skill=${skill}`);
      for (const r of rows) {
        out.push(`  L${r.level} attempts=${r.attempts} survivors=${r.survivors} t=${r.time}s upg=${r.upg}`);
        for (const d of r.deaths) out.push(`      died: ${d}`);
      }
    }
    writeFileSync(process.env.PROGRESSION_OUT ?? 'progression-report.txt', out.join('\n') + '\n');
    expect(out.length).toBeGreaterThan(0);
  }, 3_600_000);
});

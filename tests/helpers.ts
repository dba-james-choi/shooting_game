import { BASE_DAMAGE, BASE_FIRE_RATE } from '../src/sim/constants';
import { Sim } from '../src/sim/sim';
import type { LevelDef, SimConfig } from '../src/sim/types';

export const DT = 1 / 60;

export function emptyLevel(length = 120, extra: Partial<LevelDef> = {}): LevelDef {
  return { index: 1, length, crates: [], gates: [], packs: [], barrels: [], brutes: [], cages: [], boss: false, ...extra };
}

export function makeSim(level: LevelDef, cfg: Partial<SimConfig> = {}): Sim {
  return new Sim(level, { startSoldiers: 5, fireRate: BASE_FIRE_RATE, damage: BASE_DAMAGE, ...cfg }, 1);
}

/** Steps the sim with a fixed target x until `until` returns true or `maxSeconds` elapse. */
export function run(sim: Sim, targetX: number, maxSeconds: number, until?: (s: Sim) => boolean): number {
  let t = 0;
  while (t < maxSeconds) {
    sim.step(DT, { targetX });
    t += DT;
    if (until && until(sim)) break;
  }
  return t;
}

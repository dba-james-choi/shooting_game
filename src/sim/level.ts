import { Rng, hashInt } from '../core/rng';
import { CRATE_X } from './constants';
import type { CrateKind, GateSideDef, LevelDef } from './types';

type Beat = 'crates' | 'gate';

/** Procedurally builds level `index` (1-based). Same index -> same level. */
export function generateLevel(index: number): LevelDef {
  const rng = new Rng(hashInt(index * 7919 + 17));
  const d = index - 1;
  const lvl: LevelDef = { index, length: 0, crates: [], gates: [], boss: index % 5 === 0 };

  let z = 16;
  for (const beat of planBeats(index, rng)) {
    if (beat === 'crates') z = placeCrateRun(lvl, z, rng, d);
    else z = placeGates(lvl, z, rng, d);
  }
  lvl.length = Math.round(z + 18);
  return lvl;
}

function planBeats(index: number, rng: Rng): Beat[] {
  const beats: Beat[] = ['crates', 'gate'];
  const extra = 2 + Math.min(3, Math.floor(index / 2));
  for (let i = 0; i < extra; i++) beats.push(rng.chance(0.6) ? 'crates' : 'gate');
  beats.push('crates');
  return beats;
}

function placeCrateRun(lvl: LevelDef, z: number, rng: Rng, d: number): number {
  const both = rng.chance(0.35);
  const side = rng.sign();
  const n = 7 + rng.int(0, 4);
  const spacing = 2.5;
  for (let i = 0; i < n; i++) {
    const cz = z + i * spacing;
    const hp = Math.round(2 + d * 0.6 + i * 0.35);
    const value = d >= 4 && i % 4 === 3 ? 2 : 1;
    if (both) {
      lvl.crates.push({ x: -CRATE_X, z: cz, kind: 'soldier', value, hp });
      lvl.crates.push({ x: CRATE_X, z: cz, kind: 'soldier', value, hp });
    } else {
      lvl.crates.push({ x: side * CRATE_X, z: cz, kind: 'soldier', value, hp });
    }
  }
  if (rng.chance(0.55)) {
    const kinds: CrateKind[] = ['rate', 'rate', 'power', 'power', 'multi'];
    const kind = rng.pick(kinds);
    const pSide = both ? rng.sign() : side;
    lvl.crates.push({ x: pSide * CRATE_X, z: z + n * spacing + 1, kind, value: 1, hp: 10 + 4 * d });
  }
  return z + n * spacing + 12;
}

function placeGates(lvl: LevelDef, z: number, rng: Rng, d: number): number {
  const perHit = Math.round(6 + 2.5 * d);
  const add = (value: number): GateSideDef => ({ kind: 'add', value, perHit });
  const mul = (value: number): GateSideDef => ({ kind: 'mul', value, perHit: 0 });
  const templates: Array<() => [GateSideDef, GateSideDef]> = [
    () => [add(rng.int(3, 6) + d * 2), mul(2)],
    () => [add(-(rng.int(4, 8) + d * 3)), add(rng.int(2, 5) + d)],
    () => [mul(2), add(-(rng.int(5, 9) + d * 3))],
    () => [add(rng.int(1, 4) + d), add(rng.int(1, 4) + d)],
  ];
  let [a, b] = rng.pick(templates)();
  if (rng.chance(0.5)) [a, b] = [b, a];
  lvl.gates.push({ z: z + 4, left: a, right: b });
  return z + 18;
}

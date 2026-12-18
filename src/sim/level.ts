import { clamp } from '../core/math';
import { Rng, hashInt } from '../core/rng';
import { BASE_FIRE_RATE, CAGE_X, CRATE_HW, CRATE_X, ENEMY_KINDS, FIT_FROM_LEVEL, LANE_HALF, MAX_ENEMIES, MAX_SOLDIERS } from './constants';
import type { BossDef, BossKind, CrateKind, GateSideDef, LevelDef, PackDef } from './types';
import { damageMul, expectedUpgrades, rateMul, startSoldiers } from './upgrades';

type Beat = 'crates' | 'gate' | 'pack' | 'cage' | 'brute' | 'barrels';

export interface Difficulty {
  /** level - 1 */
  d: number;
  speed: number;
  armored: number;
  runners: number;
  hp: number;
  armorHp: number;
}

export function difficulty(index: number): Difficulty {
  const d = Math.max(0, index - 1);
  return {
    d,
    speed: Math.min(4.4, 3.2 + 0.06 * d),
    armored: d >= 1 ? clamp(0.08 + 0.05 * (d - 1), 0, 0.55) : 0,
    runners: clamp(0.06 + 0.03 * d, 0, 0.3),
    hp: 1,
    armorHp: 3,
  };
}

/**
 * Generation context. `squad` is the squad size a decent player is expected to have at the
 * current point of the level; enemy groups are sized relative to it so difficulty stays smooth.
 */
interface Ctx {
  rng: Rng;
  D: Difficulty;
  budget: number;
  squad: number;
  gates: number;
  tune: Tuning;
  /** Damage per second of one expected soldier (fire rate x damage with expected upgrades). */
  fire: number;
  /** Expected starting squad. */
  base: number;
  /** Expected upgrade level per stat. */
  u: number;
}

/** Balancing knobs (exposed so tests can scan them). */
export interface Tuning {
  /** Enemies per expected soldier: base and per-level growth. */
  packBase: number;
  packGrow: number;
  hordeBase: number;
  hordeGrow: number;
  /**
   * Pressure = enemy arrival rate / expected squad kill rate. Above 1 the swarm out-runs the
   * squad's fire and reaches it. Enemy HP is derived from it.
   */
  packPressure: number;
  hordePressure: number;
  pressureGrow: number;
}

export const DEFAULT_TUNING: Tuning = {
  packBase: 2.5,
  packGrow: 0.3,
  hordeBase: 8,
  hordeGrow: 1,
  packPressure: 0.32,
  hordePressure: 0.5,
  pressureGrow: 0.028,
};

const packRatio = (ctx: Ctx) => ctx.tune.packBase + ctx.tune.packGrow * ctx.D.d;
const hordeRatio = (ctx: Ctx) => ctx.tune.hordeBase + ctx.tune.hordeGrow * ctx.D.d;

/** Distance from a section's start (its trigger) to the front of its enemies. */
const ENGAGE = 24;
/** Crates per side along the final horde. */
const HORDE_COLUMN = 14;
/**
 * Enemy-count caps. Past them, groups get tougher instead of longer, and the final horde always
 * keeps its share of the enemy budget (otherwise late levels vary wildly with what is left).
 */
const MAX_PACK = 650;
const MAX_HORDE = 2200;

/** Procedurally builds level `index` (1-based). Same index -> same level. */
/** Difficulty stops growing past this level (later levels still get unique layouts). */
export const MAX_DIFFICULTY_LEVEL = 60;

export function generateLevel(index: number, tuning: Partial<Tuning> = {}): LevelDef {
  index = Math.max(1, Math.floor(index) || 1);
  const rng = new Rng(hashInt(index * 7919 + 17));
  const D = difficulty(Math.min(index, MAX_DIFFICULTY_LEVEL));
  const lvl: LevelDef = {
    index,
    length: 0,
    crates: [],
    gates: [],
    packs: [],
    barrels: [],
    brutes: [],
    cages: [],
    boss: index % 5 === 0,
  };
  const tune = { ...DEFAULT_TUNING, ...tuning };
  const u = expectedUpgrades(Math.min(index, MAX_DIFFICULTY_LEVEL));
  const base = startSoldiers(u);
  const fire = BASE_FIRE_RATE * rateMul(u) * damageMul(u);
  const ctx: Ctx = { rng, D, budget: MAX_ENEMIES - 200, squad: base, gates: 0, tune, fire, base, u };

  // boss levels keep part of the enemy budget for the boss's runtime minion waves, and every level
  // keeps the final horde's share
  const reserve = lvl.boss ? 1200 : 0;
  ctx.budget -= reserve + MAX_HORDE;
  lvl.sections = [];
  let z = 14;
  lvl.sections.push({ z, kind: 'opening', expected: ctx.squad });
  z = crateRun(lvl, z, ctx, false, 0.8);
  for (const beat of planBeats(index, rng)) {
    lvl.sections.push({ z, kind: beat, expected: Math.round(ctx.squad) });
    switch (beat) {
      case 'crates':
        z = crateRun(lvl, z, ctx, true);
        break;
      case 'gate':
        z = gates(lvl, z, ctx);
        break;
      case 'pack':
        z = packBeat(lvl, z, ctx, false);
        break;
      case 'barrels':
        z = packBeat(lvl, z, ctx, true);
        break;
      case 'cage':
        z = cageBeat(lvl, z, ctx);
        break;
      case 'brute':
        z = bruteBeat(lvl, z, ctx);
        break;
    }
  }
  ctx.budget += MAX_HORDE;
  lvl.sections.push({ z, kind: 'horde', expected: Math.round(ctx.squad) });
  z = horde(lvl, z, ctx);
  if (lvl.boss) {
    lvl.sections.push({ z, kind: 'boss', expected: Math.round(ctx.squad) });
    z = bossBeat(lvl, z, ctx);
  }
  lvl.length = Math.round(z + 14);
  return lvl;
}

function planBeats(index: number, rng: Rng): Beat[] {
  const pool: Beat[] = ['gate', 'pack', 'crates', 'pack'];
  if (index >= 2) pool.push('cage', 'barrels');
  if (index >= 3) pool.push('brute');
  if (index >= 6) pool.push('brute', 'pack', 'gate');
  const n = 2 + Math.min(4, Math.floor((index + 1) / 2));
  const beats: Beat[] = ['gate'];
  let guard = 0;
  while (beats.length < n && guard++ < 100) {
    const b = rng.pick(pool);
    if (b === beats[beats.length - 1]) continue;
    beats.push(b);
  }
  if (!beats.includes('pack')) beats.splice(1, 0, 'pack');
  return beats;
}

/**
 * Crates are priced by "payback time": the seconds of fire a new soldier needs to repay the
 * damage spent on its crate (2.5 shots/s baseline). Deeper crates in a column cost more.
 */
function crateHp(ctx: Ctx, value: number, i: number, payback = Math.min(4.5, 2 + 0.2 * ctx.D.d)): number {
  return Math.max(2, Math.round(value * ctx.fire * payback * (1 + 0.08 * i)));
}

/** Crate rewards grow with the expected squad so late-game crates still matter (+1, +2, +3...). */
function crateValue(ctx: Ctx, i: number): number {
  const base = Math.max(1, Math.floor(ctx.squad / 25));
  return i % 4 === 3 && ctx.D.d >= 2 ? base + 1 : base;
}

function take(ctx: Ctx, n: number): number {
  const got = Math.max(0, Math.min(Math.round(n), ctx.budget));
  ctx.budget -= got;
  return got;
}

/**
 * Enemy HP such that a group arriving at `lineDensity` enemies per meter out-paces the expected
 * squad's kill rate by `pressure`.
 */
function enemyHp(ctx: Ctx, lineDensity: number, pressure: number, squad = ctx.squad): number {
  const D = ctx.D;
  const arrival = lineDensity * D.speed * 1.4; // enemies/s reaching a halted squad (charging)
  const avgMul = 1 + D.armored * (ENEMY_KINDS[1].hp - 1) + D.runners * (ENEMY_KINDS[2].hp - 1);
  const dps = (squad * ctx.fire) / avgMul; // damage/s the expected squad deals (per base-hp unit)
  // kill rate = dps / hp; pressure = arrival / kill rate  =>  hp = pressure * dps / arrival
  const hp = (pressure * dps) / arrival;
  return Math.max(D.hp, Math.round(hp * 10) / 10);
}

/** Builds a pack definition sized to `count`, centered at x with its near edge at z. */
function pack(
  ctx: Ctx,
  x: number,
  z: number,
  trigger: number,
  count: number,
  pressure: number,
  maxW = LANE_HALF * 2 - 1.4,
): PackDef {
  const D = ctx.D;
  const density = clamp(1.1 + count / 600, 1.1, 2.6);
  const w = clamp(Math.sqrt(count / density) * 1.25, 2.2, maxW);
  const l = Math.max(1.5, count / (w * density));
  const lim = LANE_HALF - 0.4 - w / 2;
  const hp = enemyHp(ctx, w * density, pressure, ctx.squad * lateFactor(D));
  return {
    x: clamp(x, -lim, lim),
    z,
    w,
    l,
    count,
    armored: D.armored,
    runners: D.runners,
    speed: D.speed,
    hp,
    armorHp: hp * ENEMY_KINDS[1].hp,
    trigger,
    expected: D.d + 1 >= FIT_FROM_LEVEL ? Math.round(ctx.squad) : undefined,
  };
}

// Pressure is relative to the squad's *nominal* dps; real fire is ~65% efficient (misses, overkill,
// back rows), so values well below 1 already make swarms reach the squad.
/**
 * Late-game correction measured with the progression bots: from about level 13 players reach the
 * final fights with fewer soldiers than the expected-squad model predicts (bigger, pricier crates and
 * gates get collected less completely), so the final horde and the boss are sized for a smaller squad.
 */
const lateFactor = (D: Difficulty) => (D.d < 12 ? 1 : Math.max(0.45, 1 - 0.035 * (D.d - 12)));

const packP = (ctx: Ctx) => Math.min(0.52, ctx.tune.packPressure + ctx.tune.pressureGrow * 0.75 * ctx.D.d);
const hordeP = (ctx: Ctx) =>
  Math.min(0.74 - 0.01 * Math.max(0, ctx.D.d - 18), ctx.tune.hordePressure + ctx.tune.pressureGrow * ctx.D.d);

/** A column of +N crates (sometimes on both sides) with an optional power-up and an optional pack. */
function crateRun(lvl: LevelDef, z: number, ctx: Ctx, withPack: boolean, payback?: number): number {
  const { rng, D } = ctx;
  const both = rng.chance(0.35);
  const side = rng.sign();
  const n = 8 + rng.int(0, 3);
  const spacing = 2.4;
  let gain = 0;
  for (let i = 0; i < n; i++) {
    const cz = z + 2 + i * spacing;
    const value = crateValue(ctx, i);
    const hp = crateHp(ctx, value, i, payback);
    gain += value;
    if (both) {
      lvl.crates.push({ x: -CRATE_X, z: cz, kind: 'soldier', value, hp });
      lvl.crates.push({ x: CRATE_X, z: cz, kind: 'soldier', value, hp });
    } else {
      lvl.crates.push({ x: side * CRATE_X, z: cz, kind: 'soldier', value, hp });
    }
  }
  setSquad(ctx, ctx.squad + gain * (both ? 1.4 : 0.85));
  const end = z + 2 + n * spacing;
  if (rng.chance(0.55)) {
    const kinds: CrateKind[] = ['rate', 'rate', 'power', 'power', 'multi'];
    const kind = rng.pick(kinds);
    const pSide = both ? rng.sign() : side;
    lvl.crates.push({ x: pSide * CRATE_X, z: end + 1, kind, value: 1, hp: Math.round((6 + 2.5 * D.d) * ctx.fire) });
  }
  let sectionEnd = end + 14;
  if (withPack && D.d >= 1) {
    const count = take(ctx, Math.min(MAX_PACK * 0.6, ctx.squad * packRatio(ctx) * 0.35));
    if (count > 0) {
      const p = pack(ctx, both ? 0 : -side * 1.8, z + ENGAGE, z + 2, count, packP(ctx) * 0.8, 4.5);
      lvl.packs.push(p);
      sectionEnd = Math.max(sectionEnd, p.z + p.l + 6);
    }
    setSquad(ctx, ctx.squad - count * 0.03);
  }
  return sectionEnd;
}

function gates(lvl: LevelDef, z: number, ctx: Ctx): number {
  const { rng } = ctx;
  // Gate values are fractions of the expected squad: a wrong pick hurts but rarely wipes the squad.
  const S = ctx.squad;
  const grow = Math.max(3, Math.round(S * 0.5));
  const perHit = Math.max(1, Math.round(8 * ctx.fire)); // ~4 s of expected fire to max a gate out
  const r = (f: number) => Math.max(1, Math.round(S * f));
  const add = (value: number): GateSideDef => ({ kind: 'add', value, perHit, max: Math.max(value, 0) + grow });
  const mul = (value: number): GateSideDef => ({ kind: 'mul', value, perHit: 0, max: value });
  const first = ctx.gates++ === 0;
  const friendly = first && ctx.D.d <= 1;
  const templates: Array<() => [GateSideDef, GateSideDef]> = friendly
    ? [() => [add(r(0.5)), mul(2)]]
    : first
    ? [() => [add(r(0.5)), mul(2)], () => [mul(2), add(-r(0.5))]]
    : [
        () => [add(-r(0.4)), add(r(0.3))],
        () => [add(r(0.2)), add(r(0.3))],
        // both negative: pick (and shoot up) the lesser evil; mild enough not to gut the squad
        () => [add(-r(0.4)), add(-r(0.12))],
      ];
  let [a, b] = rng.pick(templates)();
  if (rng.chance(0.5)) [a, b] = [b, a];
  const gz = z + 18;
  lvl.gates.push({ z: gz, left: a, right: b });
  // players rarely have time to shoot a gate all the way up while crates and enemies compete
  const outcome = (g: GateSideDef) =>
    g.kind === 'mul' ? S * (g.value - 1) : Math.min(g.max, g.value + (g.max - g.value) * 0.2);
  setSquad(ctx, S + Math.max(outcome(a), outcome(b)));
  return gz + 6;
}

/** Updates the expected squad, keeping it inside what the sim allows. */
function setSquad(ctx: Ctx, v: number): void {
  ctx.squad = Math.min(MAX_SOLDIERS * 0.9, Math.max(ctx.base, v));
}

function sideCrates(lvl: LevelDef, ctx: Ctx, side: number, z: number, n: number): void {
  for (let i = 0; i < n; i++) {
    const value = crateValue(ctx, i);
    lvl.crates.push({ x: side * CRATE_X, z: z + i * 2.4, kind: 'soldier', value, hp: crateHp(ctx, value, i) });
    setSquad(ctx, ctx.squad + value);
  }
}

function packBeat(lvl: LevelDef, z: number, ctx: Ctx, barrels: boolean): number {
  const { rng, D } = ctx;
  const count = take(ctx, Math.min(MAX_PACK * (barrels ? 1.3 : 1), ctx.squad * packRatio(ctx) * (barrels ? 1.6 : 1)));
  if (count === 0) return z;
  const p = pack(ctx, rng.range(-2.5, 2.5), z + ENGAGE, z, count, packP(ctx));
  lvl.packs.push(p);
  sideCrates(lvl, ctx, p.x > 0 ? -1 : 1, z + 2, 5 + rng.int(0, 2));
  if (barrels) {
    const nb = 2 + (D.d >= 6 ? 1 : 0);
    for (let i = 0; i < nb; i++) {
      lvl.barrels.push({ x: clamp(p.x + (i - (nb - 1) / 2) * 2.4, -LANE_HALF + 0.8, LANE_HALF - 0.8), z: p.z - 1.8 });
    }
    lvl.barrels.push({ x: p.x, z: p.z + p.l * 0.5 });
  }
  setSquad(ctx, ctx.squad - count * 0.02);
  return p.z + p.l + 6;
}

function cageBeat(lvl: LevelDef, z: number, ctx: Ctx): number {
  const { rng, D } = ctx;
  const side = rng.sign();
  const value = Math.max(4, Math.round(ctx.squad * 0.4));
  lvl.cages.push({ x: side * CAGE_X, z: z + 14, value, hp: Math.round((value * (1 + 0.2 * D.d) + 2.5) * ctx.fire) });
  const count = take(ctx, Math.min(MAX_PACK * 0.7, ctx.squad * packRatio(ctx) * 0.7));
  let end = z + 30;
  if (count > 0) {
    const p = pack(ctx, -side * 2.2, z + ENGAGE, z, count, packP(ctx), 5.5);
    lvl.packs.push(p);
    end = p.z + p.l + 6;
  }
  setSquad(ctx, ctx.squad + value - count * 0.02);
  return end;
}

function bruteBeat(lvl: LevelDef, z: number, ctx: Ctx): number {
  const { rng, D } = ctx;
  const nb = D.d >= 7 ? 2 : 1;
  const hp = Math.round((ctx.squad * lateFactor(D) * (0.8 + 0.05 * D.d) + 8) * ctx.fire);
  for (let i = 0; i < nb; i++) {
    lvl.brutes.push({
      x: nb === 1 ? rng.range(-2, 2) : i === 0 ? -2.4 : 2.4,
      z: z + ENGAGE - 2 + i * 3,
      hp,
      trigger: z,
      expected: D.d + 1 >= FIT_FROM_LEVEL ? Math.round(ctx.squad) : undefined,
    });
  }
  const count = take(ctx, Math.min(MAX_PACK * 0.5, ctx.squad * packRatio(ctx) * 0.5));
  let sectionEnd = z + ENGAGE + 16;
  if (count > 0) {
    const p = pack(ctx, 0, z + ENGAGE + 2, z, count, packP(ctx) * 0.8);
    lvl.packs.push(p);
    sectionEnd = Math.max(sectionEnd, p.z + p.l + 6);
  }
  sideCrates(lvl, ctx, rng.sign(), z + 2, 5);
  setSquad(ctx, ctx.squad - nb * 2 - count * 0.02);
  return sectionEnd;
}

/** Boss arena: a giant that spawns minion waves; a crate column on each side to keep growing. */
/** Boss rotation: every 5th level brings the next archetype, then the cycle repeats. */
export const BOSS_ORDER: readonly BossKind[] = ['warlord', 'charger', 'bomber', 'queen', 'twin'];

export function bossKindFor(index: number): BossKind {
  const n = Math.max(1, Math.floor(index / 5));
  return BOSS_ORDER[(n - 1) % BOSS_ORDER.length];
}

function bossBeat(lvl: LevelDef, z: number, ctx: Ctx): number {
  const { D } = ctx;
  const kind = bossKindFor(lvl.index);
  // Bosses are sized for a player whose upgrades lag the expectation a little: players spend unevenly
  // across stats, and a boss that only a perfectly upgraded squad can beat becomes a wall.
  const lag = Math.max(0, ctx.u - 2);
  const dps = ctx.squad * lateFactor(D) * BASE_FIRE_RATE * rateMul(lag) * damageMul(lag);
  // seconds of that squad's nominal fire; minions soak bullets and the boss walks in after ~25 s,
  // so this must stay well below that
  const fight = 9 + 0.15 * D.d;
  const minions = Math.max(12, Math.round(ctx.squad * 0.25));
  const minionHp = Math.max(1, Math.round(enemyHp(ctx, 8, 0.42 + 0.012 * D.d) * 10) / 10);
  const hp = dps * fight;
  const every = Math.max(5, 6.5 - 0.07 * D.d);
  const base: BossDef = { kind, minions, minionHp, every, speed: D.speed, expected: Math.round(ctx.squad) };
  const bz = z + ENGAGE + 6;
  // each archetype trades raw hp / minions for its own threat
  if (kind === 'warlord') {
    lvl.brutes.push({ x: 0, z: bz, hp: Math.round(hp), trigger: z, boss: base });
  } else if (kind === 'charger') {
    const ability = Math.max(3.4, 4.8 - 0.03 * D.d);
    lvl.brutes.push({ x: 0, z: bz, hp: Math.round(hp * 0.95), trigger: z, boss: { ...base, every: every * 1.3, ability } });
  } else if (kind === 'bomber') {
    const ability = Math.max(4, 4.8 - 0.02 * D.d);
    const bombs = D.d >= 30 ? 3 : 2;
    lvl.brutes.push({
      x: 0,
      z: bz,
      hp: Math.round(hp * 0.85),
      trigger: z,
      boss: { ...base, minions: Math.max(10, Math.round(minions * 0.7)), ability, bombs },
    });
  } else if (kind === 'queen') {
    lvl.brutes.push({
      x: 0,
      z: bz,
      hp: Math.round(hp * 0.75),
      trigger: z,
      boss: {
        ...base,
        // twice as many waves at half the size: same minion output as the others, just relentless
        minions: Math.max(8, Math.round(minions * 0.5)),
        every: Math.max(2.5, every * 0.5),
        runners: 0.6,
        guardHp: Math.round(hp * 0.06),
      },
    });
  } else {
    // the front twin is lighter and arrives first, so its sibling's rage has time to show
    const twin: BossDef = { ...base, minions: Math.max(8, Math.round(minions * 0.4)) };
    lvl.brutes.push({ x: -2.2, z: bz, hp: Math.round(hp * 0.42), trigger: z, boss: twin });
    lvl.brutes.push({ x: 2.2, z: bz + 4.5, hp: Math.round(hp * 0.66), trigger: z, boss: twin });
  }
  for (const s of [-1, 1]) sideCrates(lvl, ctx, s, z + 2, 6);
  return z + ENGAGE + 22;
}

/** The final, big swarm: waves between two long crate columns, plus a rescue cage. */
function horde(lvl: LevelDef, z: number, ctx: Ctx): number {
  const { rng, D } = ctx;
  // the cage and the crate columns of this section are usually collected before/while fighting
  const cageValue = Math.max(6, Math.round(ctx.squad * 0.5));
  const colValues: number[] = [];
  for (let i = 0; i < HORDE_COLUMN; i++) colValues.push(crateValue(ctx, i));
  // only part of it is in hand when the swarm hits; size the swarm for that
  setSquad(ctx, ctx.squad + cageValue * 0.3 + colValues.reduce((a, b) => a + b, 0) * 0.15);
  lvl.expectedSquad = Math.round(ctx.squad);
  lvl.hordeZ = z;
  const total = take(ctx, Math.min(MAX_HORDE, ctx.squad * hordeRatio(ctx)));
  const waves = clamp(1 + Math.floor(total / 900), 1, 4);
  const innerW = 2 * (CRATE_X - CRATE_HW) - 0.4;
  let wz = z + ENGAGE + 2;
  for (let w = 0; w < waves; w++) {
    const count = Math.round(total / waves);
    const density = clamp(2.2 + count / 2000, 2.2, 2.9);
    const l = count / (innerW * density);
    const hp = enemyHp(ctx, innerW * density, hordeP(ctx), ctx.squad * lateFactor(D));
    lvl.packs.push({
      x: 0,
      z: wz,
      w: innerW,
      l,
      count,
      armored: D.armored,
      runners: D.runners,
      speed: D.speed,
      hp,
      armorHp: hp * ENEMY_KINDS[1].hp,
      trigger: z,
      expected: D.d + 1 >= FIT_FROM_LEVEL ? Math.round(ctx.squad) : undefined,
    });
    wz += l + 8;
  }
  const cageSide = rng.sign();
  const cageZ = z + 8;
  lvl.cages.push({ x: cageSide * CAGE_X, z: cageZ, value: cageValue, hp: Math.round((cageValue + 4 + D.d) * ctx.fire) });
  for (let i = 0; i < HORDE_COLUMN; i++) {
    const cz = z + 2 + i * 2.4;
    const value = colValues[i];
    for (const s of [-1, 1]) {
      if (s === cageSide && Math.abs(cz - cageZ) < 2) continue;
      lvl.crates.push({ x: s * CRATE_X, z: cz, kind: 'soldier', value, hp: crateHp(ctx, value, i) });
    }
  }
  return wz + 6;
}

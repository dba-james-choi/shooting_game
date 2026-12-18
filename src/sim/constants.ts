// World units are meters. Sim space: x = lateral (left -, right +), z = distance along the bridge (forward +).

/** Half width of the walkable lane. */
export const LANE_HALF = 5;
/** Width of the raised curb on each side of the lane (decor only). */
export const CURB_W = 0.7;

export const SOLDIER_R = 0.28;
export const ENEMY_R = 0.3;

/** Phyllotaxis spacing constant for the squad formation. */
export const FORMATION_C = 0.37;
export const MAX_SOLDIERS = 600;

export const SQUAD_SPEED = 4.6;
export const LATERAL_SPEED = 15;

export const MAX_BULLETS = 3200;
/** Max bullets spawned per second. Above this, bullets get proportionally more damage instead. */
export const BULLET_BUDGET = 1500;
export const BULLET_SPEED = 44;
export const BULLET_RANGE = 28;
export const BULLET_R = 0.1;

export const BASE_FIRE_RATE = 2.5; // shots per second per soldier
export const BASE_DAMAGE = 1;

/** Crate half extents (x, z) and the lateral offset of crate columns. */
export const CRATE_HW = 0.62;
export const CRATE_HD = 0.36;
export const CRATE_X = LANE_HALF - 0.72;

/** Gate panels span the lane, split at x = 0. */
export const GATE_HD = 0.18;

// ---- enemies ----
export const MAX_ENEMIES = 6000;
/** Groups wake up and start marching when the squad gets this close. */
export const ACTIVATE_DIST = 44;
/** The squad holds position while active enemies are within this distance ahead. */
export const HOLD_DIST = 9;
/** Enemies that fall this far behind the squad are dropped. */
export const BEHIND_CULL = 14;
export const GRID_CELL = 0.8;
export const GRID_BACK = 16;
export const GRID_AHEAD = 72;

/** Per enemy kind: radius, speed multiplier, coin value. Index = EnemyKind. */
export const ENEMY_KINDS = [
  { r: 0.3, speed: 1.0, coins: 1, hp: 1 }, // imp
  { r: 0.34, speed: 0.85, coins: 3, hp: 3 }, // armored (hp is a multiplier on the pack's base hp)
  { r: 0.27, speed: 1.65, coins: 1, hp: 0.7 }, // runner
] as const;

export const BARREL_R = 0.45;
export const BARREL_HP = 3;
export const EXPLOSION_R = 4.2;

export const BRUTE_R = 0.95;
export const BRUTE_SPEED = 1.5;
export const BRUTE_REACH = 1.6;
export const BRUTE_SMASH_R = 2.0;
export const BRUTE_COINS = 15;

export const BOSS_R = 2.0;
export const BOSS_SPEED = 0.95;
export const BOSS_REACH = 2.4;
export const BOSS_SMASH_R = 2.8;
export const BOSS_COINS = 150;
/** Charger: charge speed (m/s), telegraph time (s) and max distance (m). */
export const CHARGE_SPEED = 15;
export const CHARGE_AIM = 1.15;
export const CHARGE_MAX = 24;
/** Bomber: bomb flight time (s) and blast radius (m). */
export const BOMB_FLIGHT = 1.45;
export const BOMB_R = 1.8;
/** Boss scale range for a squad smaller / larger than the fight was sized for (BossDef.expected). */
export const BOSS_MIN_SCALE = 0.3;
export const BOSS_MAX_SCALE = 1.3;
/**
 * From this level on, packs and brutes are fitted to the squad that actually reaches them (late
 * levels assume crate pickups a busy squad often misses); FIT_MIN_SCALE is the lowest hp scale.
 */
export const FIT_FROM_LEVEL = 25;
export const FIT_MIN_SCALE = 0.3;
/**
 * Flank fire: while no enemy is close, soldiers in the outer part of the formation (beyond
 * FLANK_OUTER x half-width from the center) aim at the nearest crate / cage on their side of the
 * lane (|x| >= FLANK_MIN_X) if it is within FLANK_MAX_ANGLE radians of straight ahead
 */
export const FLANK_OUTER = 0.35;
export const FLANK_MIN_X = 2.5;
export const FLANK_MAX_ANGLE = 0.6;
/** ...and only if it is at most this far sideways from the soldier (you still have to steer). */
export const FLANK_REACH = 3.6;
/** Minion waves never appear closer than this to the squad. */
export const MINION_MIN_AHEAD = 8;

/** Radius of the blast that clears the area around a revived squad. */
export const REVIVE_CLEAR_R = 12;

export const CAGE_HW = 1.0;
export const CAGE_HD = 0.8;
export const CAGE_X = LANE_HALF - 1.1;

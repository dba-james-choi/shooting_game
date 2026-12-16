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

export const SQUAD_SPEED = 5.2;
export const LATERAL_SPEED = 15;

export const MAX_BULLETS = 3200;
/** Max bullets spawned per second. Above this, bullets get proportionally more damage instead. */
export const BULLET_BUDGET = 1500;
export const BULLET_SPEED = 44;
export const BULLET_RANGE = 36;
export const BULLET_R = 0.1;

export const BASE_FIRE_RATE = 3; // shots per second per soldier
export const BASE_DAMAGE = 1;

/** Crate half extents (x, z) and the lateral offset of crate columns. */
export const CRATE_HW = 0.62;
export const CRATE_HD = 0.36;
export const CRATE_X = LANE_HALF - 0.72;

/** Gate panels span the lane, split at x = 0. */
export const GATE_HD = 0.18;

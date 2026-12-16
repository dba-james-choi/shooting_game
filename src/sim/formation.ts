import { FORMATION_C, LANE_HALF, MAX_SOLDIERS } from './constants';

const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5));

/**
 * Unit phyllotaxis (sunflower) offsets: slot i sits at radius sqrt(i + 0.5).
 * Gives an even, round crowd for any count; slot 0 is the center.
 */
export const UNIT_OFFSETS: Float32Array = (() => {
  const a = new Float32Array(MAX_SOLDIERS * 2);
  for (let i = 0; i < MAX_SOLDIERS; i++) {
    const r = Math.sqrt(i + 0.5);
    const ang = i * GOLDEN_ANGLE;
    a[i * 2] = Math.cos(ang) * r;
    a[i * 2 + 1] = Math.sin(ang) * r;
  }
  return a;
})();

export interface FormationShape {
  /** Scale applied to unit offsets along x / z. */
  kx: number;
  kz: number;
  halfWidth: number;
  halfDepth: number;
}

/**
 * Round formation that turns into an area-preserving ellipse (longer along the lane)
 * once it would be wider than the lane.
 */
export function formationShape(count: number, out?: FormationShape): FormationShape {
  const o = out ?? { kx: FORMATION_C, kz: FORMATION_C, halfWidth: 0, halfDepth: 0 };
  const n = Math.max(1, count);
  const radius = FORMATION_C * Math.sqrt(n - 0.5) + 0.05;
  const maxHalf = LANE_HALF - 0.4;
  if (radius <= maxHalf) {
    o.kx = FORMATION_C;
    o.kz = FORMATION_C;
    o.halfWidth = radius;
    o.halfDepth = radius;
  } else {
    const s = maxHalf / radius;
    o.kx = FORMATION_C * s;
    o.kz = FORMATION_C / s;
    o.halfWidth = maxHalf;
    o.halfDepth = radius / s;
  }
  return o;
}

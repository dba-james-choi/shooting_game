/**
 * Segment (x0,z0) -> (x0+dx, z0+dz) against an axis-aligned box.
 * Returns the entry parameter t in [0,1], or -1 when there is no hit.
 */
export function segAabb(
  x0: number,
  z0: number,
  dx: number,
  dz: number,
  minX: number,
  maxX: number,
  minZ: number,
  maxZ: number,
): number {
  let tmin = 0;
  let tmax = 1;
  if (Math.abs(dx) < 1e-9) {
    if (x0 < minX || x0 > maxX) return -1;
  } else {
    let t1 = (minX - x0) / dx;
    let t2 = (maxX - x0) / dx;
    if (t1 > t2) {
      const t = t1;
      t1 = t2;
      t2 = t;
    }
    if (t1 > tmin) tmin = t1;
    if (t2 < tmax) tmax = t2;
    if (tmin > tmax) return -1;
  }
  if (Math.abs(dz) < 1e-9) {
    if (z0 < minZ || z0 > maxZ) return -1;
  } else {
    let t1 = (minZ - z0) / dz;
    let t2 = (maxZ - z0) / dz;
    if (t1 > t2) {
      const t = t1;
      t1 = t2;
      t2 = t;
    }
    if (t1 > tmin) tmin = t1;
    if (t2 < tmax) tmax = t2;
    if (tmin > tmax) return -1;
  }
  return tmin;
}

/** Segment against a circle. Returns first contact t in [0,1] (0 if starting inside) or -1. */
export function segCircle(
  x0: number,
  z0: number,
  dx: number,
  dz: number,
  cx: number,
  cz: number,
  r: number,
): number {
  const fx = x0 - cx;
  const fz = z0 - cz;
  const c = fx * fx + fz * fz - r * r;
  if (c <= 0) return 0;
  const a = dx * dx + dz * dz;
  if (a < 1e-12) return -1;
  const b = 2 * (fx * dx + fz * dz);
  const disc = b * b - 4 * a * c;
  if (disc < 0) return -1;
  const t = (-b - Math.sqrt(disc)) / (2 * a);
  return t >= 0 && t <= 1 ? t : -1;
}

/** Push a circle (x,z,r) out of a box. Returns the corrected position via the out array. */
export function pushOutOfBox(
  x: number,
  z: number,
  r: number,
  bx: number,
  bz: number,
  hw: number,
  hd: number,
  out: Float64Array,
): boolean {
  const px = hw + r - Math.abs(x - bx);
  const pz = hd + r - Math.abs(z - bz);
  if (px <= 0 || pz <= 0) return false;
  if (px < pz) {
    out[0] = x + (x >= bx ? px : -px);
    out[1] = z;
  } else {
    out[0] = x;
    out[1] = z + (z >= bz ? pz : -pz);
  }
  return true;
}

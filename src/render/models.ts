import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

type V3 = [number, number, number];

/** Surface presets: roughness, metalness, emissive strength. */
const CLOTH: V3 = [0.85, 0, 0];
const SKIN: V3 = [0.55, 0, 0];
const PAINT: V3 = [0.42, 0.25, 0];
const METAL: V3 = [0.32, 0.85, 0];
/** painted steel armor: brighter and less mirror-like so the swarm stays readable */
const ARMOR: V3 = [0.42, 0.3, 0];
const GLASS: V3 = [0.12, 0.3, 0.6];
const GLOW: V3 = [0.4, 0, 2.6];
const HORN: V3 = [0.4, 0, 0];

/** Limb ids (see unitMaterial). */
const LEG_L = 1;
const LEG_R = 2;
const ARM_L = 3;
const ARM_R = 4;

interface Part {
  geo: THREE.BufferGeometry;
  color: THREE.ColorRepresentation;
  pos?: V3;
  rot?: V3;
  scale?: V3;
  /** roughness, metalness, emissive */
  surf?: V3;
  limb?: number;
  pivot?: number;
}

/**
 * Bakes indexed primitives into one indexed geometry with vertex colors and the material
 * attributes `rme` / `pivot`. Indexed + smooth normals keeps vertex counts low for big crowds.
 */
export function bake(parts: Part[]): THREE.BufferGeometry {
  const geos = parts.map((p) => {
    const g = p.geo.index ? p.geo.clone() : p.geo.clone();
    const m = new THREE.Matrix4().compose(
      new THREE.Vector3(...(p.pos ?? [0, 0, 0])),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(...(p.rot ?? [0, 0, 0]))),
      new THREE.Vector3(...(p.scale ?? [1, 1, 1])),
    );
    g.applyMatrix4(m);
    for (const name of Object.keys(g.attributes)) if (name !== 'position' && name !== 'normal') g.deleteAttribute(name);
    const n = g.getAttribute('position').count;
    const c = new THREE.Color(p.color);
    const col = new Float32Array(n * 3);
    const rme = new Float32Array(n * 4);
    const piv = new Float32Array(n);
    const s = p.surf ?? CLOTH;
    for (let i = 0; i < n; i++) {
      col.set([c.r, c.g, c.b], i * 3);
      rme.set([s[0], s[1], s[2], p.limb ?? 0], i * 4);
      piv[i] = p.pivot ?? 0;
    }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.setAttribute('rme', new THREE.BufferAttribute(rme, 4));
    g.setAttribute('pivot', new THREE.BufferAttribute(piv, 1));
    return g;
  });
  const merged = mergeGeometries(geos, false);
  if (!merged) throw new Error('mergeGeometries failed');
  merged.computeBoundingSphere();
  return merged;
}

/** Geometry detail per quality level (0 low .. 2 high). */
function seg(detail: number, hi: number, mid: number, lo: number): number {
  return detail >= 2 ? hi : detail === 1 ? mid : lo;
}

function kit(detail: number) {
  const sph = (r: number, w = seg(detail, 14, 10, 7), h = seg(detail, 10, 7, 5)) => new THREE.SphereGeometry(r, w, h);
  const cap = (r: number, len: number) => new THREE.CapsuleGeometry(r, len, seg(detail, 3, 2, 1), seg(detail, 8, 6, 5));
  const cyl = (rt: number, rb: number, h: number, n = seg(detail, 12, 8, 6)) => new THREE.CylinderGeometry(rt, rb, h, n);
  const cone = (r: number, h: number, n = seg(detail, 8, 6, 4)) => new THREE.ConeGeometry(r, h, n);
  const box = (w: number, h: number, d: number) => new THREE.BoxGeometry(w, h, d);
  const dome = (r: number) =>
    new THREE.SphereGeometry(r, seg(detail, 14, 10, 7), seg(detail, 7, 5, 4), 0, Math.PI * 2, 0, Math.PI * 0.56);
  /** small details (eyes, hands): fewer segments */
  const dot = (r: number) => new THREE.SphereGeometry(r, seg(detail, 8, 6, 5), seg(detail, 6, 4, 3));
  return { sph, cap, cyl, cone, box, dome, dot };
}

/** Squad trooper, ~1.05 m tall, facing -Z, holding a rifle. */
export function soldierGeometry(detail = 2): THREE.BufferGeometry {
  const { sph, cap, cyl, box, dome, dot } = kit(detail);
  const HIP = 0.38;
  return bake([
    // legs + boots swing from the hip
    { geo: cap(0.07, 0.2), color: '#1c2a4f', pos: [-0.085, 0.2, 0], limb: LEG_L, pivot: HIP },
    { geo: cap(0.07, 0.2), color: '#1c2a4f', pos: [0.085, 0.2, 0], limb: LEG_R, pivot: HIP },
    { geo: box(0.12, 0.08, 0.2), color: '#141414', pos: [-0.085, 0.04, -0.03], surf: PAINT, limb: LEG_L, pivot: HIP },
    { geo: box(0.12, 0.08, 0.2), color: '#141414', pos: [0.085, 0.04, -0.03], surf: PAINT, limb: LEG_R, pivot: HIP },
    // torso, vest, belt, pack
    { geo: cap(0.16, 0.2), color: '#3a7bff', pos: [0, 0.54, 0], scale: [1, 1, 0.82] },
    { geo: box(0.3, 0.24, 0.1), color: '#22355e', pos: [0, 0.56, -0.1], surf: PAINT },
    { geo: box(0.08, 0.06, 0.04), color: '#c9d4e8', pos: [0.07, 0.6, -0.16], surf: METAL },
    { geo: cyl(0.165, 0.165, 0.05), color: '#3a2a1a', pos: [0, 0.4, 0], scale: [1, 1, 0.85], surf: PAINT },
    { geo: box(0.24, 0.28, 0.13), color: '#3567d8', pos: [0, 0.56, 0.17] },
    { geo: box(0.2, 0.05, 0.02), color: '#9fe8ff', pos: [0, 0.66, 0.24], surf: GLOW },
    // arms hold the rifle (no swing)
    { geo: cap(0.05, 0.2), color: '#2f6be0', pos: [-0.17, 0.55, -0.1], rot: [1.1, 0, 0.35] },
    { geo: cap(0.05, 0.2), color: '#2f6be0', pos: [0.17, 0.55, -0.1], rot: [1.25, 0, -0.25] },
    { geo: dot(0.045), color: '#e8b98e', pos: [0.05, 0.5, -0.26], surf: SKIN },
    { geo: dot(0.045), color: '#e8b98e', pos: [0.15, 0.53, -0.2], surf: SKIN },
    // head, helmet, goggles
    { geo: sph(0.13), color: '#f0c194', pos: [0, 0.83, 0], surf: SKIN },
    { geo: dome(0.155), color: '#3d7dff', pos: [0, 0.86, 0.01], surf: PAINT },
    { geo: cyl(0.175, 0.175, 0.025, seg(detail, 14, 10, 7)), color: '#2457c8', pos: [0, 0.865, 0.01], surf: PAINT },
    { geo: box(0.2, 0.05, 0.05), color: '#5fe9ff', pos: [0, 0.84, -0.12], surf: GLASS },
    // rifle
    { geo: box(0.05, 0.08, 0.46), color: '#2a2d33', pos: [0.1, 0.52, -0.3], surf: METAL },
    { geo: cyl(0.016, 0.016, 0.24, 6), color: '#1d1f24', pos: [0.1, 0.54, -0.64], rot: [Math.PI / 2, 0, 0], surf: METAL },
    { geo: box(0.04, 0.12, 0.06), color: '#1d1f24', pos: [0.1, 0.44, -0.3], surf: METAL },
    { geo: box(0.045, 0.07, 0.14), color: '#4a3726', pos: [0.1, 0.5, -0.02], surf: PAINT },
  ]);
}

interface ImpColors {
  body: string;
  belly: string;
  limb: string;
  horn: string;
}

function impParts(detail: number, c: ImpColors, extra: Part[] = []): Part[] {
  const { sph, cap, cone, dot } = kit(detail);
  const HIP = 0.22;
  const SHO = 0.5;
  return [
    { geo: sph(0.3), color: c.body, pos: [0, 0.42, 0], scale: [1, 1.1, 0.95], surf: SKIN },
    { geo: sph(0.19), color: c.belly, pos: [0, 0.36, -0.15], scale: [1, 1.1, 0.6], surf: SKIN },
    { geo: cap(0.065, 0.12), color: c.limb, pos: [-0.12, 0.12, 0], limb: LEG_L, pivot: HIP, surf: SKIN },
    { geo: cap(0.065, 0.12), color: c.limb, pos: [0.12, 0.12, 0], limb: LEG_R, pivot: HIP, surf: SKIN },
    { geo: cap(0.05, 0.16), color: c.limb, pos: [-0.3, 0.38, -0.04], rot: [0, 0, 0.3], limb: ARM_L, pivot: SHO, surf: SKIN },
    { geo: cap(0.05, 0.16), color: c.limb, pos: [0.3, 0.38, -0.04], rot: [0, 0, -0.3], limb: ARM_R, pivot: SHO, surf: SKIN },
    { geo: cone(0.06, 0.22), color: c.horn, pos: [-0.15, 0.78, -0.02], rot: [0, 0, 0.4], surf: HORN },
    { geo: cone(0.06, 0.22), color: c.horn, pos: [0.15, 0.78, -0.02], rot: [0, 0, -0.4], surf: HORN },
    { geo: dot(0.055), color: '#ffe55c', pos: [-0.1, 0.52, -0.26], surf: GLOW },
    { geo: dot(0.055), color: '#ffe55c', pos: [0.1, 0.52, -0.26], surf: GLOW },
    { geo: new THREE.BoxGeometry(0.16, 0.035, 0.03), color: '#3a0710', pos: [0, 0.38, -0.29], surf: SKIN },
    ...extra,
  ];
}

const FAR_COLORS: Record<'imp' | 'armored' | 'runner', ImpColors> = {
  imp: { body: '#d7263d', belly: '#ff7070', limb: '#9e1428', horn: '#fff0c6' },
  armored: { body: '#a51d33', belly: '#e85a66', limb: '#6e1020', horn: '#d9dee8' },
  runner: { body: '#ff7a1f', belly: '#ffc36b', limb: '#c2520c', horn: '#3b1a0a' },
};

/** Distant-swarm LOD (~100 triangles): same silhouette and colors, far fewer vertices. */
export function farEnemyGeometry(kind: 'imp' | 'armored' | 'runner'): THREE.BufferGeometry {
  const c = FAR_COLORS[kind];
  const sph = (r: number) => new THREE.SphereGeometry(r, 7, 5);
  const box = (w: number, h: number, d: number) => new THREE.BoxGeometry(w, h, d);
  const cone = (r: number, h: number) => new THREE.ConeGeometry(r, h, 3);
  const parts: Part[] = [
    { geo: sph(0.3), color: c.body, pos: [0, 0.42, 0], scale: [1, 1.1, 0.95], surf: SKIN },
    { geo: box(0.24, 0.2, 0.06), color: c.belly, pos: [0, 0.34, -0.26], surf: SKIN },
    { geo: box(0.11, 0.24, 0.11), color: c.limb, pos: [-0.12, 0.12, 0], limb: LEG_L, pivot: 0.22, surf: SKIN },
    { geo: box(0.11, 0.24, 0.11), color: c.limb, pos: [0.12, 0.12, 0], limb: LEG_R, pivot: 0.22, surf: SKIN },
    { geo: cone(0.06, 0.22), color: c.horn, pos: [-0.15, 0.78, -0.02], rot: [0, 0, 0.4], surf: HORN },
    { geo: cone(0.06, 0.22), color: c.horn, pos: [0.15, 0.78, -0.02], rot: [0, 0, -0.4], surf: HORN },
    { geo: box(0.28, 0.07, 0.05), color: '#ffe55c', pos: [0, 0.52, -0.27], surf: GLOW },
  ];
  if (kind === 'armored') {
    parts.push(
      { geo: new THREE.SphereGeometry(0.31, 7, 3, 0, Math.PI * 2, 0, Math.PI * 0.5), color: '#b8c0d0', pos: [0, 0.6, 0], scale: [1, 0.9, 1], surf: ARMOR },
      { geo: box(0.42, 0.46, 0.06), color: '#8f2a3a', pos: [0.05, 0.38, -0.36], surf: ARMOR },
    );
  }
  if (kind === 'runner') parts.push({ geo: cone(0.06, 0.26), color: c.horn, pos: [0, 0.66, 0.1], rot: [-0.6, 0, 0], surf: HORN });
  const g = bake(parts);
  if (kind === 'runner') g.scale(0.88, 0.88, 0.95);
  return g;
}

/** Low-poly trooper for the back ranks of a big squad. */
export function farSoldierGeometry(): THREE.BufferGeometry {
  const box = (w: number, h: number, d: number) => new THREE.BoxGeometry(w, h, d);
  return bake([
    { geo: box(0.12, 0.34, 0.13), color: '#1c2a4f', pos: [-0.085, 0.19, 0], limb: LEG_L, pivot: 0.38 },
    { geo: box(0.12, 0.34, 0.13), color: '#1c2a4f', pos: [0.085, 0.19, 0], limb: LEG_R, pivot: 0.38 },
    { geo: new THREE.CylinderGeometry(0.16, 0.15, 0.42, 6), color: '#3a7bff', pos: [0, 0.56, 0], scale: [1, 1, 0.82] },
    { geo: box(0.24, 0.28, 0.13), color: '#3567d8', pos: [0, 0.56, 0.17] },
    { geo: box(0.2, 0.05, 0.02), color: '#9fe8ff', pos: [0, 0.66, 0.24], surf: GLOW },
    { geo: new THREE.SphereGeometry(0.13, 6, 4), color: '#f0c194', pos: [0, 0.83, 0], surf: SKIN },
    { geo: new THREE.SphereGeometry(0.155, 7, 3, 0, Math.PI * 2, 0, Math.PI * 0.56), color: '#3d7dff', pos: [0, 0.86, 0.01], surf: PAINT },
    { geo: box(0.05, 0.08, 0.6), color: '#2a2d33', pos: [0.1, 0.52, -0.36], surf: METAL },
  ]);
}

/** Basic swarm imp, ~0.85 m tall, facing -Z. */
export function impGeometry(detail = 2): THREE.BufferGeometry {
  return bake(impParts(detail, { body: '#d7263d', belly: '#ff7070', limb: '#9e1428', horn: '#fff0c6' }));
}

/** Armored imp: steel helmet + shield. */
export function armoredGeometry(detail = 2): THREE.BufferGeometry {
  const { dome, box, cone } = kit(detail);
  return bake(
    impParts(detail, { body: '#a51d33', belly: '#e85a66', limb: '#6e1020', horn: '#d9dee8' }, [
      { geo: dome(0.31), color: '#b8c0d0', pos: [0, 0.6, 0], scale: [1, 0.9, 1], surf: ARMOR },
      { geo: cone(0.05, 0.14), color: '#d9dee8', pos: [0, 0.92, 0], surf: METAL },
      { geo: box(0.42, 0.46, 0.06), color: '#8f2a3a', pos: [0.05, 0.38, -0.36], surf: ARMOR },
      { geo: box(0.3, 0.06, 0.08), color: '#d0d6e2', pos: [0.05, 0.44, -0.4], surf: METAL },
    ]),
  );
}

/** Runner: small, orange and spiky. */
export function runnerGeometry(detail = 2): THREE.BufferGeometry {
  const { cone } = kit(detail);
  const g = bake(
    impParts(detail, { body: '#ff7a1f', belly: '#ffc36b', limb: '#c2520c', horn: '#3b1a0a' }, [
      { geo: cone(0.06, 0.26), color: '#3b1a0a', pos: [0, 0.66, 0.1], rot: [-0.6, 0, 0], surf: HORN },
      { geo: cone(0.05, 0.22), color: '#3b1a0a', pos: [0, 0.56, 0.24], rot: [-1.1, 0, 0], surf: HORN },
    ]),
  );
  g.scale(0.88, 0.88, 0.95);
  return g;
}

/** Brute: a big horned bruiser with a club (~2.3 m tall at scale 1). */
export function bruteGeometry(detail = 2): THREE.BufferGeometry {
  const { sph, cap, cyl, cone } = kit(detail);
  return bake([
    { geo: cap(0.16, 0.36), color: '#4a1426', pos: [-0.3, 0.32, 0], limb: LEG_L, pivot: 0.62, surf: SKIN },
    { geo: cap(0.16, 0.36), color: '#4a1426', pos: [0.3, 0.32, 0], limb: LEG_R, pivot: 0.62, surf: SKIN },
    { geo: sph(0.78), color: '#8c1d3c', pos: [0, 1.25, 0], scale: [1.05, 0.95, 0.85], surf: SKIN },
    { geo: sph(0.5), color: '#d65a6d', pos: [0, 1.15, -0.45], scale: [1, 0.9, 0.5], surf: SKIN },
    { geo: sph(0.42), color: '#9e2445', pos: [0, 2.0, -0.12], surf: SKIN },
    { geo: cone(0.12, 0.55), color: '#fff0c8', pos: [-0.32, 2.38, -0.05], rot: [0, 0, 0.55], surf: HORN },
    { geo: cone(0.12, 0.55), color: '#fff0c8', pos: [0.32, 2.38, -0.05], rot: [0, 0, -0.55], surf: HORN },
    { geo: sph(0.08, 8, 6), color: '#ffe55c', pos: [-0.15, 2.05, -0.48], surf: GLOW },
    { geo: sph(0.08, 8, 6), color: '#ffe55c', pos: [0.15, 2.05, -0.48], surf: GLOW },
    { geo: cap(0.14, 0.55), color: '#7a1834', pos: [-0.85, 1.25, -0.1], rot: [0.3, 0, 0.25], surf: SKIN },
    { geo: cap(0.14, 0.55), color: '#7a1834', pos: [0.85, 1.25, -0.25], rot: [0.9, 0, -0.2], surf: SKIN },
    { geo: cyl(0.12, 0.22, 1.5, 8), color: '#6b4a2b', pos: [0.95, 1.35, -0.95], rot: [1.25, 0, 0], surf: PAINT },
    { geo: sph(0.3, 10, 8), color: '#5a3d22', pos: [0.95, 1.2, -1.6], surf: PAINT },
    { geo: cone(0.07, 0.25), color: '#d9dee8', pos: [1.18, 1.25, -1.6], rot: [0, 0, -1.57], surf: METAL },
    { geo: cone(0.07, 0.25), color: '#d9dee8', pos: [0.72, 1.25, -1.6], rot: [0, 0, 1.57], surf: METAL },
  ]);
}

/** Level boss: a crowned giant (scaled up by its view). */
export function bossGeometry(detail = 2): THREE.BufferGeometry {
  const { sph, cap, cyl, cone } = kit(detail);
  const spikes: Part[] = [
    [0, -0.42],
    [-0.3, -0.25],
    [0.3, -0.25],
    [-0.3, 0.12],
    [0.3, 0.12],
  ].map(([x, z]) => ({ geo: cone(0.08, 0.3), color: '#ffe680', pos: [x, 2.66, z] as V3, surf: METAL }));
  return bake([
    { geo: cap(0.17, 0.36), color: '#2a1240', pos: [-0.32, 0.32, 0], limb: LEG_L, pivot: 0.62, surf: SKIN },
    { geo: cap(0.17, 0.36), color: '#2a1240', pos: [0.32, 0.32, 0], limb: LEG_R, pivot: 0.62, surf: SKIN },
    { geo: sph(0.8), color: '#4e1f7a', pos: [0, 1.25, 0], scale: [1.08, 0.98, 0.88], surf: SKIN },
    { geo: sph(0.52), color: '#a78bfa', pos: [0, 1.15, -0.46], scale: [1, 0.9, 0.5], surf: SKIN },
    { geo: sph(0.44), color: '#5b2590', pos: [0, 2.02, -0.1], surf: SKIN },
    { geo: cyl(0.4, 0.36, 0.22, 10), color: '#ffcc33', pos: [0, 2.42, -0.08], surf: METAL },
    ...spikes,
    { geo: cone(0.13, 0.6), color: '#f5f0ff', pos: [-0.4, 2.3, 0.02], rot: [0, 0, 0.9], surf: HORN },
    { geo: cone(0.13, 0.6), color: '#f5f0ff', pos: [0.4, 2.3, 0.02], rot: [0, 0, -0.9], surf: HORN },
    { geo: sph(0.1, 8, 6), color: '#5ff3ff', pos: [-0.16, 2.06, -0.5], surf: GLOW },
    { geo: sph(0.1, 8, 6), color: '#5ff3ff', pos: [0.16, 2.06, -0.5], surf: GLOW },
    { geo: cap(0.15, 0.6), color: '#3d1760', pos: [-0.88, 1.25, -0.1], rot: [0.3, 0, 0.25], surf: SKIN },
    { geo: cap(0.15, 0.6), color: '#3d1760', pos: [0.88, 1.25, -0.25], rot: [0.9, 0, -0.2], surf: SKIN },
    { geo: cyl(0.07, 0.07, 2.2, 8), color: '#c9a227', pos: [1.0, 1.4, -0.95], rot: [1.25, 0, 0], surf: METAL },
    { geo: sph(0.3, 10, 8), color: '#5ff3ff', pos: [1.0, 1.05, -2.0], surf: GLOW },
  ]);
}

/** Charger: a hunched, armored bull-horned brute built for ramming (scaled up by its view). */
export function chargerGeometry(detail = 2): THREE.BufferGeometry {
  const { sph, cap, cone, box, dot } = kit(detail);
  return bake([
    { geo: cap(0.18, 0.34), color: '#3b1d12', pos: [-0.34, 0.32, 0.05], limb: LEG_L, pivot: 0.62, surf: SKIN },
    { geo: cap(0.18, 0.34), color: '#3b1d12', pos: [0.34, 0.32, 0.05], limb: LEG_R, pivot: 0.62, surf: SKIN },
    { geo: box(0.3, 0.16, 0.36), color: '#20120c', pos: [-0.34, 0.08, -0.04], limb: LEG_L, pivot: 0.62, surf: HORN },
    { geo: box(0.3, 0.16, 0.36), color: '#20120c', pos: [0.34, 0.08, -0.04], limb: LEG_R, pivot: 0.62, surf: HORN },
    // hunched body leaning forward
    { geo: sph(0.82), color: '#9a3f1c', pos: [0, 1.2, 0.08], rot: [0.35, 0, 0], scale: [1.1, 0.9, 1.0], surf: SKIN },
    { geo: sph(0.5), color: '#d9824e', pos: [0, 1.0, -0.5], scale: [1, 0.85, 0.5], surf: SKIN },
    // armor plates on the back and shoulders
    { geo: box(1.3, 0.16, 0.9), color: '#5b6577', pos: [0, 1.85, 0.25], rot: [0.45, 0, 0], surf: ARMOR },
    { geo: sph(0.36), color: '#6f7a8e', pos: [-0.78, 1.55, -0.05], scale: [1, 0.7, 1], surf: ARMOR },
    { geo: sph(0.36), color: '#6f7a8e', pos: [0.78, 1.55, -0.05], scale: [1, 0.7, 1], surf: ARMOR },
    // low head with iron face plate and huge forward horns
    { geo: sph(0.4), color: '#7a2f14', pos: [0, 1.55, -0.72], scale: [1, 0.9, 1.1], surf: SKIN },
    { geo: box(0.5, 0.3, 0.12), color: '#8d97aa', pos: [0, 1.62, -1.08], surf: ARMOR },
    { geo: cone(0.13, 0.95), color: '#fff2d6', pos: [-0.42, 1.78, -1.05], rot: [-1.2, 0, 0.55], surf: HORN },
    { geo: cone(0.13, 0.95), color: '#fff2d6', pos: [0.42, 1.78, -1.05], rot: [-1.2, 0, -0.55], surf: HORN },
    { geo: dot(0.07), color: '#ff9b3d', pos: [-0.15, 1.5, -1.1], surf: GLOW },
    { geo: dot(0.07), color: '#ff9b3d', pos: [0.15, 1.5, -1.1], surf: GLOW },
    { geo: new THREE.TorusGeometry(0.1, 0.025, 6, 12), color: '#ffd34d', pos: [0, 1.3, -1.12], surf: METAL },
    // arms braced forward
    { geo: cap(0.16, 0.5), color: '#7a2f14', pos: [-0.9, 1.0, -0.45], rot: [0.9, 0, 0.2], limb: ARM_L, pivot: 1.4, surf: SKIN },
    { geo: cap(0.16, 0.5), color: '#7a2f14', pos: [0.9, 1.0, -0.45], rot: [0.9, 0, -0.2], limb: ARM_R, pivot: 1.4, surf: SKIN },
  ]);
}

/** Bomber: a pot-bellied green ogre with a bandolier of bombs and one raised to throw. */
export function bomberGeometry(detail = 2): THREE.BufferGeometry {
  const { sph, cap, cyl, box, dot } = kit(detail);
  const bombs: Part[] = [];
  for (let i = 0; i < 5; i++) {
    const a = -0.9 + i * 0.45;
    bombs.push(
      { geo: sph(0.14), color: '#1e2128', pos: [Math.sin(a) * 0.86, 1.05 + i * 0.13, -Math.cos(a) * 0.62], surf: METAL },
      { geo: dot(0.04), color: '#ffb02e', pos: [Math.sin(a) * 0.9, 1.2 + i * 0.13, -Math.cos(a) * 0.66], surf: GLOW },
    );
  }
  return bake([
    { geo: cap(0.2, 0.3), color: '#2e4a17', pos: [-0.36, 0.3, 0], limb: LEG_L, pivot: 0.6, surf: SKIN },
    { geo: cap(0.2, 0.3), color: '#2e4a17', pos: [0.36, 0.3, 0], limb: LEG_R, pivot: 0.6, surf: SKIN },
    { geo: sph(0.92), color: '#5e8f2c', pos: [0, 1.15, 0], scale: [1.08, 1, 0.95], surf: SKIN },
    { geo: sph(0.62), color: '#b7d67c', pos: [0, 0.98, -0.42], scale: [1, 0.95, 0.6], surf: SKIN },
    { geo: new THREE.TorusGeometry(0.88, 0.07, 6, 24), color: '#5a3b1e', pos: [0, 1.25, 0], rot: [Math.PI / 2 - 0.35, 0, 0.5], surf: PAINT },
    ...bombs,
    // small head, goggles and a mohawk
    { geo: sph(0.34), color: '#6b9e33', pos: [0, 2.0, -0.2], surf: SKIN },
    { geo: box(0.5, 0.12, 0.1), color: '#2a2a2a', pos: [0, 2.05, -0.48], surf: PAINT },
    { geo: dot(0.08), color: '#9bff5c', pos: [-0.12, 2.05, -0.54], surf: GLOW },
    { geo: dot(0.08), color: '#9bff5c', pos: [0.12, 2.05, -0.54], surf: GLOW },
    { geo: box(0.08, 0.26, 0.5), color: '#ff5d2a', pos: [0, 2.33, -0.15], surf: SKIN },
    // left arm hangs, right arm raises a bomb
    { geo: cap(0.15, 0.5), color: '#4f7a22', pos: [-1.0, 1.05, -0.1], rot: [0.2, 0, 0.3], limb: ARM_L, pivot: 1.5, surf: SKIN },
    { geo: cap(0.15, 0.55), color: '#4f7a22', pos: [0.95, 1.85, -0.05], rot: [-0.3, 0, -0.35], surf: SKIN },
    { geo: sph(0.3), color: '#1e2128', pos: [1.15, 2.4, -0.1], surf: METAL },
    { geo: cyl(0.03, 0.03, 0.2, 6), color: '#c8a26b', pos: [1.15, 2.75, -0.1], surf: PAINT },
    { geo: dot(0.07), color: '#ffcf4a', pos: [1.15, 2.86, -0.1], surf: GLOW },
  ]);
}

/** Hive queen: an upright insectoid with a swollen brood sac, crest and glowing wings. */
export function queenGeometry(detail = 2): THREE.BufferGeometry {
  const { sph, cap, cone, dot } = kit(detail);
  const crest: Part[] = [-0.3, -0.15, 0, 0.15, 0.3].map((x, i) => ({
    geo: cone(0.06, 0.5 - Math.abs(x) * 0.6),
    color: '#ffe9ff',
    pos: [x, 2.55 - Math.abs(x) * 0.4, 0.05 + i * 0.0] as V3,
    rot: [0.25, 0, -x * 1.2] as V3,
    surf: GLOW,
  }));
  const wing = (s: number): Part => ({
    geo: sph(0.6),
    color: '#e7b8ff',
    pos: [s * 0.95, 1.85, 0.55],
    rot: [0.3, s * 0.5, s * 0.9],
    scale: [0.25, 1.4, 0.06],
    surf: [0.3, 0, 0.9],
  });
  return bake([
    { geo: cap(0.12, 0.5), color: '#4a1d5c', pos: [-0.3, 0.36, 0.1], limb: LEG_L, pivot: 0.75, surf: SKIN },
    { geo: cap(0.12, 0.5), color: '#4a1d5c', pos: [0.3, 0.36, 0.1], limb: LEG_R, pivot: 0.75, surf: SKIN },
    // brood sac behind, segmented thorax, slim upper body
    { geo: sph(0.85), color: '#b0479f', pos: [0, 0.95, 0.9], scale: [0.95, 0.8, 1.15], surf: SKIN },
    { geo: sph(0.55), color: '#e58ad6', pos: [0, 0.95, 1.35], scale: [0.7, 0.55, 0.6], surf: [0.4, 0, 0.5] },
    { geo: sph(0.55), color: '#7d2a83', pos: [0, 1.25, 0], scale: [0.9, 1.1, 0.8], surf: SKIN },
    { geo: sph(0.45), color: '#c15fc0', pos: [0, 1.75, -0.08], scale: [0.85, 1, 0.75], surf: SKIN },
    wing(-1),
    wing(1),
    // head
    { geo: sph(0.32), color: '#8f3596', pos: [0, 2.25, -0.18], scale: [1, 1.1, 1], surf: SKIN },
    { geo: dot(0.09), color: '#ff5ce1', pos: [-0.13, 2.28, -0.45], surf: GLOW },
    { geo: dot(0.09), color: '#ff5ce1', pos: [0.13, 2.28, -0.45], surf: GLOW },
    ...crest,
    // two pairs of arms
    { geo: cap(0.08, 0.6), color: '#5c2370', pos: [-0.62, 1.6, -0.2], rot: [0.6, 0, 0.6], limb: ARM_L, pivot: 1.8, surf: SKIN },
    { geo: cap(0.08, 0.6), color: '#5c2370', pos: [0.62, 1.6, -0.2], rot: [0.6, 0, -0.6], limb: ARM_R, pivot: 1.8, surf: SKIN },
    { geo: cap(0.07, 0.5), color: '#5c2370', pos: [-0.55, 1.15, -0.3], rot: [1.0, 0, 0.4], limb: ARM_R, pivot: 1.3, surf: SKIN },
    { geo: cap(0.07, 0.5), color: '#5c2370', pos: [0.55, 1.15, -0.3], rot: [1.0, 0, -0.4], limb: ARM_L, pivot: 1.3, surf: SKIN },
  ]);
}

export type CatCoat = 'orange' | 'grey' | 'tuxedo' | 'cream' | 'calico';

const COATS: Record<CatCoat, { fur: string; light: string; dark: string; ear: string }> = {
  orange: { fur: '#f0953a', light: '#fff1dc', dark: '#c4641c', ear: '#ffb3a1' },
  grey: { fur: '#9ba3b4', light: '#e9edf3', dark: '#6c7487', ear: '#f2b6c0' },
  tuxedo: { fur: '#2a2b33', light: '#f4f4f4', dark: '#16161b', ear: '#d99aa8' },
  cream: { fur: '#f3e6d0', light: '#fffaf2', dark: '#c9b79a', ear: '#ffc2c8' },
  calico: { fur: '#fbf4ea', light: '#ffffff', dark: '#e0812e', ear: '#ffb9c4' },
};

/**
 * A swimming cat (~2 m long, stylized), facing -Z. Local y = 0 is the water line: the back and
 * head poke out, the front paws paddle (limb animation), the tail sticks up behind.
 */
export function catGeometry(coat: CatCoat): THREE.BufferGeometry {
  const c = COATS[coat];
  const sph = (r: number, w = 14, h = 10) => new THREE.SphereGeometry(r, w, h);
  const cone = (r: number, h: number) => new THREE.ConeGeometry(r, h, 8);
  const cap = (r: number, len: number) => new THREE.CapsuleGeometry(r, len, 3, 8);
  const FUR: V3 = [0.8, 0, 0];
  const parts: Part[] = [
    // back (mostly under water) and the head held above it
    { geo: sph(0.62), color: c.fur, pos: [0, -0.18, 0.15], scale: [0.85, 0.55, 1.45], surf: FUR },
    { geo: sph(0.46), color: c.fur, pos: [0, 0.32, -0.78], scale: [1.05, 0.95, 0.95], surf: FUR },
    // muzzle, nose, eyes with highlights
    { geo: sph(0.17), color: c.light, pos: [-0.1, 0.2, -1.16], scale: [1, 0.8, 0.8], surf: FUR },
    { geo: sph(0.17), color: c.light, pos: [0.1, 0.2, -1.16], scale: [1, 0.8, 0.8], surf: FUR },
    { geo: sph(0.06, 8, 6), color: '#ff7d93', pos: [0, 0.29, -1.26], surf: [0.4, 0, 0] },
    { geo: sph(0.085, 10, 8), color: '#1b1d24', pos: [-0.19, 0.42, -1.13], scale: [1, 1.2, 0.7], surf: [0.15, 0, 0] },
    { geo: sph(0.085, 10, 8), color: '#1b1d24', pos: [0.19, 0.42, -1.13], scale: [1, 1.2, 0.7], surf: [0.15, 0, 0] },
    { geo: sph(0.028, 6, 4), color: '#ffffff', pos: [-0.17, 0.46, -1.19], surf: [0.2, 0, 1.2] },
    { geo: sph(0.028, 6, 4), color: '#ffffff', pos: [0.21, 0.46, -1.19], surf: [0.2, 0, 1.2] },
    // ears
    { geo: cone(0.15, 0.3), color: c.fur, pos: [-0.24, 0.74, -0.74], rot: [0, 0, 0.3], surf: FUR },
    { geo: cone(0.15, 0.3), color: c.fur, pos: [0.24, 0.74, -0.74], rot: [0, 0, -0.3], surf: FUR },
    { geo: cone(0.08, 0.18), color: c.ear, pos: [-0.235, 0.72, -0.8], rot: [0, 0, 0.3], surf: FUR },
    { geo: cone(0.08, 0.18), color: c.ear, pos: [0.235, 0.72, -0.8], rot: [0, 0, -0.3], surf: FUR },
    // whiskers
    { geo: new THREE.BoxGeometry(0.34, 0.012, 0.012), color: '#ffffff', pos: [-0.3, 0.24, -1.14], rot: [0, 0.25, 0.12], surf: FUR },
    { geo: new THREE.BoxGeometry(0.34, 0.012, 0.012), color: '#ffffff', pos: [0.3, 0.24, -1.14], rot: [0, -0.25, -0.12], surf: FUR },
    // paddling front paws (just below / at the surface)
    { geo: cap(0.09, 0.22), color: c.light, pos: [-0.36, -0.02, -0.72], rot: [1.3, 0, 0], limb: 3, pivot: 0.05, surf: FUR },
    { geo: cap(0.09, 0.22), color: c.light, pos: [0.36, -0.02, -0.72], rot: [1.3, 0, 0], limb: 4, pivot: 0.05, surf: FUR },
    // tail up behind
    { geo: cap(0.08, 0.5), color: c.fur, pos: [0, 0.22, 1.1], rot: [-0.5, 0, 0], surf: FUR },
    { geo: sph(0.1, 8, 6), color: coat === 'grey' || coat === 'orange' ? c.dark : c.fur, pos: [0, 0.52, 1.28], surf: FUR },
  ];
  if (coat === 'orange' || coat === 'grey') {
    // tabby stripes on the forehead and back
    for (const x of [-0.1, 0, 0.1]) {
      parts.push({ geo: new THREE.BoxGeometry(0.035, 0.02, 0.2), color: c.dark, pos: [x, 0.77, -0.86], rot: [0.5, 0, 0], surf: FUR });
    }
    for (const z of [-0.1, 0.25, 0.6]) {
      parts.push({ geo: new THREE.BoxGeometry(0.8, 0.03, 0.08), color: c.dark, pos: [0, 0.14, z], surf: FUR });
    }
  }
  if (coat === 'tuxedo') {
    parts.push({ geo: sph(0.2), color: c.light, pos: [0, 0.08, -1.0], scale: [1.1, 0.8, 0.6], surf: FUR });
  }
  if (coat === 'calico') {
    parts.push(
      { geo: sph(0.22), color: '#e0812e', pos: [-0.25, 0.55, -0.7], scale: [1, 0.7, 1], surf: FUR },
      { geo: sph(0.25), color: '#2b2b33', pos: [0.22, 0.12, 0.3], scale: [1, 0.4, 1.2], surf: FUR },
      { geo: sph(0.22), color: '#e0812e', pos: [-0.2, 0.1, 0.65], scale: [1, 0.4, 1.1], surf: FUR },
    );
  }
  return bake(parts);
}

/** A striped swim ring (inflatable tube) for some of the cats. */
export function swimRingGeometry(): THREE.BufferGeometry {
  const parts: Part[] = [];
  const n = 8;
  for (let i = 0; i < n; i++) {
    parts.push({
      geo: new THREE.TorusGeometry(0.85, 0.24, 10, 8, (Math.PI * 2) / n + 0.01),
      color: i % 2 ? '#ffffff' : '#ff4f86',
      rot: [Math.PI / 2, 0, (i / n) * Math.PI * 2],
      surf: [0.25, 0, 0],
    });
  }
  return bake(parts);
}

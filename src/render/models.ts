import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

type V3 = [number, number, number];

interface Part {
  geo: THREE.BufferGeometry;
  color: THREE.ColorRepresentation;
  pos?: V3;
  rot?: V3;
  scale?: V3;
}

/** Bakes colored primitive parts into one non-indexed geometry with vertex colors. */
export function bake(parts: Part[]): THREE.BufferGeometry {
  const geos = parts.map((p) => {
    let g = p.geo.clone();
    const m = new THREE.Matrix4().compose(
      new THREE.Vector3(...(p.pos ?? [0, 0, 0])),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(...(p.rot ?? [0, 0, 0]))),
      new THREE.Vector3(...(p.scale ?? [1, 1, 1])),
    );
    g.applyMatrix4(m);
    if (g.index) g = g.toNonIndexed();
    if (g.getAttribute('uv')) g.deleteAttribute('uv');
    const c = new THREE.Color(p.color);
    const n = g.getAttribute('position').count;
    const col = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      col[i * 3] = c.r;
      col[i * 3 + 1] = c.g;
      col[i * 3 + 2] = c.b;
    }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    return g;
  });
  const merged = mergeGeometries(geos, false);
  if (!merged) throw new Error('mergeGeometries failed');
  merged.computeVertexNormals();
  merged.computeBoundingSphere();
  return merged;
}

const box = (w: number, h: number, d: number) => new THREE.BoxGeometry(w, h, d);
const cyl = (rt: number, rb: number, h: number, seg = 7) => new THREE.CylinderGeometry(rt, rb, h, seg);
const ico = (r: number, detail = 0) => new THREE.IcosahedronGeometry(r, detail);
const cone = (r: number, h: number, seg = 5) => new THREE.ConeGeometry(r, h, seg);
const dome = (r: number) => new THREE.SphereGeometry(r, 9, 5, 0, Math.PI * 2, 0, Math.PI * 0.55);

/** Squad trooper, ~1.0m tall, facing -Z. */
export function soldierGeometry(): THREE.BufferGeometry {
  return bake([
    { geo: box(0.12, 0.3, 0.15), color: '#1b2744', pos: [-0.085, 0.15, 0] },
    { geo: box(0.12, 0.3, 0.15), color: '#1b2744', pos: [0.085, 0.15, 0] },
    { geo: cyl(0.17, 0.2, 0.38), color: '#2d6be4', pos: [0, 0.48, 0] },
    { geo: box(0.27, 0.17, 0.07), color: '#e9f0ff', pos: [0, 0.52, -0.17] },
    { geo: box(0.25, 0.27, 0.14), color: '#1d3f86', pos: [0, 0.5, 0.2] },
    { geo: ico(0.17, 1), color: '#f2c38f', pos: [0, 0.82, 0] },
    { geo: dome(0.2), color: '#2353c4', pos: [0, 0.83, 0.01] },
    { geo: box(0.28, 0.06, 0.05), color: '#7ef6ff', pos: [0, 0.82, -0.165] },
    { geo: box(0.075, 0.085, 0.52), color: '#262a33', pos: [0.13, 0.54, -0.24] },
    { geo: box(0.05, 0.05, 0.1), color: '#4a505c', pos: [0.13, 0.555, -0.53] },
  ]);
}

/** Basic swarm imp, ~0.85m tall, facing -Z. */
export function impGeometry(body = '#d7263d', belly = '#ff6f6f', horn = '#ffe9b8'): THREE.BufferGeometry {
  return bake([
    { geo: ico(0.31, 0), color: body, pos: [0, 0.4, 0], scale: [1, 1.15, 0.95] },
    { geo: ico(0.17, 0), color: belly, pos: [0, 0.33, -0.18], scale: [1, 1.1, 0.55] },
    { geo: cone(0.065, 0.22, 4), color: horn, pos: [-0.15, 0.76, -0.02], rot: [0, 0, 0.4] },
    { geo: cone(0.065, 0.22, 4), color: horn, pos: [0.15, 0.76, -0.02], rot: [0, 0, -0.4] },
    { geo: new THREE.OctahedronGeometry(0.06), color: '#fff27a', pos: [-0.1, 0.5, -0.27] },
    { geo: new THREE.OctahedronGeometry(0.06), color: '#fff27a', pos: [0.1, 0.5, -0.27] },
  ]);
}

/** Armored imp: steel helmet + small shield. */
export function armoredGeometry(): THREE.BufferGeometry {
  return bake([
    { geo: ico(0.33, 0), color: '#a51d33', pos: [0, 0.42, 0], scale: [1, 1.12, 0.95] },
    { geo: ico(0.18, 0), color: '#e85a66', pos: [0, 0.34, -0.19], scale: [1, 1.1, 0.55] },
    { geo: dome(0.3), color: '#8e98ab', pos: [0, 0.6, 0], scale: [1, 0.9, 1] },
    { geo: box(0.07, 0.07, 0.07), color: '#c9d1e0', pos: [0, 0.88, 0] },
    { geo: cone(0.06, 0.2, 4), color: '#d9dee8', pos: [-0.2, 0.76, 0], rot: [0, 0, 0.7] },
    { geo: cone(0.06, 0.2, 4), color: '#d9dee8', pos: [0.2, 0.76, 0], rot: [0, 0, -0.7] },
    { geo: new THREE.OctahedronGeometry(0.06), color: '#fff27a', pos: [-0.1, 0.5, -0.29] },
    { geo: new THREE.OctahedronGeometry(0.06), color: '#fff27a', pos: [0.1, 0.5, -0.29] },
    { geo: box(0.42, 0.44, 0.07), color: '#6f7a90', pos: [0.05, 0.36, -0.36] },
    { geo: box(0.3, 0.06, 0.08), color: '#c9d1e0', pos: [0.05, 0.42, -0.4] },
  ]);
}

/** Runner: small, orange and spiky. */
export function runnerGeometry(): THREE.BufferGeometry {
  return bake([
    { geo: ico(0.27, 0), color: '#ff7a1f', pos: [0, 0.34, 0], scale: [0.9, 1.05, 1.15] },
    { geo: ico(0.14, 0), color: '#ffc36b', pos: [0, 0.3, -0.18], scale: [1, 1, 0.55] },
    { geo: cone(0.06, 0.26, 4), color: '#3b1a0a', pos: [0, 0.6, 0.06], rot: [-0.6, 0, 0] },
    { geo: cone(0.05, 0.22, 4), color: '#3b1a0a', pos: [0, 0.52, 0.22], rot: [-1.1, 0, 0] },
    { geo: new THREE.OctahedronGeometry(0.055), color: '#ffffff', pos: [-0.09, 0.42, -0.24] },
    { geo: new THREE.OctahedronGeometry(0.055), color: '#ffffff', pos: [0.09, 0.42, -0.24] },
  ]);
}

/** Brute: a big horned bruiser with a club (~2.3m tall). */
export function bruteGeometry(): THREE.BufferGeometry {
  return bake([
    { geo: box(0.32, 0.6, 0.36), color: '#4a1426', pos: [-0.3, 0.3, 0] },
    { geo: box(0.32, 0.6, 0.36), color: '#4a1426', pos: [0.3, 0.3, 0] },
    { geo: ico(0.78, 1), color: '#8c1d3c', pos: [0, 1.25, 0], scale: [1.05, 0.95, 0.85] },
    { geo: ico(0.5, 0), color: '#d65a6d', pos: [0, 1.15, -0.45], scale: [1, 0.9, 0.5] },
    { geo: ico(0.42, 1), color: '#9e2445', pos: [0, 2.0, -0.12] },
    { geo: cone(0.12, 0.55, 5), color: '#fff0c8', pos: [-0.32, 2.38, -0.05], rot: [0, 0, 0.55] },
    { geo: cone(0.12, 0.55, 5), color: '#fff0c8', pos: [0.32, 2.38, -0.05], rot: [0, 0, -0.55] },
    { geo: new THREE.OctahedronGeometry(0.09), color: '#fff27a', pos: [-0.15, 2.05, -0.5] },
    { geo: new THREE.OctahedronGeometry(0.09), color: '#fff27a', pos: [0.15, 2.05, -0.5] },
    { geo: box(0.36, 0.1, 0.1), color: '#2b0a14', pos: [0, 1.85, -0.5] },
    { geo: box(0.28, 0.85, 0.28), color: '#7a1834', pos: [-0.85, 1.25, -0.1], rot: [0.3, 0, 0.25] },
    { geo: box(0.28, 0.85, 0.28), color: '#7a1834', pos: [0.85, 1.25, -0.25], rot: [0.9, 0, -0.2] },
    { geo: cyl(0.12, 0.22, 1.5, 7), color: '#6b4a2b', pos: [0.95, 1.35, -0.95], rot: [1.25, 0, 0] },
    { geo: ico(0.3, 0), color: '#5a3d22', pos: [0.95, 1.2, -1.6] },
    { geo: cone(0.07, 0.25, 4), color: '#d9dee8', pos: [1.18, 1.25, -1.6], rot: [0, 0, -1.57] },
    { geo: cone(0.07, 0.25, 4), color: '#d9dee8', pos: [0.72, 1.25, -1.6], rot: [0, 0, 1.57] },
  ]);
}

/** Level boss: a crowned giant (same rig as the brute, scaled up by its view). */
export function bossGeometry(): THREE.BufferGeometry {
  return bake([
    { geo: box(0.34, 0.6, 0.38), color: '#2a1240', pos: [-0.32, 0.3, 0] },
    { geo: box(0.34, 0.6, 0.38), color: '#2a1240', pos: [0.32, 0.3, 0] },
    { geo: ico(0.8, 1), color: '#4e1f7a', pos: [0, 1.25, 0], scale: [1.08, 0.98, 0.88] },
    { geo: ico(0.52, 0), color: '#a78bfa', pos: [0, 1.15, -0.46], scale: [1, 0.9, 0.5] },
    { geo: ico(0.44, 1), color: '#5b2590', pos: [0, 2.02, -0.1] },
    { geo: cyl(0.4, 0.36, 0.22, 8), color: '#ffcc33', pos: [0, 2.42, -0.08] },
    { geo: cone(0.08, 0.3, 4), color: '#ffe680', pos: [0, 2.66, -0.42] },
    { geo: cone(0.08, 0.3, 4), color: '#ffe680', pos: [-0.3, 2.66, -0.25] },
    { geo: cone(0.08, 0.3, 4), color: '#ffe680', pos: [0.3, 2.66, -0.25] },
    { geo: cone(0.08, 0.3, 4), color: '#ffe680', pos: [-0.3, 2.66, 0.12] },
    { geo: cone(0.08, 0.3, 4), color: '#ffe680', pos: [0.3, 2.66, 0.12] },
    { geo: cone(0.13, 0.6, 5), color: '#f5f0ff', pos: [-0.4, 2.3, 0.02], rot: [0, 0, 0.9] },
    { geo: cone(0.13, 0.6, 5), color: '#f5f0ff', pos: [0.4, 2.3, 0.02], rot: [0, 0, -0.9] },
    { geo: new THREE.OctahedronGeometry(0.1), color: '#5ff3ff', pos: [-0.16, 2.06, -0.5] },
    { geo: new THREE.OctahedronGeometry(0.1), color: '#5ff3ff', pos: [0.16, 2.06, -0.5] },
    { geo: box(0.3, 0.9, 0.3), color: '#3d1760', pos: [-0.88, 1.25, -0.1], rot: [0.3, 0, 0.25] },
    { geo: box(0.3, 0.9, 0.3), color: '#3d1760', pos: [0.88, 1.25, -0.25], rot: [0.9, 0, -0.2] },
    { geo: cyl(0.07, 0.07, 2.2, 6), color: '#c9a227', pos: [1.0, 1.4, -0.95], rot: [1.25, 0, 0] },
    { geo: new THREE.OctahedronGeometry(0.32), color: '#5ff3ff', pos: [1.0, 1.05, -2.0] },
  ]);
}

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

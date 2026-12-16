import * as THREE from 'three';
import { MAX_ENEMIES } from '../sim/constants';
import type { Sim } from '../sim/sim';
import { armoredGeometry, impGeometry, runnerGeometry } from './models';
import { writeMatrix } from './units';

const VIEW_BACK = 16;
const VIEW_AHEAD = 125;

/** The swarm: one InstancedMesh per enemy kind, with per-instance hit flash. */
export class EnemiesView {
  readonly meshes: THREE.InstancedMesh[];
  private readonly counts = [0, 0, 0];

  constructor(scene: THREE.Scene) {
    const mat = new THREE.MeshLambertMaterial({ vertexColors: true });
    const geos = [impGeometry(), armoredGeometry(), runnerGeometry()];
    const caps = [MAX_ENEMIES, Math.ceil(MAX_ENEMIES * 0.6), Math.ceil(MAX_ENEMIES * 0.4)];
    this.meshes = geos.map((g, k) => {
      const m = new THREE.InstancedMesh(g, mat, caps[k]);
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(caps[k] * 3).fill(1), 3);
      m.instanceColor.setUsage(THREE.DynamicDrawUsage);
      m.castShadow = true;
      m.frustumCulled = false;
      m.count = 0;
      scene.add(m);
      return m;
    });
  }

  update(sim: Sim, time: number): void {
    const counts = this.counts;
    counts[0] = counts[1] = counts[2] = 0;
    const zMin = sim.cz - VIEW_BACK;
    const zMax = sim.cz + VIEW_AHEAD;
    const mats = this.meshes.map((m) => m.instanceMatrix.array as Float32Array);
    const cols = this.meshes.map((m) => (m.instanceColor as THREE.InstancedBufferAttribute).array as Float32Array);
    const caps = this.meshes.map((m) => m.instanceMatrix.count);
    for (const g of sim.groups) {
      if (g.alive === 0) continue;
      if (!g.active && (g.z0 > zMax || g.z1 < zMin)) continue;
      for (let j = g.start; j < g.end; j++) {
        const st = sim.estate[j];
        if (st === 2) continue;
        const z = sim.ez[j];
        if (z < zMin || z > zMax) continue;
        const k = sim.ekind[j];
        const i = counts[k];
        if (i >= caps[k]) continue;
        counts[k]++;
        let yaw = Math.PI;
        let y = 0;
        let sy = 1;
        const ph = time * (k === 2 ? 16 : 11) + j * 0.73;
        if (st === 1) {
          const vx = sim.evx[j];
          const vz = sim.evz[j];
          if (vx * vx + vz * vz > 0.01) yaw = Math.atan2(-vx, vz);
          const b = Math.abs(Math.sin(ph));
          y = b * 0.1;
          sy = 0.94 + b * 0.1;
        } else {
          y = 0.02 + Math.sin(time * 2.2 + j) * 0.02;
          yaw = Math.PI + Math.sin(j * 12.9898) * 0.5;
          sy = 1 + Math.sin(time * 3 + j) * 0.03;
        }
        const s = k === 1 ? 1.05 : 1;
        writeMatrix(mats[k], i, sim.ex[j], y, -z, yaw, s, s * sy);
        const f = sim.eflash[j] > 0 ? 1 + sim.eflash[j] * 22 : 1;
        cols[k][i * 3] = f;
        cols[k][i * 3 + 1] = f;
        cols[k][i * 3 + 2] = f;
      }
    }
    for (let k = 0; k < 3; k++) {
      const m = this.meshes[k];
      m.count = counts[k];
      m.instanceMatrix.needsUpdate = true;
      (m.instanceColor as THREE.InstancedBufferAttribute).needsUpdate = true;
    }
  }
}

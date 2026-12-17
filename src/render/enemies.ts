import * as THREE from 'three';
import { MAX_ENEMIES } from '../sim/constants';
import type { Sim } from '../sim/sim';
import { armoredGeometry, farEnemyGeometry, impGeometry, runnerGeometry } from './models';
import { createUnitMaterial } from './unitMaterial';
import { writeMatrix } from './units';

const VIEW_BACK = 16;
const VIEW_AHEAD = 125;
/** Enemies closer than this (ahead of the squad) use the detailed mesh and cast shadows. */
const NEAR_AHEAD = 20;
const KINDS = ['imp', 'armored', 'runner'] as const;
const NEAR_GEO = [impGeometry, armoredGeometry, runnerGeometry];

interface Layer {
  mesh: THREE.InstancedMesh;
  anim: THREE.InstancedBufferAttribute;
  count: number;
  cap: number;
}

function layer(geo: THREE.BufferGeometry, mat: THREE.Material, cap: number, shadow: boolean): Layer {
  const anim = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3), 3);
  anim.setUsage(THREE.DynamicDrawUsage);
  geo.setAttribute('iAnim', anim);
  const mesh = new THREE.InstancedMesh(geo, mat, cap);
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3).fill(1), 3);
  mesh.instanceColor.setUsage(THREE.DynamicDrawUsage);
  mesh.castShadow = shadow;
  mesh.frustumCulled = false;
  mesh.count = 0;
  return { mesh, anim, count: 0, cap };
}

/**
 * The swarm: per enemy kind, a detailed instanced mesh near the squad and a low-poly one for the
 * distant horde, with per-instance hit flash and GPU walk animation.
 */
export class EnemiesView {
  private readonly near: Layer[];
  private readonly far: Layer[];
  private readonly mat = createUnitMaterial();
  private nearCap = 300;
  private detail = 1;

  constructor(private readonly scene: THREE.Scene) {
    const caps = [MAX_ENEMIES, Math.ceil(MAX_ENEMIES * 0.6), Math.ceil(MAX_ENEMIES * 0.4)];
    this.near = KINDS.map((_, k) => layer(NEAR_GEO[k](this.detail), this.mat, Math.min(caps[k], 900), true));
    this.far = KINDS.map((kind, k) => layer(farEnemyGeometry(kind), this.mat, caps[k], false));
    for (const l of [...this.near, ...this.far]) scene.add(l.mesh);
  }

  get meshes(): THREE.InstancedMesh[] {
    return [...this.near, ...this.far].map((l) => l.mesh);
  }

  /** 2 = high (detail 1 meshes, all shadows), 1 = medium, 0 = low (no swarm shadows, fewer detailed units). */
  setQuality(q: number): void {
    this.nearCap = q >= 2 ? 300 : q === 1 ? 200 : 100;
    const detail = q >= 2 ? 1 : 0;
    for (const l of this.near) l.mesh.castShadow = q > 0;
    for (const l of this.far) l.mesh.castShadow = q >= 2;
    if (detail === this.detail) return;
    this.detail = detail;
    this.near.forEach((l, k) => {
      const geo = NEAR_GEO[k](detail);
      geo.setAttribute('iAnim', l.anim);
      l.mesh.geometry.dispose();
      l.mesh.geometry = geo;
    });
  }

  update(sim: Sim, time: number): void {
    for (const l of this.near) l.count = 0;
    for (const l of this.far) l.count = 0;
    const zMin = sim.cz - VIEW_BACK;
    const zMax = sim.cz + VIEW_AHEAD;
    const zNear = sim.cz + NEAR_AHEAD;
    const nearCap = this.nearCap;
    for (const g of sim.groups) {
      if (g.alive === 0) continue;
      if (!g.active && (g.z0 > zMax || g.z1 < zMin)) continue;
      for (let j = g.start; j < g.end; j++) {
        const st = sim.estate[j];
        if (st === 2) continue;
        const z = sim.ez[j];
        if (z < zMin || z > zMax) continue;
        const k = sim.ekind[j];
        let l = this.near[k];
        if (z > zNear || l.count >= Math.min(nearCap, l.cap)) l = this.far[k];
        if (l.count >= l.cap) continue;
        const i = l.count++;
        let yaw = Math.PI;
        let y = 0;
        let sy = 1;
        const speed = k === 2 ? 1.45 : 1;
        const phase = j * 0.73;
        let amp = 0.12;
        let aspd = 0.3;
        if (st === 1) {
          const vx = sim.evx[j];
          const vz = sim.evz[j];
          const v2 = vx * vx + vz * vz;
          if (v2 > 0.01) yaw = Math.atan2(-vx, vz);
          const b = Math.abs(Math.sin(time * 11 * speed + phase));
          y = b * 0.07;
          sy = 0.96 + b * 0.06;
          amp = v2 > 0.04 ? 0.9 : 0.25;
          aspd = speed;
        } else {
          y = 0.02 + Math.sin(time * 2.2 + j) * 0.02;
          yaw = Math.PI + Math.sin(j * 12.9898) * 0.5;
          sy = 1 + Math.sin(time * 3 + j) * 0.03;
        }
        const s = k === 1 ? 1.05 : 1;
        writeMatrix(l.mesh.instanceMatrix.array as Float32Array, i, sim.ex[j], y, -z, yaw, s, s * sy);
        const an = l.anim.array as Float32Array;
        an[i * 3] = phase;
        an[i * 3 + 1] = amp;
        an[i * 3 + 2] = aspd;
        const f = sim.eflash[j] > 0 ? 1 + sim.eflash[j] * 22 : 1;
        const col = (l.mesh.instanceColor as THREE.InstancedBufferAttribute).array as Float32Array;
        col[i * 3] = f;
        col[i * 3 + 1] = f;
        col[i * 3 + 2] = f;
      }
    }
    for (const l of [...this.near, ...this.far]) {
      const m = l.mesh;
      m.count = l.count;
      if (l.count === 0) continue;
      m.instanceMatrix.clearUpdateRanges();
      m.instanceMatrix.addUpdateRange(0, l.count * 16);
      m.instanceMatrix.needsUpdate = true;
      const col = m.instanceColor as THREE.InstancedBufferAttribute;
      col.clearUpdateRanges();
      col.addUpdateRange(0, l.count * 3);
      col.needsUpdate = true;
      l.anim.clearUpdateRanges();
      l.anim.addUpdateRange(0, l.count * 3);
      l.anim.needsUpdate = true;
    }
  }

  dispose(): void {
    for (const l of [...this.near, ...this.far]) {
      this.scene.remove(l.mesh);
      l.mesh.geometry.dispose();
      l.mesh.dispose();
    }
    this.mat.dispose();
  }
}

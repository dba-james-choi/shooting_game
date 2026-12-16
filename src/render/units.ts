import * as THREE from 'three';
import { easeOutBack } from '../core/math';
import { MAX_BULLETS, MAX_SOLDIERS, SQUAD_SPEED } from '../sim/constants';
import type { Sim } from '../sim/sim';
import { soldierGeometry } from './models';

/** Writes a yaw-rotated, uniformly scaled transform into a matrix array (column-major). */
export function writeMatrix(
  arr: Float32Array,
  i: number,
  x: number,
  y: number,
  z: number,
  yaw: number,
  s: number,
  sy = s,
): void {
  const c = Math.cos(yaw);
  const sn = Math.sin(yaw);
  const o = i * 16;
  arr[o] = c * s;
  arr[o + 1] = 0;
  arr[o + 2] = -sn * s;
  arr[o + 3] = 0;
  arr[o + 4] = 0;
  arr[o + 5] = sy;
  arr[o + 6] = 0;
  arr[o + 7] = 0;
  arr[o + 8] = sn * s;
  arr[o + 9] = 0;
  arr[o + 10] = c * s;
  arr[o + 11] = 0;
  arr[o + 12] = x;
  arr[o + 13] = y;
  arr[o + 14] = z;
  arr[o + 15] = 1;
}

/** Instanced squad and bullet tracers. */
export class UnitsView {
  readonly soldiers: THREE.InstancedMesh;
  readonly bullets: THREE.InstancedMesh;

  constructor(scene: THREE.Scene) {
    const unitMat = new THREE.MeshLambertMaterial({ vertexColors: true });
    this.soldiers = new THREE.InstancedMesh(soldierGeometry(), unitMat, MAX_SOLDIERS);
    this.soldiers.castShadow = true;
    this.soldiers.frustumCulled = false;
    this.soldiers.count = 0;
    this.soldiers.instanceMatrix.setUsage(THREE.DynamicDrawUsage);

    const bulletGeo = new THREE.BoxGeometry(0.09, 0.09, 1.0);
    bulletGeo.translate(0, 0, 0.42); // tail extends behind the head
    this.bullets = new THREE.InstancedMesh(
      bulletGeo,
      new THREE.MeshBasicMaterial({ color: '#ffb92e', toneMapped: false }),
      MAX_BULLETS,
    );
    this.bullets.frustumCulled = false;
    this.bullets.count = 0;
    this.bullets.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.bullets.renderOrder = 4;
    scene.add(this.soldiers, this.bullets);
  }

  update(sim: Sim, time: number): void {
    const arr = this.soldiers.instanceMatrix.array as Float32Array;
    const run = Math.min(1, sim.speed / SQUAD_SPEED);
    for (let i = 0; i < sim.count; i++) {
      const age = sim.sAge[i];
      const s = age < 0.35 ? Math.max(0.05, easeOutBack(age / 0.35)) : 1;
      const ph = time * 13 + i * 1.73;
      const moving = run > 0.1 || age < 3;
      const bob = moving ? Math.abs(Math.sin(ph)) * 0.08 : Math.sin(time * 3 + i) * 0.01 + 0.01;
      const sway = moving ? Math.sin(ph) * 0.08 : 0;
      writeMatrix(arr, i, sim.sx[i], bob, -sim.sz[i], sway, s);
    }
    this.soldiers.count = sim.count;
    this.soldiers.instanceMatrix.needsUpdate = true;

    const barr = this.bullets.instanceMatrix.array as Float32Array;
    for (let i = 0; i < sim.bCount; i++) {
      const yaw = -Math.atan2(sim.bvx[i], sim.bvz[i]);
      writeMatrix(barr, i, sim.bx[i], 0.56, -sim.bz[i], yaw, 1);
    }
    this.bullets.count = sim.bCount;
    this.bullets.instanceMatrix.needsUpdate = true;
  }
}

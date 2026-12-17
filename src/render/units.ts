import * as THREE from 'three';
import { easeOutBack } from '../core/math';
import { MAX_BULLETS, MAX_SOLDIERS, SQUAD_SPEED } from '../sim/constants';
import type { Sim } from '../sim/sim';
import { farSoldierGeometry, soldierGeometry } from './models';
import { createUnitMaterial } from './unitMaterial';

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

/** Marks only the used part of a dynamic instance buffer for upload. */
function upload(attr: THREE.BufferAttribute, floats: number): void {
  if (floats <= 0) return;
  attr.clearUpdateRanges();
  attr.addUpdateRange(0, floats);
  attr.needsUpdate = true;
}

function soldierLayer(geo: THREE.BufferGeometry, mat: THREE.Material, cap: number) {
  const anim = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3), 3);
  anim.setUsage(THREE.DynamicDrawUsage);
  geo.setAttribute('iAnim', anim);
  const mesh = new THREE.InstancedMesh(geo, mat, cap);
  mesh.castShadow = true;
  mesh.frustumCulled = false;
  mesh.count = 0;
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  return { mesh, anim };
}

/** Instanced squad (a detailed subset + low-poly rest) and bullet tracers. */
export class UnitsView {
  /** detailed troopers: the first `nearCap` squad members (a stable subset spread through the crowd) */
  readonly soldiers: THREE.InstancedMesh;
  /** low-poly troopers for the rest of a big squad */
  readonly backRanks: THREE.InstancedMesh;
  readonly bullets: THREE.InstancedMesh;
  private readonly anim: THREE.InstancedBufferAttribute;
  private readonly farAnim: THREE.InstancedBufferAttribute;
  private nearCap = 100;
  private detail = 2;

  constructor(scene: THREE.Scene) {
    const mat = createUnitMaterial();
    const near = soldierLayer(soldierGeometry(this.detail), mat, MAX_SOLDIERS);
    const far = soldierLayer(farSoldierGeometry(), mat, MAX_SOLDIERS);
    this.soldiers = near.mesh;
    this.anim = near.anim;
    this.backRanks = far.mesh;
    this.farAnim = far.anim;

    const bulletGeo = new THREE.BoxGeometry(0.06, 0.06, 1.0);
    bulletGeo.translate(0, 0, 0.42); // tail extends behind the head
    this.bullets = new THREE.InstancedMesh(
      bulletGeo,
      // HDR color: bright enough to bloom
      new THREE.MeshBasicMaterial({ color: new THREE.Color(1.9, 1.05, 0.3), toneMapped: false }),
      MAX_BULLETS,
    );
    this.bullets.frustumCulled = false;
    this.bullets.count = 0;
    this.bullets.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.bullets.renderOrder = 4;
    scene.add(this.soldiers, this.backRanks, this.bullets);
  }

  setQuality(q: number): void {
    this.nearCap = q >= 2 ? 100 : q === 1 ? 70 : 40;
    const detail = q >= 2 ? 2 : q === 1 ? 1 : 0;
    if (detail === this.detail) return;
    this.detail = detail;
    const geo = soldierGeometry(detail);
    geo.setAttribute('iAnim', this.anim);
    this.soldiers.geometry.dispose();
    this.soldiers.geometry = geo;
  }

  update(sim: Sim, time: number): void {
    const run = Math.min(1, sim.speed / SQUAD_SPEED);
    const nearN = Math.min(sim.count, this.nearCap);
    for (let i = 0; i < sim.count; i++) {
      const isNear = i < nearN;
      const arr = (isNear ? this.soldiers : this.backRanks).instanceMatrix.array as Float32Array;
      const an = (isNear ? this.anim : this.farAnim).array as Float32Array;
      const o = isNear ? i : i - nearN;
      const age = sim.sAge[i];
      const s = age < 0.35 ? Math.max(0.05, easeOutBack(age / 0.35)) : 1;
      const phase = i * 1.73;
      const moving = run > 0.1 || age < 3;
      const amp = moving ? 0.55 + run * 0.25 : 0;
      // the GPU swings the legs with sin(time * 11 * speed + phase); the bob matches the step
      const bob = moving ? Math.abs(Math.sin(time * 11 * 1.1 + phase)) * 0.05 : Math.sin(time * 3 + i) * 0.01 + 0.01;
      const sway = moving ? Math.sin(time * 5.5 + phase) * 0.06 : 0;
      writeMatrix(arr, o, sim.sx[i], bob, -sim.sz[i], sway, s);
      an[o * 3] = phase;
      an[o * 3 + 1] = amp;
      an[o * 3 + 2] = 1.1;
    }
    this.soldiers.count = nearN;
    this.backRanks.count = sim.count - nearN;
    upload(this.soldiers.instanceMatrix, nearN * 16);
    upload(this.backRanks.instanceMatrix, (sim.count - nearN) * 16);
    upload(this.anim, nearN * 3);
    upload(this.farAnim, (sim.count - nearN) * 3);

    const barr = this.bullets.instanceMatrix.array as Float32Array;
    for (let i = 0; i < sim.bCount; i++) {
      const yaw = -Math.atan2(sim.bvx[i], sim.bvz[i]);
      writeMatrix(barr, i, sim.bx[i], 0.56, -sim.bz[i], yaw, 1);
    }
    this.bullets.count = sim.bCount;
    upload(this.bullets.instanceMatrix, sim.bCount * 16);
  }
}

import * as THREE from 'three';
import { Rng } from '../core/rng';
import { WATER_Y } from './environment';
import { type CatCoat, catGeometry, swimRingGeometry } from './models';
import { createUnitMaterial } from './unitMaterial';
import { writeMatrix } from './units';

const COATS: CatCoat[] = ['orange', 'grey', 'tuxedo', 'cream', 'calico'];
/** Cats live in this window around the squad (sim z) and are recycled ahead when left behind. */
const BEHIND = 30;
const AHEAD = 170;
const RIPPLES_PER_CAT = 2;
const RIPPLE_PERIOD = 1.8;

interface Cat {
  coat: number;
  x: number;
  z: number;
  /** Swimming direction along the lane (+1 / -1) and speed (m/s). */
  dir: number;
  speed: number;
  wander: number;
  phase: number;
  size: number;
  ring: boolean;
}

function rippleTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const x = c.getContext('2d')!;
  const g = x.createRadialGradient(64, 64, 30, 64, 64, 64);
  g.addColorStop(0, 'rgba(255,255,255,0)');
  g.addColorStop(0.55, 'rgba(255,255,255,0.75)');
  g.addColorStop(0.75, 'rgba(255,255,255,0.25)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = g;
  x.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(c);
}

/**
 * Cats paddling in the water below the bridge: instanced per coat, with GPU paw strokes,
 * head bobbing, the odd swim ring, and expanding ripple rings behind them.
 */
export class SwimmingCats {
  readonly group = new THREE.Group();
  private readonly cats: Cat[] = [];
  private readonly meshes: THREE.InstancedMesh[];
  private readonly anims: THREE.InstancedBufferAttribute[] = [];
  private readonly rings: THREE.InstancedMesh;
  private readonly ripples: THREE.InstancedMesh;
  private readonly rng = new Rng(77);
  private readonly mat = createUnitMaterial();
  private readonly tmpM = new THREE.Matrix4();
  private readonly tmpS = new THREE.Vector3();
  private readonly tmpP = new THREE.Vector3();
  private readonly flat = new THREE.Quaternion().setFromEuler(new THREE.Euler(-Math.PI / 2, 0, 0));
  private count: number;
  private lastZ = 0;

  constructor(private readonly max = 70) {
    this.count = max;
    this.meshes = COATS.map((coat) => {
      const geo = catGeometry(coat);
      const anim = new THREE.InstancedBufferAttribute(new Float32Array(max * 3), 3);
      anim.setUsage(THREE.DynamicDrawUsage);
      geo.setAttribute('iAnim', anim);
      this.anims.push(anim);
      const m = new THREE.InstancedMesh(geo, this.mat, max);
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      m.frustumCulled = false;
      m.count = 0;
      return m;
    });
    const ringGeo = swimRingGeometry();
    ringGeo.setAttribute('iAnim', new THREE.InstancedBufferAttribute(new Float32Array(max * 3), 3));
    this.rings = new THREE.InstancedMesh(ringGeo, this.mat, max);
    this.rings.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.rings.frustumCulled = false;
    this.rings.count = 0;
    const ripGeo = new THREE.PlaneGeometry(1, 1);
    this.ripples = new THREE.InstancedMesh(
      ripGeo,
      new THREE.MeshBasicMaterial({
        map: rippleTexture(),
        color: '#d6efff',
        transparent: true,
        depthWrite: false,
        opacity: 0.55,
        blending: THREE.AdditiveBlending,
      }),
      max * RIPPLES_PER_CAT,
    );
    this.ripples.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.ripples.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(max * RIPPLES_PER_CAT * 3), 3);
    this.ripples.frustumCulled = false;
    this.ripples.renderOrder = -3;
    this.group.add(this.ripples, this.rings, ...this.meshes);
    for (let i = 0; i < max; i++) this.cats.push(this.spawn(0, this.rng.range(-BEHIND, AHEAD)));
  }

  /** Fewer cats on weaker devices. */
  setQuality(q: number): void {
    this.count = Math.round(this.max * (q >= 2 ? 1 : q === 1 ? 0.7 : 0.4));
  }

  /** Scatter the school around a new level's start. */
  reset(z: number): void {
    for (let i = 0; i < this.cats.length; i++) this.cats[i] = this.spawn(z, this.rng.range(-BEHIND, AHEAD));
    this.lastZ = z;
  }

  private spawn(cz: number, ahead: number): Cat {
    const r = this.rng;
    const side = r.sign();
    // more cats close to the bridge, where portrait screens can see them
    const x = side * (8.5 + Math.pow(r.next(), 2.2) * 34);
    return {
      coat: r.int(0, COATS.length - 1),
      x,
      z: cz + ahead,
      dir: r.chance(0.6) ? 1 : -1,
      speed: r.range(0.5, 1.3),
      wander: r.range(0.5, 2.2),
      phase: r.range(0, Math.PI * 2),
      size: r.range(1.1, 1.6),
      ring: r.chance(0.22),
    };
  }

  update(focusZ: number, time: number, dt: number): void {
    // a new level (or a big jump) re-scatters the school
    if (Math.abs(focusZ - this.lastZ) > 60) this.reset(focusZ);
    this.lastZ = focusZ;
    const per = COATS.map(() => 0);
    let rings = 0;
    let rips = 0;
    const ripCol = this.ripples.instanceColor as THREE.InstancedBufferAttribute;
    for (let i = 0; i < this.count; i++) {
      const c = this.cats[i];
      c.z += c.dir * c.speed * dt;
      if (c.z < focusZ - BEHIND || c.z > focusZ + AHEAD + 20) {
        this.cats[i] = this.spawn(focusZ, c.z < focusZ - BEHIND ? AHEAD + this.rng.range(0, 15) : -BEHIND + 2);
        continue;
      }
      const t = time * c.speed * 1.4 + c.phase;
      const x = c.x + Math.sin(time * 0.25 + c.phase) * c.wander;
      const bob = Math.sin(t * 2) * 0.06;
      // heading follows the wander a little
      const yaw = (c.dir > 0 ? Math.PI : 0) + Math.cos(time * 0.25 + c.phase) * 0.25 * c.dir;
      const k = c.coat;
      const mesh = this.meshes[k];
      const j = per[k]++;
      const s = c.size;
      writeMatrix(mesh.instanceMatrix.array as Float32Array, j, x, WATER_Y + bob + (c.ring ? 0.12 : 0), -c.z, yaw, s);
      const an = this.anims[k].array as Float32Array;
      an[j * 3] = c.phase;
      an[j * 3 + 1] = 0.9;
      an[j * 3 + 2] = c.speed * 0.55;
      if (c.ring) {
        writeMatrix(this.rings.instanceMatrix.array as Float32Array, rings++, x, WATER_Y + 0.05 + bob * 0.6, -c.z + 0.12 * s, yaw, s);
      }
      // ripples: rings expanding from the cat, staggered in time
      for (let r = 0; r < RIPPLES_PER_CAT; r++) {
        const p = ((time + c.phase + (r * RIPPLE_PERIOD) / RIPPLES_PER_CAT) % RIPPLE_PERIOD) / RIPPLE_PERIOD;
        const size = (1.2 + p * 3.2) * s;
        this.tmpP.set(x, WATER_Y + 0.02, -(c.z - c.dir * p * 0.8));
        this.tmpS.set(size, size, 1);
        this.tmpM.compose(this.tmpP, this.flat, this.tmpS);
        this.ripples.setMatrixAt(rips, this.tmpM);
        const a = (1 - p) * 0.9;
        ripCol.setXYZ(rips, a, a, a);
        rips++;
      }
    }
    this.meshes.forEach((m, k) => {
      m.count = per[k];
      m.instanceMatrix.needsUpdate = true;
      this.anims[k].needsUpdate = true;
    });
    this.rings.count = rings;
    this.rings.instanceMatrix.needsUpdate = true;
    this.ripples.count = rips;
    this.ripples.instanceMatrix.needsUpdate = true;
    ripCol.needsUpdate = true;
  }
}

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { BARREL_R, BRUTE_R, CAGE_HD, CAGE_HW } from '../sim/constants';
import type { Barrel, Brute, Cage } from '../sim/sim';
import { labelTexture } from './labels';
import { bomberGeometry, bossGeometry, bruteGeometry, chargerGeometry, queenGeometry, soldierGeometry } from './models';
import { createUnitMaterial } from './unitMaterial';

const barGeo = new THREE.PlaneGeometry(1, 0.14);
const barBgMat = new THREE.MeshBasicMaterial({ color: '#11162b', transparent: true, opacity: 0.8, depthWrite: false });

/** A world-space health bar that faces the camera's general direction. */
export class HealthBar {
  readonly root = new THREE.Group();
  private readonly fill: THREE.Mesh;
  private readonly fillMat = new THREE.MeshBasicMaterial({ color: '#7dff6a', depthWrite: false });

  constructor(width: number) {
    const bg = new THREE.Mesh(barGeo, barBgMat);
    bg.scale.set(width + 0.08, 1.4, 1);
    this.fill = new THREE.Mesh(barGeo, this.fillMat);
    this.fill.position.z = 0.01;
    this.fill.scale.set(width, 1, 1);
    this.root.add(bg, this.fill);
    this.root.rotation.x = -0.55;
    this.root.renderOrder = 5;
    (this.root.userData as { w: number }).w = width;
  }

  set(f: number): void {
    const w = (this.root.userData as { w: number }).w;
    const k = Math.max(0.001, Math.min(1, f));
    this.fill.scale.x = w * k;
    this.fill.position.x = (-w * (1 - k)) / 2;
    this.fillMat.color.set(k > 0.5 ? '#7dff6a' : k > 0.25 ? '#ffd23f' : '#ff5a4a');
  }

  dispose(): void {
    this.fillMat.dispose();
  }
}

const geoCache = new Map<string, THREE.BufferGeometry>();
const GEO: Record<string, () => THREE.BufferGeometry> = {
  brute: () => bruteGeometry(),
  warlord: () => bossGeometry(),
  twin: () => bossGeometry(),
  charger: () => chargerGeometry(),
  bomber: () => bomberGeometry(),
  queen: () => queenGeometry(),
};
/** Material tints (multiplied with the vertex colors). */
const TINT: Record<string, string> = { twinA: '#ffb0a8', twinB: '#9fdcff', guard: '#ffd98a' };

function cachedGeometry(key: string): THREE.BufferGeometry {
  let g = geoCache.get(key);
  if (!g) {
    g = GEO[key]();
    geoCache.set(key, g);
  }
  return g;
}

export class BruteView {
  readonly root = new THREE.Group();
  private readonly body: THREE.Mesh;
  private readonly mat: THREE.MeshStandardMaterial;
  private readonly anim = { value: new THREE.Vector3(0, 0, 1) };
  private readonly bar = new HealthBar(1.8);
  private readonly scale: number;
  private dying = 0;
  done = false;

  constructor(b: Brute) {
    const kind = b.boss ? (b.boss.kind ?? 'warlord') : 'brute';
    this.mat = createUnitMaterial(this.anim);
    if (kind === 'twin') this.mat.color.set(b.x < 0 ? TINT.twinA : TINT.twinB);
    if (b.guard) this.mat.color.set(TINT.guard);
    this.body = new THREE.Mesh(cachedGeometry(kind), this.mat);
    this.body.castShadow = true;
    this.scale = (b.r ?? BRUTE_R) / 0.95;
    this.body.scale.setScalar(this.scale);
    this.bar.root.position.y = 3.1;
    // the boss uses the big HUD bar instead
    this.bar.root.visible = !b.boss;
    this.root.add(this.body, this.bar.root);
    this.root.position.set(b.x, 0, -b.z);
  }

  update(b: Brute, dt: number, time: number): void {
    if (this.done) return;
    this.root.position.set(b.x, 0, -b.z);
    if (b.state === 'dead') {
      this.dying += dt;
      const t = Math.min(1, this.dying / (b.boss ? 0.9 : 0.45));
      this.body.scale.setScalar(this.scale * (1 - t * 0.6));
      this.body.position.y = -t * 1.2 * this.scale;
      this.body.rotation.x = t * 0.9;
      this.bar.root.visible = false;
      if (t >= 1) {
        this.root.visible = false;
        this.done = true;
      }
      return;
    }
    this.body.rotation.y = Math.atan2(-b.fx, b.fz);
    let lean = 0;
    let bob = 0;
    let shake = 0;
    const step = (b.boss ? 3.5 : 6) * (b.enraged ? 1.4 : 1);
    // leg swing on the GPU: sin(time * 11 * speed); the body bob runs at twice that (one per step)
    const walking = b.state === 'walk' || b.state === 'retreat';
    let swing = walking ? 0.75 : 0;
    let swingSpeed = (b.state === 'retreat' ? -step * 1.6 : step) / 11;
    if (walking) bob = Math.abs(Math.sin(time * step)) * 0.12 * this.scale;
    else if (b.state === 'windup') lean = -0.35 * (1 - Math.max(0, b.t) / b.windup);
    else if (b.state === 'recover') lean = 0.3 * Math.max(0, b.t / 0.85);
    else if (b.state === 'aim') {
      // rears back, pawing the ground
      lean = -0.3;
      shake = 0.05 * this.scale;
      swing = 0.35;
      swingSpeed = 1.6;
    } else if (b.state === 'charge') {
      lean = 0.45;
      swing = 1.1;
      swingSpeed = 2.4;
      bob = Math.abs(Math.sin(time * 26)) * 0.15 * this.scale;
    } else if (b.state === 'throw') lean = -0.45 * (1 - Math.max(0, b.t) / 0.55);
    else bob = Math.sin(time * 2) * 0.04;
    this.anim.value.set(0, swing, swingSpeed);
    this.body.rotation.x = lean;
    this.body.position.y = bob;
    this.body.position.x = shake ? Math.sin(time * 70) * shake : 0;
    const f = b.hitT > 0 ? Math.min(b.boss ? 0.1 : 0.28, b.hitT * 3) : 0;
    const rage = b.enraged ? 0.18 + Math.sin(time * 9) * 0.08 : 0;
    this.mat.emissive.setRGB(f + rage, f, f);
    if (!b.boss) this.bar.set(b.hp / b.maxHp);
  }

  dispose(): void {
    this.mat.dispose();
    this.bar.dispose();
  }
}

let hazardTex: THREE.CanvasTexture | null = null;

function hazardTexture(): THREE.CanvasTexture {
  if (hazardTex) return hazardTex;
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#ffc21a';
  ctx.fillRect(0, 0, 256, 128);
  ctx.fillStyle = '#1b1b22';
  for (let x = -128; x < 256; x += 32) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x + 16, 0);
    ctx.lineTo(x + 16 + 40, 128);
    ctx.lineTo(x + 40, 128);
    ctx.closePath();
    ctx.fill();
  }
  ctx.fillStyle = '#ff3b2f';
  ctx.fillRect(0, 48, 256, 32);
  ctx.fillStyle = '#ffffff';
  ctx.font = '900 26px Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('BOOM', 64, 65);
  ctx.fillText('BOOM', 192, 65);
  hazardTex = new THREE.CanvasTexture(c);
  hazardTex.colorSpace = THREE.SRGBColorSpace;
  return hazardTex;
}

const barrelGeo = new THREE.CylinderGeometry(BARREL_R * 0.95, BARREL_R, 0.95, 14);

export class BarrelView {
  readonly root = new THREE.Group();
  private readonly mat: THREE.MeshStandardMaterial;
  done = false;

  constructor(b: Barrel) {
    this.mat = new THREE.MeshStandardMaterial({ map: hazardTexture(), roughness: 0.42, metalness: 0.45 });
    const m = new THREE.Mesh(barrelGeo, this.mat);
    m.position.y = 0.475;
    m.castShadow = true;
    this.root.add(m);
    this.root.position.set(b.x, 0, -b.z);
  }

  update(b: Barrel, time: number): void {
    if (this.done) return;
    if (!b.alive) {
      this.root.visible = false;
      this.done = true;
      return;
    }
    const fusing = b.fuse >= 0;
    const f = b.hitT > 0 ? b.hitT * 6 : fusing ? 0.6 + Math.sin(time * 60) * 0.4 : 0;
    this.mat.emissive.setRGB(f, f * 0.4, 0);
    const shake = fusing ? 0.06 : b.hitT > 0 ? 0.03 : 0;
    this.root.position.x = b.x + (shake ? Math.sin(time * 90) * shake : 0);
    const s = 1 + (fusing ? 0.15 : 0);
    this.root.scale.set(s, s, s);
  }

  dispose(): void {
    this.mat.dispose();
  }
}

let soldierGeoCache: THREE.BufferGeometry | null = null;
let prisonerMat: THREE.MeshStandardMaterial | null = null;

export class CageView {
  readonly root = new THREE.Group();
  private readonly barsMat = new THREE.MeshStandardMaterial({ color: '#c7cede', roughness: 0.3, metalness: 0.85 });
  private readonly baseMat = new THREE.MeshStandardMaterial({ color: '#3a405c', roughness: 0.6, metalness: 0.3 });
  private readonly prisoners: THREE.Mesh[] = [];
  private readonly bar = new HealthBar(2.0);
  private readonly label: THREE.Mesh;
  private dying = 0;
  done = false;

  constructor(c: Cage) {
    soldierGeoCache ??= soldierGeometry();
    prisonerMat ??= createUnitMaterial();
    const w = CAGE_HW * 2;
    const d = CAGE_HD * 2;
    const base = new THREE.Mesh(new THREE.BoxGeometry(w + 0.2, 0.2, d + 0.2), this.baseMat);
    base.position.y = 0.1;
    base.receiveShadow = true;
    // roof, posts and bars share one material: merge them into a single mesh (one draw call)
    const parts: THREE.BufferGeometry[] = [];
    const place = (g: THREE.BufferGeometry, x: number, y: number, z: number) => {
      g.translate(x, y, z);
      g.deleteAttribute('uv');
      parts.push(g.index ? g.toNonIndexed() : g);
    };
    place(new THREE.BoxGeometry(w + 0.2, 0.16, d + 0.2), 0, 2.0, 0);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) place(new THREE.BoxGeometry(0.14, 1.85, 0.14), (sx * w) / 2, 1.05, (sz * d) / 2);
    for (let i = 1; i < 7; i++) {
      for (const sz of [-1, 1]) place(new THREE.CylinderGeometry(0.03, 0.03, 1.8, 5), -w / 2 + (i * w) / 7, 1.05, (sz * d) / 2);
    }
    for (let i = 1; i < 5; i++) {
      for (const sx of [-1, 1]) place(new THREE.CylinderGeometry(0.03, 0.03, 1.8, 5), (sx * w) / 2, 1.05, -d / 2 + (i * d) / 5);
    }
    const frameGeo = mergeGeometries(parts, false);
    for (const p of parts) p.dispose();
    const frame = new THREE.Mesh(frameGeo ?? new THREE.BufferGeometry(), this.barsMat);
    frame.castShadow = true;
    this.root.add(base, frame);
    const n = Math.min(6, Math.max(2, Math.round(c.value / 4)));
    for (let i = 0; i < n; i++) {
      const m = new THREE.Mesh(soldierGeoCache, prisonerMat);
      m.position.set(-w / 2 + 0.35 + (i % 3) * ((w - 0.7) / 2), 0.2, i < 3 ? 0.35 : -0.35);
      m.rotation.y = Math.PI;
      m.scale.setScalar(0.95);
      this.prisoners.push(m);
      this.root.add(m);
    }
    this.label = new THREE.Mesh(
      new THREE.PlaneGeometry(2.0, 1.0),
      new THREE.MeshBasicMaterial({
        map: labelTexture(`+${c.value}`, { bg: '#18b26b', fg: '#ffffff', border: '#d9ffe9' }),
        transparent: true,
      }),
    );
    this.label.position.set(0, 2.85, 0.2);
    this.label.rotation.x = -0.45;
    this.bar.root.position.set(0, 2.2, 0.9);
    this.root.add(this.label, this.bar.root);
    this.root.position.set(c.x, 0, -c.z);
  }

  update(c: Cage, dt: number, time: number): void {
    if (this.done) return;
    if (!c.alive) {
      this.dying += dt;
      const t = Math.min(1, this.dying / 0.25);
      this.root.scale.set(1 + t * 0.3, 1 - t * 0.9, 1 + t * 0.3);
      if (t >= 1) {
        this.root.visible = false;
        this.done = true;
      }
      return;
    }
    const f = c.hitT > 0 ? c.hitT * 6 : 0;
    this.barsMat.emissive.setRGB(f, f, f);
    this.prisoners.forEach((p, i) => {
      p.position.y = 0.2 + Math.abs(Math.sin(time * 5 + i * 1.3)) * 0.18;
      p.rotation.y = Math.PI + Math.sin(time * 3 + i) * 0.4;
    });
    this.bar.set(c.hp / c.maxHp);
    this.bar.root.visible = c.hp < c.maxHp;
    const pulse = 1 + Math.sin(time * 4) * 0.04;
    this.label.scale.set(pulse, pulse, 1);
  }

  dispose(): void {
    this.barsMat.dispose();
    this.baseMat.dispose();
    this.bar.dispose();
    const owned = new Set<THREE.BufferGeometry>();
    this.root.traverse((o) => {
      if (o instanceof THREE.Mesh && o.geometry !== soldierGeoCache && o.geometry !== barGeo) owned.add(o.geometry);
    });
    for (const g of owned) g.dispose();
    (this.label.material as THREE.Material).dispose();
  }
}

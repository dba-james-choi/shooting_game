import * as THREE from 'three';
import { CRATE_HD, CRATE_HW, CURB_W, LANE_HALF } from '../sim/constants';
import type { Crate, Gate, GateSide, Sim } from '../sim/sim';
import type { CrateKind } from '../sim/types';
import { BarrelView, BruteView, CageView } from './actors';
import { DynamicLabel, labelTexture, type LabelStyle } from './labels';

interface CrateStyle {
  side: string;
  label: (v: number) => string;
  style: LabelStyle;
}

export const CRATE_STYLES: Record<CrateKind, CrateStyle> = {
  soldier: { side: '#1d56c9', label: (v) => `+${v}`, style: { bg: '#2f7bff', fg: '#ffffff', border: '#d4e8ff' } },
  rate: { side: '#c98612', label: () => 'RAPID', style: { bg: '#ffab1f', fg: '#ffffff', border: '#fff1c4' } },
  power: { side: '#c4471a', label: () => 'POWER', style: { bg: '#ff6a2b', fg: '#ffffff', border: '#ffe0cc' } },
  multi: { side: '#7a31c4', label: () => 'MULTI', style: { bg: '#a64dff', fg: '#ffffff', border: '#efdcff' } },
};

export const GATE_COLORS = { add: '#2f8cff', mul: '#17c27a', neg: '#ff3b4f' };

/** Box with its faces regrouped: [sides (4 faces), top, front] = 3 draw calls instead of 6. */
function crateGeometry(): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(CRATE_HW * 2, 0.95, CRATE_HD * 2);
  const idx = g.getIndex()!.array;
  const face = (f: number) => Array.from(idx.slice(f * 6, f * 6 + 6));
  // BoxGeometry face order: +x, -x, +y (top), -y, +z (front), -z
  g.setIndex([...face(0), ...face(1), ...face(3), ...face(5), ...face(2), ...face(4)]);
  g.clearGroups();
  g.addGroup(0, 24, 0);
  g.addGroup(24, 6, 1);
  g.addGroup(30, 6, 2);
  return g;
}

const crateGeo = crateGeometry();
const barGeo = new THREE.PlaneGeometry(1, 0.12);
const barBgMat = new THREE.MeshBasicMaterial({ color: '#11162b', transparent: true, opacity: 0.75 });

class CrateView {
  readonly root = new THREE.Group();
  private readonly box: THREE.Mesh;
  private readonly sideMat: THREE.MeshStandardMaterial;
  private readonly topMat: THREE.MeshStandardMaterial;
  private readonly labelMat: THREE.MeshBasicMaterial;
  private readonly bar: THREE.Group;
  private readonly barFill: THREE.Mesh;
  private dying = 0;
  done = false;

  constructor(c: Crate) {
    const st = CRATE_STYLES[c.kind];
    this.sideMat = new THREE.MeshStandardMaterial({ color: st.side, transparent: true, roughness: 0.38, metalness: 0.15 });
    this.labelMat = new THREE.MeshBasicMaterial({ map: labelTexture(st.label(c.value), st.style), transparent: true });
    this.topMat = new THREE.MeshStandardMaterial({ color: st.style.bg, transparent: true, roughness: 0.38, metalness: 0.15 });
    // groups: sides, top, front (faces the camera)
    this.box = new THREE.Mesh(crateGeo, [this.sideMat, this.topMat, this.labelMat]);
    this.box.position.y = 0.475;
    this.box.castShadow = true;
    this.root.add(this.box);
    this.root.position.set(c.x, 0, -c.z);

    this.bar = new THREE.Group();
    const bg = new THREE.Mesh(barGeo, barBgMat);
    bg.scale.x = 1.1;
    this.barFill = new THREE.Mesh(barGeo, new THREE.MeshBasicMaterial({ color: '#7dff6a' }));
    this.barFill.position.z = 0.01;
    this.bar.add(bg, this.barFill);
    this.bar.position.set(0, 1.18, 0.2);
    this.bar.rotation.x = -0.5;
    this.bar.visible = false;
    this.root.add(this.bar);
  }

  update(c: Crate, dt: number): void {
    if (this.done) return;
    if (!c.alive) {
      this.dying += dt;
      const t = this.dying / 0.16;
      const s = 1 + t * 0.35;
      this.box.scale.set(s, s, s);
      this.sideMat.opacity = this.topMat.opacity = this.labelMat.opacity = Math.max(0, 1 - t);
      this.bar.visible = false;
      if (t >= 1) {
        this.root.visible = false;
        this.done = true;
      }
      return;
    }
    const punch = c.hitT > 0 ? 1 + c.hitT * 1.1 : 1;
    this.box.scale.set(punch, 1 / punch, punch);
    this.sideMat.emissive.setRGB(c.hitT * 6, c.hitT * 6, c.hitT * 6);
    this.topMat.emissive.setRGB(c.hitT * 6, c.hitT * 6, c.hitT * 6);
    const f = c.hp / c.maxHp;
    if (f < 0.999) {
      this.bar.visible = true;
      this.barFill.scale.x = Math.max(0.001, f);
      this.barFill.position.x = -(1 - f) / 2;
      (this.barFill.material as THREE.MeshBasicMaterial).color.set(f > 0.5 ? '#7dff6a' : f > 0.25 ? '#ffd23f' : '#ff5a4a');
    }
  }

  dispose(): void {
    this.sideMat.dispose();
    this.topMat.dispose();
    this.labelMat.dispose();
    (this.barFill.material as THREE.Material).dispose();
  }
}

const panelGeoCache = new Map<number, THREE.PlaneGeometry>();
const postGeo = new THREE.BoxGeometry(0.16, 2.75, 0.16);
const labelGeo = new THREE.PlaneGeometry(2.7, 1.35);

function gateText(s: GateSide): string {
  if (s.kind === 'mul') return `x${s.value}`;
  return s.value > 0 ? `+${s.value}` : `${s.value}`;
}

function gateColor(s: GateSide): string {
  if (s.kind === 'mul') return GATE_COLORS.mul;
  return s.value < 0 ? GATE_COLORS.neg : GATE_COLORS.add;
}

class GateSideView {
  readonly root = new THREE.Group();
  private readonly panelMat: THREE.MeshBasicMaterial;
  private readonly frameMat: THREE.MeshStandardMaterial;
  private readonly label = new DynamicLabel(256, 128);
  private readonly labelMesh: THREE.Mesh;
  private readonly topGeo: THREE.BoxGeometry;

  constructor(s: GateSide) {
    const w = s.x1 - s.x0;
    let pg = panelGeoCache.get(w);
    if (!pg) {
      pg = new THREE.PlaneGeometry(w - 0.3, 2.45);
      panelGeoCache.set(w, pg);
    }
    this.panelMat = new THREE.MeshBasicMaterial({
      transparent: true,
      opacity: 0.34,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const panel = new THREE.Mesh(pg, this.panelMat);
    panel.position.y = 1.3;
    this.frameMat = new THREE.MeshStandardMaterial({ transparent: true, roughness: 0.3, metalness: 0.35 });
    const p1 = new THREE.Mesh(postGeo, this.frameMat);
    p1.position.set(-w / 2 + 0.12, 1.375, 0);
    const p2 = new THREE.Mesh(postGeo, this.frameMat);
    p2.position.set(w / 2 - 0.12, 1.375, 0);
    this.topGeo = new THREE.BoxGeometry(w - 0.1, 0.2, 0.2);
    const top = new THREE.Mesh(this.topGeo, this.frameMat);
    top.position.y = 2.65;
    p1.castShadow = p2.castShadow = top.castShadow = true;
    this.labelMesh = new THREE.Mesh(
      labelGeo,
      new THREE.MeshBasicMaterial({ map: this.label.texture, transparent: true, depthWrite: false }),
    );
    this.labelMesh.position.set(0, 1.45, 0.06);
    this.labelMesh.renderOrder = 1;
    this.root.add(panel, p1, p2, top, this.labelMesh);
    this.root.position.x = (s.x0 + s.x1) / 2;
  }

  update(s: GateSide, fade: number, chosen: boolean, time: number): void {
    const color = gateColor(s);
    this.label.set(gateText(s), { bg: color, fg: '#ffffff', border: '#ffffff' });
    this.panelMat.color.set(color);
    this.frameMat.color.set(color).multiplyScalar(0.75);
    this.frameMat.emissive.set(color).multiplyScalar(0.9 + (s.hitT > 0 ? s.hitT * 8 : 0));
    const flash = s.hitT > 0 ? s.hitT * 4 : 0;
    this.panelMat.opacity = (0.3 + flash + Math.sin(time * 4) * 0.03) * fade;
    this.frameMat.opacity = fade;
    (this.labelMesh.material as THREE.MeshBasicMaterial).opacity = fade;
    const pop = chosen ? 1 + (1 - fade) * 0.5 : 1 + flash * 0.25;
    this.labelMesh.scale.set(pop, pop, 1);
  }

  dispose(): void {
    this.label.dispose();
    this.topGeo.dispose();
    this.panelMat.dispose();
    this.frameMat.dispose();
    (this.labelMesh.material as THREE.Material).dispose();
  }
}

class GateView {
  readonly root = new THREE.Group();
  private readonly sides: GateSideView[];
  private fade = 1;

  constructor(g: Gate) {
    this.sides = g.sides.map((s) => new GateSideView(s));
    for (const s of this.sides) this.root.add(s.root);
    this.root.position.z = -g.z;
  }

  update(g: Gate, dt: number, time: number): void {
    if (g.passed) this.fade = Math.max(0, this.fade - dt * 2.2);
    this.root.visible = this.fade > 0;
    if (!this.root.visible) return;
    this.sides.forEach((v, i) => v.update(g.sides[i], this.fade, g.chosen === i, time));
  }

  dispose(): void {
    for (const s of this.sides) s.dispose();
  }
}

/** Disposes every geometry, material and texture under a node (for objects that own them). */
export function disposeTree(root: THREE.Object3D): void {
  const mats = new Set<THREE.Material>();
  root.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    o.geometry.dispose();
    for (const m of Array.isArray(o.material) ? o.material : [o.material]) mats.add(m);
  });
  for (const m of mats) {
    const map = (m as THREE.MeshBasicMaterial).map;
    if (map) map.dispose();
    m.dispose();
  }
}

function finishTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  const sq = 16;
  for (let y = 0; y < 128; y += sq) {
    for (let x = 0; x < 1024; x += sq) {
      ctx.fillStyle = ((x + y) / sq) % 2 === 0 ? '#ffffff' : '#1b1f33';
      ctx.fillRect(x, y, sq, sq);
    }
  }
  ctx.fillStyle = '#ff3d6e';
  ctx.fillRect(250, 12, 524, 104);
  ctx.font = '900 84px "Arial Black", Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#ffffff';
  ctx.fillText('FINISH', 512, 68);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Crates, gates and the finish arch for the current level. */
export class PropsView {
  readonly group = new THREE.Group();
  private crates: CrateView[] = [];
  private gates: GateView[] = [];
  private brutes: BruteView[] = [];
  private barrels: BarrelView[] = [];
  private cages: CageView[] = [];
  private finish: THREE.Group | null = null;

  build(sim: Sim): void {
    this.clear();
    for (const c of sim.crates) {
      const v = new CrateView(c);
      this.crates.push(v);
      this.group.add(v.root);
    }
    for (const g of sim.gates) {
      const v = new GateView(g);
      this.gates.push(v);
      this.group.add(v.root);
    }
    for (const b of sim.brutes) {
      const v = new BruteView(b);
      this.brutes.push(v);
      this.group.add(v.root);
    }
    for (const b of sim.barrels) {
      const v = new BarrelView(b);
      this.barrels.push(v);
      this.group.add(v.root);
    }
    for (const c of sim.cages) {
      const v = new CageView(c);
      this.cages.push(v);
      this.group.add(v.root);
    }
    this.finish = this.buildFinish(sim.level.length);
    this.group.add(this.finish);
  }

  update(sim: Sim, dt: number, time: number): void {
    const near = sim.cz - 18;
    const far = sim.cz + 135;
    for (let i = 0; i < this.crates.length; i++) {
      const c = sim.crates[i];
      const v = this.crates[i];
      const inView = c.z > near && c.z < far;
      v.root.visible = inView && !v.done;
      if (inView) v.update(c, dt);
    }
    for (let i = 0; i < this.gates.length; i++) {
      const g = sim.gates[i];
      const v = this.gates[i];
      if (g.z < near || g.z > far) {
        v.root.visible = false;
        continue;
      }
      v.update(g, dt, time);
    }
    // royal guards appear mid-fight
    for (let i = this.brutes.length; i < sim.brutes.length; i++) {
      const v = new BruteView(sim.brutes[i]);
      this.brutes.push(v);
      this.group.add(v.root);
    }
    for (let i = 0; i < this.brutes.length; i++) {
      const b = sim.brutes[i];
      const v = this.brutes[i];
      const inView = b.z > near && b.z < far;
      v.root.visible = inView && !v.done;
      if (inView) v.update(b, dt, time);
    }
    for (let i = 0; i < this.barrels.length; i++) {
      const b = sim.barrels[i];
      const v = this.barrels[i];
      const inView = b.z > near && b.z < far;
      v.root.visible = inView && !v.done;
      if (inView) v.update(b, time);
    }
    for (let i = 0; i < this.cages.length; i++) {
      const c = sim.cages[i];
      const v = this.cages[i];
      const inView = c.z > near && c.z < far;
      v.root.visible = inView && !v.done;
      if (inView) v.update(c, dt, time);
    }
  }

  clear(): void {
    for (const c of this.crates) c.dispose();
    for (const g of this.gates) g.dispose();
    for (const b of this.brutes) b.dispose();
    for (const b of this.barrels) b.dispose();
    for (const c of this.cages) c.dispose();
    this.crates = [];
    this.gates = [];
    this.brutes = [];
    this.barrels = [];
    this.cages = [];
    if (this.finish) {
      disposeTree(this.finish);
      this.finish = null;
    }
    for (const child of [...this.group.children]) this.group.remove(child);
  }

  private buildFinish(z: number): THREE.Group {
    const g = new THREE.Group();
    const postMat = new THREE.MeshStandardMaterial({ color: '#ff3d6e', roughness: 0.4, metalness: 0.2 });
    const x = LANE_HALF + CURB_W / 2;
    for (const s of [-1, 1]) {
      const p = new THREE.Mesh(new THREE.BoxGeometry(0.7, 4.8, 0.7), postMat);
      p.position.set(s * x, 2.4, 0);
      p.castShadow = true;
      g.add(p);
    }
    const tex = finishTexture();
    const bannerW = (LANE_HALF + CURB_W) * 2 + 0.8;
    const banner = new THREE.Mesh(new THREE.BoxGeometry(bannerW, 1.2, 0.3), [
      postMat,
      postMat,
      postMat,
      postMat,
      new THREE.MeshBasicMaterial({ map: tex }),
      new THREE.MeshBasicMaterial({ map: tex }),
    ]);
    banner.position.y = 4.6;
    banner.castShadow = true;
    g.add(banner);
    const floorTex = tex.clone();
    floorTex.needsUpdate = true;
    const strip = new THREE.Mesh(
      new THREE.PlaneGeometry(LANE_HALF * 2, 1.4),
      new THREE.MeshBasicMaterial({ map: floorTex, transparent: true, opacity: 0.9 }),
    );
    strip.rotation.x = -Math.PI / 2;
    strip.position.y = 0.012;
    g.add(strip);
    g.position.z = -z;
    return g;
  }
}

import * as THREE from 'three';
import type { Hazard, Sim } from '../sim/sim';

const POOL = 8;
const WARN = new THREE.Color(3.2, 0.35, 0.25); // HDR red: glows through the bloom pass

function warnMaterial(opacity: number): THREE.MeshBasicMaterial {
  return new THREE.MeshBasicMaterial({
    color: WARN,
    transparent: true,
    opacity,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    toneMapped: false,
  });
}

/** Soft-edged stripe texture for charge lanes (arrows pointing along the lane). */
function laneTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 256;
  const x = c.getContext('2d')!;
  const g = x.createLinearGradient(0, 0, 64, 0);
  g.addColorStop(0, 'rgba(255,255,255,0)');
  g.addColorStop(0.12, 'rgba(255,255,255,0.9)');
  g.addColorStop(0.2, 'rgba(255,255,255,0.35)');
  g.addColorStop(0.8, 'rgba(255,255,255,0.35)');
  g.addColorStop(0.88, 'rgba(255,255,255,0.9)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = g;
  x.fillRect(0, 0, 64, 256);
  x.fillStyle = 'rgba(255,255,255,0.8)';
  for (let y = 16; y < 256; y += 64) {
    x.beginPath();
    x.moveTo(14, y);
    x.lineTo(32, y + 26);
    x.lineTo(50, y);
    x.lineTo(50, y + 12);
    x.lineTo(32, y + 38);
    x.lineTo(14, y + 12);
    x.closePath();
    x.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapT = THREE.RepeatWrapping;
  return t;
}

/**
 * Telegraphs for boss attacks: glowing charge lanes, landing rings that fill up as a bomb falls,
 * and the bombs themselves flying in an arc.
 */
export class HazardView {
  readonly group = new THREE.Group();
  private readonly lanes: THREE.Mesh[] = [];
  private readonly rings: THREE.Mesh[] = [];
  private readonly fills: THREE.Mesh[] = [];
  private readonly bombs: THREE.Mesh[] = [];
  /** Light columns over bomb targets: visible even when the squad covers the ground ring. */
  private readonly beams: THREE.Mesh[] = [];
  private readonly laneTex = laneTexture();

  constructor() {
    const laneGeo = new THREE.PlaneGeometry(1, 1);
    laneGeo.rotateX(-Math.PI / 2);
    const ringGeo = new THREE.RingGeometry(0.86, 1, 48);
    ringGeo.rotateX(-Math.PI / 2);
    const fillGeo = new THREE.CircleGeometry(1, 40);
    fillGeo.rotateX(-Math.PI / 2);
    const bombGeo = new THREE.SphereGeometry(0.32, 14, 10);
    const beamGeo = new THREE.CylinderGeometry(1, 1, 1, 24, 1, true);
    beamGeo.translate(0, 0.5, 0);
    const bombMat = new THREE.MeshStandardMaterial({ color: '#1d1f26', roughness: 0.35, metalness: 0.6, emissive: '#ff7a1a', emissiveIntensity: 0.6 });
    for (let i = 0; i < POOL; i++) {
      const laneMat = warnMaterial(0.5);
      // each lane scrolls its own copy (same image)
      laneMat.map = this.laneTex.clone();
      laneMat.map.needsUpdate = true;
      const lane = new THREE.Mesh(laneGeo, laneMat);
      const ring = new THREE.Mesh(ringGeo, warnMaterial(0.85));
      const fill = new THREE.Mesh(fillGeo, warnMaterial(0.3));
      const bomb = new THREE.Mesh(bombGeo, bombMat);
      bomb.castShadow = true;
      const beamMat = warnMaterial(0.2);
      beamMat.side = THREE.DoubleSide;
      const beam = new THREE.Mesh(beamGeo, beamMat);
      this.beams.push(beam);
      for (const m of [lane, ring, fill, beam]) m.renderOrder = 2;
      for (const m of [lane, ring, fill, bomb, beam]) {
        m.visible = false;
        m.frustumCulled = false;
        this.group.add(m);
      }
      this.lanes.push(lane);
      this.rings.push(ring);
      this.fills.push(fill);
      this.bombs.push(bomb);
    }
  }

  update(sim: Sim, time: number): void {
    let li = 0;
    let bi = 0;
    for (const h of sim.hazards) {
      if (h.kind === 'line' && li < POOL) this.drawLane(this.lanes[li++], h, time);
      else if (h.kind === 'bomb' && bi < POOL) this.drawBomb(bi++, h, time);
    }
    for (let i = li; i < POOL; i++) this.lanes[i].visible = false;
    for (let i = bi; i < POOL; i++) {
      this.rings[i].visible = this.fills[i].visible = this.bombs[i].visible = this.beams[i].visible = false;
    }
  }

  private drawLane(m: THREE.Mesh, h: Hazard, time: number): void {
    const dx = h.x2 - h.x;
    const dz = h.z2 - h.z;
    const len = Math.hypot(dx, dz);
    m.visible = true;
    m.position.set((h.x + h.x2) / 2, 0.03, -(h.z + h.z2) / 2);
    m.rotation.y = Math.atan2(dx, dz);
    m.scale.set(h.r * 2, 1, len);
    const k = h.total > 0 ? 1 - h.t / h.total : 1;
    const mat = m.material as THREE.MeshBasicMaterial;
    mat.opacity = 0.25 + k * 0.45 + Math.sin(time * 22) * 0.08 * k;
    const tex = mat.map as THREE.Texture;
    tex.repeat.set(1, len / (h.r * 4));
    tex.offset.y = -time * 1.8;
  }

  private drawBomb(i: number, h: Hazard, time: number): void {
    const ring = this.rings[i];
    const fill = this.fills[i];
    const bomb = this.bombs[i];
    const beam = this.beams[i];
    const k = h.total > 0 ? Math.min(1, 1 - h.t / h.total) : 1;
    ring.visible = fill.visible = bomb.visible = beam.visible = true;
    beam.position.set(h.x, 0, -h.z);
    beam.scale.set(h.r, 1.2 + k * 1.6, h.r);
    (beam.material as THREE.MeshBasicMaterial).opacity = 0.08 + k * 0.22 + Math.sin(time * 18) * 0.04;
    ring.position.set(h.x, 0.035, -h.z);
    ring.scale.setScalar(h.r);
    (ring.material as THREE.MeshBasicMaterial).opacity = 0.6 + Math.sin(time * 18) * 0.25;
    fill.position.set(h.x, 0.03, -h.z);
    fill.scale.setScalar(Math.max(0.05, h.r * k));
    // arc from the bomber's hand to the target
    const x = h.ox + (h.x - h.ox) * k;
    const z = h.oz + (h.z - h.oz) * k;
    const y = 3.2 * (1 - k) + 9 * k * (1 - k) + 0.3;
    bomb.position.set(x, y, -z);
    bomb.rotation.set(time * 7, time * 5, 0);
  }

  clear(): void {
    for (const m of [...this.lanes, ...this.rings, ...this.fills, ...this.bombs, ...this.beams]) m.visible = false;
  }
}

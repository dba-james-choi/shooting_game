import * as THREE from 'three';
import { clamp, damp, lerp } from '../core/math';
import { LANE_HALF } from '../sim/constants';
import type { Sim } from '../sim/sim';
import type { SimEvent } from '../sim/types';
import { EnemiesView } from './enemies';
import { HazardView } from './hazards';
import { Environment } from './environment';
import { SwimmingCats } from './cats';
import { Particles } from './particles';
import { PostFX } from './post';
import { CRATE_STYLES, PropsView } from './props';
import { unitClock } from './unitMaterial';
import { UnitsView } from './units';

const C_BLUE = new THREE.Color('#5aa2ff');
const C_WHITE = new THREE.Color('#ffffff');
const C_SPARK = new THREE.Color('#ffd27a');
const C_FIRE = new THREE.Color('#ff9a2e');
const C_SMOKE = new THREE.Color('#a8a3b8');
const C_PUFF = new THREE.Color('#f4f1ff');
const C_DUST = new THREE.Color('#d9c7a1');
const C_GREEN = new THREE.Color('#5dff9d');
const C_STEEL = new THREE.Color('#b9c2d4');
const C_BRUTE = new THREE.Color('#8c1d3c');
const KIND_COLORS = [new THREE.Color('#e0303f'), new THREE.Color('#8e98ab'), new THREE.Color('#ff7a1f')];

export interface ScreenPoint {
  x: number;
  y: number;
  visible: boolean;
}

/** Owns the three.js scene and turns simulation state into pixels. */
export class GameRenderer {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(50, 1, 0.3, 1200);
  readonly env: Environment;
  readonly units: UnitsView;
  readonly enemies: EnemiesView;
  readonly props = new PropsView();
  readonly hazards = new HazardView();
  readonly cats = new SwimmingCats();
  readonly sparks = new Particles(2500, true, 0.25, 1.7);
  readonly debris = new Particles(4000, false, 0.55, 1);
  private readonly post: PostFX;
  /** Warm flicker in front of the squad while it shoots. */
  private readonly muzzleLight = new THREE.PointLight('#ffb054', 0, 11, 1.6);
  /** Short flash for barrel explosions and boss deaths. */
  private readonly blastLight = new THREE.PointLight('#ff8a3a', 0, 26, 1.4);
  private blastT = 0;

  private camX = 0;
  private camZ = 0;
  private shakeT = 0;
  private shakeAmp = 0;
  private camH = 16;
  private camB = 12;
  private lookAhead = 11;
  private width = 1;
  private height = 1;
  private readonly tmpV = new THREE.Vector3();
  private readonly color = new THREE.Color();
  pixelRatio = 1;
  /** 2 = high, 1 = medium, 0 = low (fewer pixels, cheaper shadows). */
  quality = 2;

  constructor(canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    // Neutral keeps the art palette's hues below ~0.8 and only rolls off highlights (bloom sources)
    this.renderer.toneMapping = THREE.NeutralToneMapping;
    this.renderer.toneMappingExposure = 0.95;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.env = new Environment(this.scene, this.renderer);
    this.units = new UnitsView(this.scene);
    this.enemies = new EnemiesView(this.scene);
    this.scene.add(this.props.group, this.hazards.group, this.cats.group, this.sparks.points, this.debris.points, this.muzzleLight, this.blastLight);
    this.post = new PostFX(this.renderer, this.scene, this.camera, 4);
    this.setQuality(this.quality);
  }

  setSim(sim: Sim): void {
    this.env.build(sim.level.length);
    this.props.build(sim);
    this.hazards.clear();
    this.cats.reset(sim.cz);
    this.sparks.clear();
    this.debris.clear();
    this.camX = sim.cx;
    this.camZ = sim.cz;
  }

  resize(): void {
    const w = Math.max(1, window.innerWidth);
    const h = Math.max(1, window.innerHeight);
    this.width = w;
    this.height = h;
    const maxRatio = this.quality === 2 ? 2 : this.quality === 1 ? 1.5 : 1;
    this.pixelRatio = Math.min(window.devicePixelRatio || 1, maxRatio);
    this.renderer.setPixelRatio(this.pixelRatio);
    this.renderer.setSize(w, h, false);
    this.post.setSize(w, h, this.pixelRatio);
    const aspect = w / h;
    this.camera.aspect = aspect;
    // Portrait: high, steep camera that shows the whole lane. Landscape: lower, more cinematic.
    const t = clamp((aspect - 0.6) / 0.8, 0, 1);
    this.camera.fov = lerp(60, 46, t);
    this.camera.updateProjectionMatrix();
    const tanHalf = Math.tan((this.camera.fov * Math.PI) / 360);
    let camH = lerp(16.5, 10.5, t);
    let camB = lerp(12, 12.5, t);
    // make sure the full lane (plus curbs) fits horizontally at the squad's depth
    const visibleHalf = Math.hypot(camH, camB) * tanHalf * aspect;
    const needHalf = LANE_HALF + 1.1;
    if (visibleHalf < needHalf) {
      const k = needHalf / visibleHalf;
      camH *= k;
      camB *= k;
    }
    this.camH = camH;
    this.camB = camB;
    // put the squad at ~77% of the screen height
    const squadNdc = (0.77 - 0.5) * 2;
    const delta = Math.atan(squadNdc * tanHalf);
    const centerAngle = Math.atan2(camH, camB) - delta;
    this.lookAhead = camH / Math.tan(centerAngle) - camB;
    this.sparks.setViewport(h * this.pixelRatio, this.camera.fov);
    this.debris.setViewport(h * this.pixelRatio, this.camera.fov);
  }

  setQuality(q: number): void {
    if (!Number.isFinite(q)) return;
    this.quality = Math.max(0, Math.min(2, Math.round(q)));
    const size = this.quality === 2 ? 2048 : 1024;
    const shadow = this.env.sun.shadow;
    if (shadow.mapSize.x !== size) {
      shadow.mapSize.set(size, size);
      shadow.map?.dispose();
      shadow.map = null;
    }
    this.enemies.setQuality(this.quality);
    this.units.setQuality(this.quality);
    this.cats.setQuality(this.quality);
    // high: MSAA x4 + bloom; medium: bloom without MSAA; low: direct render, no post-processing
    this.post.setSamples(this.quality === 2 ? 4 : 0);
    this.resize();
  }

  shake(amount: number): void {
    this.shakeAmp = Math.max(this.shakeAmp, amount);
    this.shakeT = 0.35;
  }

  /** Processes sim events into visual effects. */
  handleEvents(events: readonly SimEvent[]): void {
    for (const e of events) {
      switch (e.type) {
        case 'crateBreak': {
          const st = CRATE_STYLES[e.tag as keyof typeof CRATE_STYLES] ?? CRATE_STYLES.soldier;
          this.burst(e.x, 0.6, e.z, this.color.set(st.style.bg), 18, 4.5, 0.22);
          this.burst(e.x, 0.7, e.z, C_SPARK, 10, 6, 0.12, true);
          break;
        }
        case 'gatePass':
          this.burst(e.x, 1.2, e.z, e.value >= 0 ? C_BLUE : this.color.set('#ff4d5e'), 30, 6, 0.2);
          break;
        case 'soldierDie':
          this.burst(e.x, 0.5, e.z, C_BLUE, 8, 3.5, 0.16);
          break;
        case 'join':
          this.burst(e.x, 0.8, e.z, C_WHITE, 8, 3, 0.18, true);
          break;
        case 'explode':
          this.explosion(e.x, e.z, e.value);
          this.flash(e.x, e.z, 1);
          break;
        case 'bruteSmash':
          this.ring(e.x, e.z, C_DUST, 26, 6, 0.32);
          this.shake(0.35);
          break;
        case 'bossDie':
          this.explosion(e.x, e.z, 6);
          this.flash(e.x, e.z, 1.6);
          break;
        case 'bombHit':
          this.explosion(e.x, e.z, e.value);
          this.flash(e.x, e.z, 0.8);
          break;
        case 'bossCharge':
          this.ring(e.x, e.z, C_DUST, 22, 5, 0.3);
          this.shake(0.2);
          break;
        case 'guardSummon':
          this.ring(e.x, e.z, this.color.set('#ffd98a'), 36, 9, 0.35, true);
          this.burst(e.x, 1.5, e.z, this.color.set('#ff5ce1'), 30, 7, 0.22, true);
          break;
        case 'bossEnrage':
          this.ring(e.x, e.z, this.color.set('#ff3b2f'), 40, 10, 0.4, true);
          this.shake(0.4);
          break;
        case 'bruteDie':
          this.burst(e.x, 1.2, e.z, C_BRUTE, 40, 7, 0.3);
          this.burst(e.x, 1.4, e.z, C_SPARK, 16, 8, 0.16, true);
          this.shake(0.45);
          break;
        case 'revive':
          this.ring(e.x, e.z, C_BLUE, 48, 16, 0.5, true);
          this.ring(e.x, e.z, C_WHITE, 32, 10, 0.35, true);
          this.burst(e.x, 1.0, e.z, C_BLUE, 40, 9, 0.25, true);
          break;
        case 'cageBreak':
          this.burst(e.x, 1.0, e.z, C_STEEL, 24, 6, 0.18);
          this.burst(e.x, 1.4, e.z, C_GREEN, 20, 5, 0.2, true);
          break;
        default:
          break;
      }
    }
  }

  private flash(x: number, z: number, k: number): void {
    this.blastLight.position.set(x, 2.2, -z);
    this.blastT = 0.35 * k;
    this.blastLight.userData.k = k;
  }

  /** Death debris, impact puffs and muzzle flashes from the sim's high-frequency counters. */
  consumeBuffers(sim: Sim): void {
    const shots = sim.shotsFired;
    this.muzzleLight.intensity = shots > 0 && sim.count > 0 ? (5 + Math.random() * 5) * Math.min(1, 0.35 + shots / 6) : this.muzzleLight.intensity * 0.5;
    this.muzzleLight.position.set(sim.cx, 1.1, -(sim.cz + 1.6 + Math.sqrt(sim.count) * 0.12));
    const flashes = Math.min(sim.shotsFired, 8);
    for (let k = 0; k < flashes && sim.count > 0; k++) {
      const i = Math.floor(Math.random() * sim.count);
      this.sparks.spawn(sim.sx[i] + 0.13, 0.56, -(sim.sz[i] + 0.6), 0, 0.3, -1.5, 0.06, 0.3, C_SPARK, 0, 0, 0.6);
    }
    const n = sim.deathCount;
    if (n > 0) {
      const stride = Math.max(1, n / 160);
      for (let f = 0; f < n; f += stride) {
        const i = Math.floor(f);
        const x = sim.deathBuf[i * 3];
        const z = sim.deathBuf[i * 3 + 1];
        const c = KIND_COLORS[sim.deathBuf[i * 3 + 2] | 0] ?? KIND_COLORS[0];
        for (let k = 0; k < 3; k++) {
          const a = Math.random() * Math.PI * 2;
          const sp = 1.5 + Math.random() * 2.5;
          this.debris.spawn(x, 0.4, -z, Math.cos(a) * sp, 2 + Math.random() * 3, Math.sin(a) * sp, 0.45 + Math.random() * 0.3, 0.13 + Math.random() * 0.08, c, 14, 1);
        }
        if (Math.random() < 0.35) {
          this.debris.spawn(x, 0.5, -z, 0, 0.8, 0, 0.5, 0.45, C_PUFF, 0, 2, 1.6);
        }
      }
    }
    const h = sim.hitCount;
    if (h > 0) {
      const stride = Math.max(1, h / 70);
      for (let f = 0; f < h; f += stride) {
        const i = Math.floor(f);
        const x = sim.hitBuf[i * 2];
        const z = sim.hitBuf[i * 2 + 1];
        this.sparks.spawn(x, 0.55, -z + 0.25, (Math.random() - 0.5) * 2, 1 + Math.random() * 2, 1 + Math.random() * 2, 0.15, 0.16, C_SPARK, 2, 4);
        if (Math.random() < 0.25) this.debris.spawn(x, 0.6, -z + 0.3, 0, 0.6, 0.4, 0.35, 0.32, C_PUFF, 0, 3, 1.2);
      }
    }
  }

  private explosion(x: number, z: number, r: number): void {
    this.sparks.spawn(x, 1, -z, 0, 0, 0, 0.18, r * 1.4, C_WHITE, 0, 0, 0.5);
    for (let i = 0; i < 46; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = 3 + Math.random() * 9;
      this.sparks.spawn(x, 0.6, -z, Math.cos(a) * sp, 3 + Math.random() * 7, Math.sin(a) * sp, 0.4 + Math.random() * 0.4, 0.35 + Math.random() * 0.3, Math.random() < 0.5 ? C_FIRE : C_SPARK, 6, 2.5);
    }
    for (let i = 0; i < 10; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = 1.5 + Math.random() * 2.5;
      this.debris.spawn(x + Math.cos(a) * 0.8, 0.8, -z + Math.sin(a) * 0.8, Math.cos(a) * sp, 1.5 + Math.random() * 2, Math.sin(a) * sp, 0.6 + Math.random() * 0.4, 0.6, C_SMOKE, -0.5, 2, 1.4);
    }
    this.ring(x, z, C_FIRE, 30, r * 2.2, 0.3, true);
    this.shake(0.55);
  }

  private ring(x: number, z: number, color: THREE.Color, n: number, speed: number, size: number, additive = false): void {
    const sys = additive ? this.sparks : this.debris;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      sys.spawn(x, 0.25, -z, Math.cos(a) * speed, 0.6, Math.sin(a) * speed, 0.45, size, color, 0, 3.5, 1);
    }
  }

  burst(
    x: number,
    y: number,
    z: number,
    color: THREE.Color,
    n: number,
    speed: number,
    size: number,
    additive = false,
  ): void {
    const sys = additive ? this.sparks : this.debris;
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const up = Math.random();
      const sp = speed * (0.35 + Math.random() * 0.65);
      sys.spawn(
        x,
        y,
        -z,
        Math.cos(a) * sp * (1 - up * 0.5),
        up * speed * 1.1 + 1,
        Math.sin(a) * sp * (1 - up * 0.5),
        0.35 + Math.random() * 0.45,
        size * (0.7 + Math.random() * 0.6),
        color,
        additive ? 4 : 14,
        additive ? 3 : 1.2,
        additive ? -0.5 : 0,
      );
    }
  }

  frame(sim: Sim, dt: number, time: number): void {
    unitClock.value = time;
    if (this.blastT > 0) {
      this.blastT = Math.max(0, this.blastT - dt);
      const k = (this.blastLight.userData.k as number) ?? 1;
      this.blastLight.intensity = (this.blastT / (0.35 * k)) ** 2 * 90 * k;
    } else this.blastLight.intensity = 0;
    this.props.update(sim, dt, time);
    this.hazards.update(sim, time);
    this.cats.update(sim.cz, time, dt);
    this.units.update(sim, time);
    this.enemies.update(sim, time);
    this.sparks.update(dt);
    this.debris.update(dt);

    // camera follows the squad
    this.camX = damp(this.camX, sim.cx * 0.45, 6, dt);
    this.camZ = damp(this.camZ, sim.cz, 8, dt);
    const lookZ = this.camZ + this.lookAhead;
    let sx = 0;
    let sy = 0;
    if (this.shakeT > 0) {
      this.shakeT -= dt;
      const k = Math.max(0, this.shakeT / 0.35) * this.shakeAmp;
      sx = (Math.random() - 0.5) * k;
      sy = (Math.random() - 0.5) * k;
      if (this.shakeT <= 0) this.shakeAmp = 0;
    }
    this.camera.position.set(this.camX + sx, this.camH + sy, -(this.camZ - this.camB));
    this.camera.lookAt(this.camX * 0.8 + sx * 0.5, 0, -lookZ);
    this.env.update(this.camera, sim.cz, time);
    if (this.quality > 0 && this.post.supported) this.post.render(dt);
    else this.renderer.render(this.scene, this.camera);
  }

  /** World (sim coords x, height y, sim z) -> CSS pixels. */
  project(x: number, y: number, z: number): ScreenPoint {
    const v = this.tmpV.set(x, y, -z).project(this.camera);
    return {
      x: (v.x * 0.5 + 0.5) * this.width,
      y: (-v.y * 0.5 + 0.5) * this.height,
      visible: v.z < 1 && v.z > -1,
    };
  }

  /** Apparent lane width in CSS pixels at the squad's depth (for drag sensitivity). */
  lanePixelWidth(sim: Sim): number {
    const a = this.project(-LANE_HALF, 0, sim.cz);
    const b = this.project(LANE_HALF, 0, sim.cz);
    return Math.max(50, Math.abs(b.x - a.x));
  }
}

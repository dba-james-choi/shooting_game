import * as THREE from 'three';
import { clamp, damp, lerp } from '../core/math';
import { LANE_HALF } from '../sim/constants';
import type { Sim } from '../sim/sim';
import type { SimEvent } from '../sim/types';
import { Environment } from './environment';
import { Particles } from './particles';
import { CRATE_STYLES, PropsView } from './props';
import { UnitsView } from './units';

const C_BLUE = new THREE.Color('#5aa2ff');
const C_WHITE = new THREE.Color('#ffffff');
const C_SPARK = new THREE.Color('#ffd27a');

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
  readonly props = new PropsView();
  readonly sparks = new Particles(2500, true, 0.25);
  readonly debris = new Particles(4000, false, 0.55);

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

  constructor(canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.env = new Environment(this.scene);
    this.units = new UnitsView(this.scene);
    this.scene.add(this.props.group, this.sparks.points, this.debris.points);
    this.resize();
  }

  setSim(sim: Sim): void {
    this.env.build(sim.level.length);
    this.props.build(sim);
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
    this.pixelRatio = Math.min(window.devicePixelRatio || 1, 2);
    this.renderer.setPixelRatio(this.pixelRatio);
    this.renderer.setSize(w, h, false);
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
        default:
          break;
      }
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
    this.props.update(sim, dt, time);
    this.units.update(sim, time);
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
    this.renderer.render(this.scene, this.camera);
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

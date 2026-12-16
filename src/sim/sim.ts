import { approach, clamp } from '../core/math';
import { Rng } from '../core/rng';
import {
  BULLET_BUDGET,
  BULLET_R,
  BULLET_RANGE,
  BULLET_SPEED,
  CRATE_HD,
  CRATE_HW,
  GATE_HD,
  LANE_HALF,
  LATERAL_SPEED,
  MAX_BULLETS,
  MAX_SOLDIERS,
  SOLDIER_R,
  SQUAD_SPEED,
} from './constants';
import { formationShape, UNIT_OFFSETS, type FormationShape } from './formation';
import { pushOutOfBox, segAabb } from './geom';
import type {
  CrateKind,
  GateKind,
  GateSideDef,
  LevelDef,
  SimConfig,
  SimEvent,
  SimEventType,
  SimInput,
} from './types';

export interface Crate {
  id: number;
  kind: CrateKind;
  value: number;
  x: number;
  z: number;
  hp: number;
  maxHp: number;
  alive: boolean;
  /** Seconds left of the hit flash. */
  hitT: number;
}

export interface GateSide {
  kind: GateKind;
  value: number;
  perHit: number;
  progress: number;
  x0: number;
  x1: number;
  hitT: number;
}

export interface Gate {
  id: number;
  z: number;
  sides: [GateSide, GateSide];
  passed: boolean;
  /** Index of the side the squad went through (-1 = not yet). */
  chosen: number;
}

export type SimState = 'running' | 'won' | 'lost';

const tmp2 = new Float64Array(2);

function makeSide(def: GateSideDef, x0: number, x1: number): GateSide {
  return { kind: def.kind, value: def.value, perHit: def.perHit, progress: 0, x0, x1, hitT: 0 };
}

/**
 * Pure game simulation (no rendering, no DOM). Deterministic for a given level, config,
 * seed and input sequence, so it can be unit-tested and driven headlessly by a bot.
 */
export class Sim {
  readonly level: LevelDef;
  readonly rng: Rng;
  time = 0;
  state: SimState = 'running';

  // ---- squad ----
  cx = 0;
  cz = 0;
  speed = 0;
  halted = false;
  fireRate: number;
  damage: number;
  multishot = 1;
  readonly shape: FormationShape = formationShape(1);

  count = 0;
  readonly sx = new Float32Array(MAX_SOLDIERS);
  readonly sz = new Float32Array(MAX_SOLDIERS);
  readonly sCool = new Float32Array(MAX_SOLDIERS);
  /** Seconds since the soldier joined (drives spawn animation / catch-up speed). */
  readonly sAge = new Float32Array(MAX_SOLDIERS);

  // ---- bullets ----
  bCount = 0;
  readonly bx = new Float32Array(MAX_BULLETS);
  readonly bz = new Float32Array(MAX_BULLETS);
  readonly bvx = new Float32Array(MAX_BULLETS);
  readonly bvz = new Float32Array(MAX_BULLETS);
  readonly bdmg = new Float32Array(MAX_BULLETS);
  readonly brange = new Float32Array(MAX_BULLETS);

  // ---- props ----
  readonly crates: Crate[] = [];
  readonly gates: Gate[] = [];

  /** Discrete events since the last drain (consumed by renderer / audio). */
  readonly events: SimEvent[] = [];
  /** Bullets fired / props hit since last drain (for audio throttling). */
  shotsFired = 0;
  propHits = 0;

  /** Soldiers that did not fit in MAX_SOLDIERS. */
  overflow = 0;
  readonly stats = { cratesBroken: 0, maxSoldiers: 0, soldiersLost: 0, gatesPassed: 0 };

  private readonly nearCrates: Crate[] = [];
  private readonly nearGates: Gate[] = [];
  private lastCx = 0;

  constructor(level: LevelDef, cfg: SimConfig, seed = 1) {
    this.level = level;
    this.rng = new Rng(seed ^ (level.index * 2654435761));
    this.fireRate = cfg.fireRate;
    this.damage = cfg.damage;
    level.crates.forEach((c, i) =>
      this.crates.push({
        id: i,
        kind: c.kind,
        value: c.value,
        x: c.x,
        z: c.z,
        hp: c.hp,
        maxHp: c.hp,
        alive: true,
        hitT: 0,
      }),
    );
    level.gates.forEach((g, i) =>
      this.gates.push({
        id: i,
        z: g.z,
        sides: [makeSide(g.left, -LANE_HALF, 0), makeSide(g.right, 0, LANE_HALF)],
        passed: false,
        chosen: -1,
      }),
    );
    this.addSoldiers(Math.max(1, cfg.startSoldiers), 0, 0, true);
  }

  /** Largest |cx| the squad center may take given the current formation width. */
  maxCx(): number {
    return Math.max(0, LANE_HALF - this.shape.halfWidth - 0.2);
  }

  get progress(): number {
    return clamp(this.cz / this.level.length, 0, 1);
  }

  step(dt: number, input: SimInput): void {
    this.time += dt;
    if (this.state !== 'running') {
      // Victory lap / idle: keep the crowd animating.
      this.speed = this.state === 'won' ? SQUAD_SPEED * 0.6 : 0;
      this.cz += this.speed * dt;
      formationShape(this.count, this.shape);
      this.updateSoldiers(dt, 0);
      this.updateBullets(dt);
      return;
    }
    this.updateSquad(dt, input);
    this.updateSoldiers(dt, (this.cx - this.lastCx) / dt);
    this.fire(dt);
    this.updateBullets(dt);
    this.updateProps(dt);
    this.updateGates();
    this.checkEnd();
  }

  // ------------------------------------------------------------------ squad

  private updateSquad(dt: number, input: SimInput): void {
    formationShape(this.count, this.shape);
    this.lastCx = this.cx;
    const maxX = this.maxCx();
    const tx = clamp(input.targetX, -maxX, maxX);
    this.cx = approach(this.cx, tx, LATERAL_SPEED * dt);
    this.cx = clamp(this.cx, -maxX, maxX);

    this.halted = this.hasThreat();
    const want = this.halted ? 0 : SQUAD_SPEED;
    this.speed = approach(this.speed, want, (this.halted ? 16 : 7) * dt);
    this.cz = Math.min(this.cz + this.speed * dt, this.level.length + 2);
  }

  /** Whether something ahead should make the squad stop and hold the line. */
  protected hasThreat(): boolean {
    return false;
  }

  private updateSoldiers(dt: number, squadVx: number): void {
    const { kx, kz } = this.shape;
    const fwd = this.speed;
    const lim = LANE_HALF - SOLDIER_R;
    for (let i = 0; i < this.count; i++) {
      const tx = this.cx + UNIT_OFFSETS[i * 2] * kx;
      const tz = this.cz + UNIT_OFFSETS[i * 2 + 1] * kz;
      // feed-forward with the squad's own motion, then correct towards the slot
      let x = this.sx[i] + squadVx * dt;
      let z = this.sz[i] + fwd * dt;
      const dx = tx - x;
      const dz = tz - z;
      const d = Math.hypot(dx, dz);
      if (d > 1e-4) {
        const maxSp = this.sAge[i] < 3 ? 12 : 8;
        const step = Math.min(Math.min(d * 9, maxSp) * dt, d);
        x += (dx / d) * step;
        z += (dz / d) * step;
      }
      // crates are solid
      for (let k = 0; k < this.nearCrates.length; k++) {
        const c = this.nearCrates[k];
        if (!c.alive || Math.abs(c.z - z) > 1.2) continue;
        if (pushOutOfBox(x, z, SOLDIER_R, c.x, c.z, CRATE_HW, CRATE_HD, tmp2)) {
          x = tmp2[0];
          z = tmp2[1];
        }
      }
      this.sx[i] = clamp(x, -lim, lim);
      this.sz[i] = z;
      this.sAge[i] += dt;
    }
  }

  addSoldiers(n: number, x: number, z: number, instant: boolean): number {
    let added = 0;
    const target = Math.min(MAX_SOLDIERS, this.count + n);
    formationShape(target, this.shape);
    for (let k = 0; k < n; k++) {
      if (this.count >= MAX_SOLDIERS) {
        this.overflow += n - k;
        break;
      }
      const i = this.count++;
      if (instant) {
        this.sx[i] = this.cx + UNIT_OFFSETS[i * 2] * this.shape.kx;
        this.sz[i] = this.cz + UNIT_OFFSETS[i * 2 + 1] * this.shape.kz;
        this.sAge[i] = 10;
      } else {
        const a = this.rng.next() * Math.PI * 2;
        const r = this.rng.next() * 0.7;
        this.sx[i] = clamp(x + Math.cos(a) * r, -LANE_HALF + SOLDIER_R, LANE_HALF - SOLDIER_R);
        this.sz[i] = z + Math.sin(a) * r;
        this.sAge[i] = 0;
      }
      this.sCool[i] = this.rng.next() / this.fireRate;
      added++;
    }
    if (this.count > this.stats.maxSoldiers) this.stats.maxSoldiers = this.count;
    return added;
  }

  /** Removes soldier i (swap-remove keeps arrays dense; formation re-packs itself). */
  killSoldier(i: number): void {
    this.emit('soldierDie', this.sx[i], this.sz[i], 1, -1, '');
    this.stats.soldiersLost++;
    const last = --this.count;
    if (i !== last) {
      this.sx[i] = this.sx[last];
      this.sz[i] = this.sz[last];
      this.sCool[i] = this.sCool[last];
      this.sAge[i] = this.sAge[last];
    }
  }

  removeSoldiers(n: number): void {
    for (let k = 0; k < n && this.count > 0; k++) this.killSoldier(this.count - 1);
  }

  // ---------------------------------------------------------------- firing

  private fire(dt: number): void {
    if (this.count === 0) return;
    const shotsPerSec = this.count * this.fireRate * this.multishot;
    const k = Math.max(1, shotsPerSec / BULLET_BUDGET);
    const period = k / this.fireRate;
    const dmg = this.damage * k;
    for (let i = 0; i < this.count; i++) {
      if (this.sAge[i] < 0.35) continue;
      this.sCool[i] -= dt;
      if (this.sCool[i] > 0) continue;
      this.sCool[i] += period * (0.85 + 0.3 * this.rng.next());
      if (this.sCool[i] < 0) this.sCool[i] = period * 0.5;
      const ox = this.sx[i] + 0.13;
      const oz = this.sz[i] + 0.5;
      for (let m = 0; m < this.multishot; m++) {
        const ang = this.multishot === 1 ? 0 : (m / (this.multishot - 1) - 0.5) * 0.16;
        this.spawnBullet(ox, oz, Math.sin(ang) * BULLET_SPEED, Math.cos(ang) * BULLET_SPEED, dmg);
      }
    }
  }

  private spawnBullet(x: number, z: number, vx: number, vz: number, dmg: number): void {
    if (this.bCount >= MAX_BULLETS) return;
    const b = this.bCount++;
    this.bx[b] = x;
    this.bz[b] = z;
    this.bvx[b] = vx;
    this.bvz[b] = vz;
    this.bdmg[b] = dmg;
    this.brange[b] = BULLET_RANGE;
    this.shotsFired++;
  }

  private collectNearProps(): void {
    const zMin = this.cz - 4;
    const zMax = this.cz + BULLET_RANGE + 6;
    this.nearCrates.length = 0;
    for (const c of this.crates) if (c.alive && c.z > zMin && c.z < zMax) this.nearCrates.push(c);
    this.nearGates.length = 0;
    for (const g of this.gates) if (!g.passed && g.z > zMin && g.z < zMax) this.nearGates.push(g);
  }

  private updateBullets(dt: number): void {
    this.collectNearProps();
    let n = this.bCount;
    let i = 0;
    while (i < n) {
      const x0 = this.bx[i];
      const z0 = this.bz[i];
      const dx = this.bvx[i] * dt;
      const dz = this.bvz[i] * dt;
      let bestT = 2;
      let hitCrate: Crate | null = null;
      let hitGate: Gate | null = null;
      let hitSide = 0;
      for (let k = 0; k < this.nearCrates.length; k++) {
        const c = this.nearCrates[k];
        if (!c.alive || Math.abs(c.z - z0) > 3) continue;
        const t = segAabb(
          x0,
          z0,
          dx,
          dz,
          c.x - CRATE_HW - BULLET_R,
          c.x + CRATE_HW + BULLET_R,
          c.z - CRATE_HD,
          c.z + CRATE_HD,
        );
        if (t >= 0 && t < bestT) {
          bestT = t;
          hitCrate = c;
          hitGate = null;
        }
      }
      for (let k = 0; k < this.nearGates.length; k++) {
        const g = this.nearGates[k];
        if (Math.abs(g.z - z0) > 3) continue;
        for (let s = 0; s < 2; s++) {
          const side = g.sides[s];
          const t = segAabb(x0, z0, dx, dz, side.x0, side.x1, g.z - GATE_HD, g.z + GATE_HD);
          if (t >= 0 && t < bestT) {
            bestT = t;
            hitGate = g;
            hitSide = s;
            hitCrate = null;
          }
        }
      }

      let alive = true;
      if (hitCrate) {
        this.damageCrate(hitCrate, this.bdmg[i]);
        alive = false;
      } else if (hitGate) {
        this.damageGate(hitGate.sides[hitSide], this.bdmg[i]);
        alive = false;
      } else {
        this.bx[i] = x0 + dx;
        this.bz[i] = z0 + dz;
        this.brange[i] -= Math.abs(dz) + Math.abs(dx) * 0.5;
        if (this.brange[i] <= 0) alive = false;
      }

      if (alive) {
        i++;
      } else {
        n--;
        if (i !== n) {
          this.bx[i] = this.bx[n];
          this.bz[i] = this.bz[n];
          this.bvx[i] = this.bvx[n];
          this.bvz[i] = this.bvz[n];
          this.bdmg[i] = this.bdmg[n];
          this.brange[i] = this.brange[n];
        }
      }
    }
    this.bCount = n;
  }

  // ----------------------------------------------------------------- props

  private damageCrate(c: Crate, dmg: number): void {
    c.hp -= dmg;
    c.hitT = 0.1;
    this.propHits++;
    if (c.hp > 0) return;
    c.alive = false;
    this.stats.cratesBroken++;
    this.emit('crateBreak', c.x, c.z, c.value, c.id, c.kind);
    switch (c.kind) {
      case 'soldier': {
        const added = this.addSoldiers(c.value, c.x, c.z, false);
        this.emit('join', c.x, c.z, added, c.id, 'crate');
        break;
      }
      case 'rate':
        this.fireRate *= 1.25;
        this.emit('powerup', c.x, c.z, 1, c.id, 'rate');
        break;
      case 'power':
        this.damage += 0.5;
        this.emit('powerup', c.x, c.z, 1, c.id, 'power');
        break;
      case 'multi':
        this.multishot = Math.min(3, this.multishot + 1);
        this.emit('powerup', c.x, c.z, 1, c.id, 'multi');
        break;
    }
  }

  private damageGate(side: GateSide, dmg: number): void {
    side.hitT = 0.1;
    this.propHits++;
    if (side.kind !== 'add' || side.perHit <= 0) return;
    side.progress += dmg;
    while (side.progress >= side.perHit) {
      side.progress -= side.perHit;
      side.value = Math.min(side.value + 1, 999);
    }
  }

  private updateProps(dt: number): void {
    for (const c of this.nearCrates) if (c.hitT > 0) c.hitT -= dt;
    for (const g of this.nearGates) for (const s of g.sides) if (s.hitT > 0) s.hitT -= dt;
  }

  private updateGates(): void {
    for (const g of this.gates) {
      if (g.passed || this.cz < g.z) continue;
      g.passed = true;
      const idx = this.cx < 0 ? 0 : 1;
      g.chosen = idx;
      const side = g.sides[idx];
      this.stats.gatesPassed++;
      let delta = 0;
      if (side.kind === 'add') delta = side.value;
      else delta = this.count * (side.value - 1);
      if (delta > 0) delta = this.addSoldiers(delta, this.cx, g.z + 0.5, false);
      else if (delta < 0) {
        const n = Math.min(this.count, -delta);
        this.removeSoldiers(n);
        delta = -n;
      }
      this.emit('gatePass', this.cx, g.z, delta, g.id, String(idx));
    }
  }

  private checkEnd(): void {
    if (this.count <= 0) {
      this.state = 'lost';
      this.emit('lose', this.cx, this.cz, 0, -1, '');
    } else if (this.cz >= this.level.length) {
      this.state = 'won';
      this.emit('win', this.cx, this.cz, this.count, -1, '');
    }
  }

  protected emit(type: SimEventType, x: number, z: number, value: number, id: number, tag: string): void {
    if (this.events.length < 2048) this.events.push({ type, x, z, value, id, tag });
  }
}

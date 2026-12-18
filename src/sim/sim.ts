import { approach, clamp } from '../core/math';
import { Rng } from '../core/rng';
import {
  ACTIVATE_DIST,
  BARREL_HP,
  BARREL_R,
  BEHIND_CULL,
  BOMB_FLIGHT,
  BOMB_R,
  BOSS_COINS,
  BOSS_MAX_SCALE,
  BOSS_MIN_SCALE,
  BOSS_R,
  BOSS_REACH,
  BOSS_SMASH_R,
  BOSS_SPEED,
  BRUTE_COINS,
  BRUTE_R,
  BRUTE_REACH,
  BRUTE_SMASH_R,
  BRUTE_SPEED,
  FIT_MIN_SCALE,
  FLANK_MAX_ANGLE,
  FLANK_MIN_X,
  FLANK_OUTER,
  FLANK_REACH,
  CHARGE_AIM,
  CHARGE_MAX,
  CHARGE_SPEED,
  BULLET_BUDGET,
  BULLET_R,
  BULLET_RANGE,
  BULLET_SPEED,
  REVIVE_CLEAR_R,
  CAGE_HD,
  CAGE_HW,
  CRATE_HD,
  CRATE_HW,
  ENEMY_KINDS,
  EXPLOSION_R,
  GATE_HD,
  GRID_AHEAD,
  GRID_BACK,
  GRID_CELL,
  HOLD_DIST,
  LANE_HALF,
  LATERAL_SPEED,
  MAX_BULLETS,
  MAX_ENEMIES,
  MAX_SOLDIERS,
  MINION_MIN_AHEAD,
  SOLDIER_R,
  SQUAD_SPEED,
} from './constants';
import { formationShape, UNIT_OFFSETS, type FormationShape } from './formation';
import { pushOutOfBox, segAabb, segCircle } from './geom';
import type {
  BossDef,
  BossKind,
  BruteDef,
  CrateKind,
  EnemyKind,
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
  max: number;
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

/** A pack of enemies that wakes up together. Enemies [start, end) belong to it. */
export interface Group {
  trigger: number;
  z0: number;
  z1: number;
  start: number;
  end: number;
  active: boolean;
  alive: number;
  /** Squad size the group was sized for (0 = no fitting). */
  expected?: number;
}

export type BruteState = 'idle' | 'walk' | 'windup' | 'recover' | 'aim' | 'charge' | 'throw' | 'retreat' | 'dead';

/** A telegraphed area attack: a charge lane or a bomb's landing spot. */
export interface Hazard {
  kind: 'line' | 'bomb';
  /** Owner brute id. */
  owner: number;
  /** Bomb: landing point. Line: start point. */
  x: number;
  z: number;
  /** Line end point. */
  x2: number;
  z2: number;
  /** Bomb origin (for the projectile arc). */
  ox: number;
  oz: number;
  /** Bomb radius / line half-width. */
  r: number;
  /** Seconds until impact (line: until the charge starts; 0 while charging). */
  t: number;
  total: number;
}

export interface Brute {
  id: number;
  x: number;
  z: number;
  hp: number;
  maxHp: number;
  state: BruteState;
  /** State timer. */
  t: number;
  hitT: number;
  trigger: number;
  /** Facing direction (unit). */
  fx: number;
  fz: number;
  r: number;
  reach: number;
  smashR: number;
  speed: number;
  windup: number;
  boss: BossDef | null;
  /** Seconds until the next minion wave (boss only). */
  spawnT: number;
  /** Seconds until the next special attack (charger / bomber). */
  abilityT: number;
  /** Locked charge direction and remaining distance (charger). */
  ax: number;
  az: number;
  travel: number;
  /** Royal guards summoned so far (queen). */
  phase: number;
  /** Summoned by a queen (rendered as a royal guard). */
  guard: boolean;
  enraged: boolean;
  /** Squad size a regular brute was sized for (0 = no fitting). */
  expected: number;
}

export interface Barrel {
  id: number;
  x: number;
  z: number;
  hp: number;
  alive: boolean;
  hitT: number;
  /** Set by a nearby explosion; detonates next step (chain reaction). */
  fuse: number;
}

export interface Cage {
  id: number;
  x: number;
  z: number;
  value: number;
  hp: number;
  maxHp: number;
  alive: boolean;
  hitT: number;
}

export type SimState = 'running' | 'won' | 'lost';

const tmp2 = new Float64Array(2);
const GRID_NX = Math.ceil((LANE_HALF * 2 + 2) / GRID_CELL);
const GRID_NZ = Math.ceil((GRID_BACK + GRID_AHEAD) / GRID_CELL);
const GRID_X0 = -LANE_HALF - 1;
const SG_CELL = 0.7;
const SG_MAX = 72;
const MAX_CAND = 48;
const DEATH_CAP = 1024;
const HIT_CAP = 256;

function makeSide(def: GateSideDef, x0: number, x1: number): GateSide {
  return { kind: def.kind, value: def.value, perHit: def.perHit, max: def.max, progress: 0, x0, x1, hitT: 0 };
}

/**
 * Pure game simulation (no rendering, no DOM). Deterministic for a given level, config,
 * seed and input sequence, so it can be unit-tested and driven headlessly by a bot.
 */
/** Body stats per boss archetype: radius, speed, reach, smash radius, windup. */
const BOSS_BODY: Record<BossKind, [number, number, number, number, number]> = {
  warlord: [BOSS_R, BOSS_SPEED, BOSS_REACH, BOSS_SMASH_R, 0.95],
  charger: [1.8, 1.1, 2.2, 2.4, 0.8],
  bomber: [1.9, 0.8, 2.4, 2.6, 0.95],
  queen: [2.0, 0.75, 2.4, 2.8, 0.95],
  twin: [1.55, 1.05, 2.0, 2.3, 0.85],
};

function makeBrute(id: number, b: BruteDef, guard = false): Brute {
  const kind = b.boss ? (b.boss.kind ?? 'warlord') : null;
  const body = kind ? BOSS_BODY[kind] : [BRUTE_R, BRUTE_SPEED, BRUTE_REACH, BRUTE_SMASH_R, 0.65];
  return {
    id,
    x: b.x,
    z: b.z,
    hp: b.hp,
    maxHp: b.hp,
    state: 'idle',
    t: 0,
    hitT: 0,
    trigger: b.trigger,
    fx: 0,
    fz: -1,
    r: body[0],
    speed: body[1],
    reach: body[2],
    smashR: body[3],
    windup: body[4],
    boss: b.boss ?? null,
    spawnT: b.boss ? 1.5 : 0,
    abilityT: 1.5,
    ax: 0,
    az: -1,
    travel: 0,
    phase: 0,
    guard,
    enraged: false,
    expected: b.expected ?? 0,
  };
}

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
  private readonly sDead = new Uint8Array(MAX_SOLDIERS);

  // ---- bullets ----
  bCount = 0;
  readonly bx = new Float32Array(MAX_BULLETS);
  readonly bz = new Float32Array(MAX_BULLETS);
  readonly bvx = new Float32Array(MAX_BULLETS);
  readonly bvz = new Float32Array(MAX_BULLETS);
  readonly bdmg = new Float32Array(MAX_BULLETS);
  readonly brange = new Float32Array(MAX_BULLETS);

  // ---- enemies (structure of arrays) ----
  eCount = 0;
  aliveEnemies = 0;
  readonly ex = new Float32Array(MAX_ENEMIES);
  readonly ez = new Float32Array(MAX_ENEMIES);
  readonly evx = new Float32Array(MAX_ENEMIES);
  readonly evz = new Float32Array(MAX_ENEMIES);
  readonly ehp = new Float32Array(MAX_ENEMIES);
  readonly espeed = new Float32Array(MAX_ENEMIES);
  readonly eflash = new Float32Array(MAX_ENEMIES);
  readonly ekind = new Uint8Array(MAX_ENEMIES);
  /** 0 = dormant, 1 = active, 2 = gone. */
  readonly estate = new Uint8Array(MAX_ENEMIES);
  readonly egroup = new Uint16Array(MAX_ENEMIES);
  readonly groups: Group[] = [];

  // ---- props ----
  readonly crates: Crate[] = [];
  readonly gates: Gate[] = [];
  readonly brutes: Brute[] = [];
  /** Telegraphed boss attacks in flight (charge lanes, bombs). */
  readonly hazards: Hazard[] = [];
  readonly barrels: Barrel[] = [];
  readonly cages: Cage[] = [];

  /** Discrete events since the last drain (consumed by renderer / audio). */
  readonly events: SimEvent[] = [];
  /** Enemy deaths since last drain: x, z, kind triples. */
  readonly deathBuf = new Float32Array(DEATH_CAP * 3);
  deathCount = 0;
  /** Bullet impacts on enemies since last drain: x, z pairs. */
  readonly hitBuf = new Float32Array(HIT_CAP * 2);
  hitCount = 0;
  /** Bullets fired / props hit / enemies hit since last drain (for audio throttling). */
  shotsFired = 0;
  propHits = 0;
  enemyHits = 0;

  /** Soldiers that did not fit in MAX_SOLDIERS. */
  overflow = 0;
  readonly stats = {
    kills: 0,
    coins: 0,
    cratesBroken: 0,
    maxSoldiers: 0,
    soldiersLost: 0,
    gatesPassed: 0,
    rescued: 0,
  };

  private readonly nearCrates: Crate[] = [];
  private readonly nearGates: Gate[] = [];
  private readonly nearCages: Cage[] = [];
  private lastCx = 0;
  private threat = false;
  /** Nearest side crate / cage per lane side (see flankTargets). */
  private readonly flank: ({ x: number; z: number } | null)[] = [null, null];

  // enemy grid (window around the squad)
  private gridZ0 = 0;
  private readonly cellStart = new Int32Array(GRID_NX * GRID_NZ + 1);
  private readonly cellCursor = new Int32Array(GRID_NX * GRID_NZ);
  private readonly cellItems = new Int32Array(MAX_ENEMIES);
  private readonly eCell = new Int32Array(MAX_ENEMIES);
  // soldier grid (around the squad's bounding box)
  private sgX0 = 0;
  private sgZ0 = 0;
  private sgNx = 0;
  private sgNz = 0;
  private readonly sgStart = new Int32Array(SG_MAX * SG_MAX + 1);
  private readonly sgCursor = new Int32Array(SG_MAX * SG_MAX);
  private readonly sgItems = new Int32Array(MAX_SOLDIERS);
  private readonly deadSoldiers: number[] = [];
  private readonly candT = new Float32Array(MAX_CAND);
  private readonly candJ = new Int32Array(MAX_CAND);

  constructor(level: LevelDef, cfg: SimConfig, seed = 1) {
    this.level = level;
    this.rng = new Rng(seed ^ Math.imul(level.index, 2654435761));
    this.fireRate = cfg.fireRate;
    this.damage = cfg.damage;
    level.crates.forEach((c, i) =>
      this.crates.push({ id: i, kind: c.kind, value: c.value, x: c.x, z: c.z, hp: c.hp, maxHp: c.hp, alive: true, hitT: 0 }),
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
    level.brutes.forEach((b) => this.brutes.push(makeBrute(this.brutes.length, b)));
    level.barrels.forEach((b, i) =>
      this.barrels.push({ id: i, x: b.x, z: b.z, hp: BARREL_HP, alive: true, hitT: 0, fuse: -1 }),
    );
    level.cages.forEach((c, i) =>
      this.cages.push({ id: i, x: c.x, z: c.z, value: c.value, hp: c.hp, maxHp: c.hp, alive: true, hitT: 0 }),
    );
    this.spawnPacks();
    this.addSoldiers(Math.max(1, cfg.startSoldiers), 0, 0, true);
  }

  private spawnPacks(): void {
    const packs = [...this.level.packs].sort((a, b) => a.trigger - b.trigger || a.z - b.z);
    for (const p of packs) {
      if (this.eCount >= MAX_ENEMIES || this.groups.length >= 65535) break;
      const gi = this.groups.length;
      const n = Math.min(p.count, MAX_ENEMIES - this.eCount);
      const g: Group = {
        trigger: p.trigger,
        z0: p.z,
        z1: p.z + p.l,
        start: this.eCount,
        end: this.eCount + n,
        active: false,
        alive: n,
        expected: p.expected ?? 0,
      };
      const cols = Math.max(1, Math.round(Math.sqrt((n * p.w) / Math.max(0.5, p.l))));
      const rows = Math.ceil(n / cols);
      const sx = p.w / cols;
      const sz = p.l / Math.max(1, rows);
      for (let k = 0; k < n; k++) {
        const j = this.eCount++;
        const col = k % cols;
        const row = Math.floor(k / cols);
        const r = this.rng.next();
        const kind: EnemyKind = r < p.armored ? 1 : r < p.armored + p.runners ? 2 : 0;
        const kr = ENEMY_KINDS[kind];
        this.ex[j] = clamp(
          p.x - p.w / 2 + (col + 0.5) * sx + (this.rng.next() - 0.5) * sx * 0.5,
          -LANE_HALF + kr.r,
          LANE_HALF - kr.r,
        );
        this.ez[j] = p.z + (row + 0.5) * sz + (this.rng.next() - 0.5) * sz * 0.5;
        this.evx[j] = 0;
        this.evz[j] = 0;
        this.ekind[j] = kind;
        this.ehp[j] = kind === 1 ? p.armorHp : p.hp * kr.hp;
        this.espeed[j] = p.speed * kr.speed * (0.88 + this.rng.next() * 0.24);
        this.estate[j] = 0;
        this.egroup[j] = gi;
        this.eflash[j] = 0;
      }
      this.aliveEnemies += n;
      this.groups.push(g);
    }
  }

  /** Largest |cx| the squad center may take given the current formation width. */
  maxCx(): number {
    return Math.max(0, LANE_HALF - this.shape.halfWidth - 0.2);
  }

  get progress(): number {
    return clamp(this.cz / this.level.length, 0, 1);
  }

  step(dt: number, input: SimInput): void {
    // Zero/negative/NaN frames (duplicate rAF timestamps, clock hiccups) must not poison positions.
    if (!(dt > 0)) return;
    this.time += dt;
    if (this.state !== 'running') {
      // Victory lap / defeat: keep the world animating.
      this.speed = this.state === 'won' ? SQUAD_SPEED * 0.6 : 0;
      this.cz += this.speed * dt;
      formationShape(this.count, this.shape);
      this.updateSoldiers(dt, 0);
      this.buildGrid();
      this.updateBullets(dt, false);
      this.updateEnemies(dt);
      return;
    }
    this.updateSquad(dt, input);
    this.updateSoldiers(dt, (this.cx - this.lastCx) / dt);
    this.activateGroups();
    this.buildGrid();
    this.fire(dt);
    this.updateBullets(dt);
    this.updateEnemies(dt);
    this.updateBrutes(dt);
    this.resolveContacts();
    this.updateProps(dt);
    this.updateGates();
    this.checkEnd();
  }

  // ------------------------------------------------------------------ squad

  private updateSquad(dt: number, input: SimInput): void {
    formationShape(this.count, this.shape);
    this.lastCx = this.cx;
    const maxX = this.maxCx();
    const tx = clamp(Number.isFinite(input.targetX) ? input.targetX : this.cx, -maxX, maxX);
    this.cx = approach(this.cx, tx, LATERAL_SPEED * dt);
    this.cx = clamp(this.cx, -maxX, maxX);

    this.halted = this.hasThreat();
    const want = this.halted ? 0 : SQUAD_SPEED;
    this.speed = approach(this.speed, want, (this.halted ? 16 : 7) * dt);
    this.cz = Math.min(this.cz + this.speed * dt, this.level.length + 2);
  }

  /** Whether something ahead should make the squad stop and hold the line. */
  hasThreat(): boolean {
    if (this.threat) return true;
    for (const b of this.brutes) {
      if (b.state === 'dead' || b.state === 'idle') continue;
      if (b.boss) return true;
      const d = b.z - this.cz;
      if (d > -4 && d < HOLD_DIST + b.r) return true;
    }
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
      // solid props
      for (let k = 0; k < this.nearCrates.length; k++) {
        const c = this.nearCrates[k];
        if (!c.alive || Math.abs(c.z - z) > 1.2) continue;
        if (pushOutOfBox(x, z, SOLDIER_R, c.x, c.z, CRATE_HW, CRATE_HD, tmp2)) {
          x = tmp2[0];
          z = tmp2[1];
        }
      }
      for (let k = 0; k < this.nearCages.length; k++) {
        const c = this.nearCages[k];
        if (!c.alive || Math.abs(c.z - z) > 2) continue;
        if (pushOutOfBox(x, z, SOLDIER_R, c.x, c.z, CAGE_HW, CAGE_HD, tmp2)) {
          x = tmp2[0];
          z = tmp2[1];
        }
      }
      for (let k = 0; k < this.brutes.length; k++) {
        const b = this.brutes[k];
        if (b.state === 'dead') continue;
        const bx = x - b.x;
        const bz = z - b.z;
        const rr = b.r + SOLDIER_R;
        const d2 = bx * bx + bz * bz;
        if (d2 < rr * rr && d2 > 1e-6) {
          const dd = Math.sqrt(d2);
          x = b.x + (bx / dd) * rr;
          z = b.z + (bz / dd) * rr;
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
      this.sDead[i] = 0;
      added++;
    }
    if (this.count > this.stats.maxSoldiers) this.stats.maxSoldiers = this.count;
    return added;
  }

  /** Where reinforcements appear: the squad's flank on the side of (x). */
  private joinPoint(x: number): [number, number] {
    const side = Math.sign(x - this.cx) || 1;
    const jx = clamp(this.cx + side * (this.shape.halfWidth + 0.4), -LANE_HALF + 0.4, LANE_HALF - 0.4);
    return [jx, this.cz + this.shape.halfDepth * 0.3];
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
      this.sDead[i] = this.sDead[last];
    }
    this.sDead[last] = 0;
  }

  /**
   * Continue after a defeat: n fresh soldiers form up where the squad fell, and a blast clears the
   * swarm around them (no coins) and knocks brutes / the boss back so the squad isn't wiped at once.
   */
  revive(n: number): number {
    if (this.state !== 'lost' || n <= 0) return 0;
    this.state = 'running';
    this.speed = 0;
    this.bCount = 0;
    const added = this.addSoldiers(n, this.cx, this.cz, true);
    for (let i = 0; i < this.count; i++) this.sAge[i] = 0;
    const r2 = REVIVE_CLEAR_R * REVIVE_CLEAR_R;
    for (const g of this.groups) {
      if (!g.active || g.alive === 0) continue;
      for (let j = g.start; j < g.end; j++) {
        if (this.estate[j] !== 1) continue;
        const dx = this.ex[j] - this.cx;
        const dz = this.ez[j] - this.cz;
        if (dx * dx + dz * dz < r2) this.killEnemy(j, false, true);
      }
    }
    this.hazards.length = 0;
    for (const b of this.brutes) {
      if (b.state === 'dead' || b.state === 'idle') continue;
      if (b.state === 'aim' || b.state === 'charge' || b.state === 'throw') {
        b.state = 'recover';
        b.t = 1.5;
        b.abilityT = Math.max(b.abilityT, 2.5);
      }
      if (Math.hypot(b.x - this.cx, b.z - this.cz) < REVIVE_CLEAR_R + b.r) {
        b.z = Math.max(b.z, this.cz + REVIVE_CLEAR_R + b.r);
        b.state = 'recover';
        b.t = 1.5;
      }
    }
    this.threat = false;
    this.emit('revive', this.cx, this.cz, added, -1, '');
    return added;
  }

  removeSoldiers(n: number): void {
    for (let k = 0; k < n && this.count > 0; k++) this.killSoldier(this.count - 1);
  }

  // -------------------------------------------------------------- enemies

  private activateGroups(): void {
    const reach = this.cz + ACTIVATE_DIST;
    for (const g of this.groups) {
      if (g.active || g.alive === 0) continue;
      if (g.trigger > this.cz) break; // groups are sorted by trigger
      if (g.z0 > reach + 40) continue;
      g.active = true;
      for (let j = g.start; j < g.end; j++) if (this.estate[j] === 0) this.estate[j] = 1;
      // late levels: a pack sized for a bigger squad than the one arriving eases off
      if (g.expected && this.count < g.expected) {
        const k = Math.max(FIT_MIN_SCALE, this.count / g.expected);
        for (let j = g.start; j < g.end; j++) this.ehp[j] *= k;
      }
      if (g.end - g.start >= 120) this.emit('wave', 0, g.z0, g.alive, this.groups.indexOf(g), '');
    }
    for (const b of this.brutes) {
      if (b.state === 'idle' && this.cz >= b.trigger) {
        b.state = 'walk';
        if (b.boss) this.fitBoss(b);
        else if (b.expected && this.count < b.expected) {
          const k = Math.max(FIT_MIN_SCALE, this.count / b.expected);
          b.hp *= k;
          b.maxHp *= k;
        }
      }
    }
  }

  /**
   * Fits a waking boss to the squad that actually arrived (see BossDef.expected): a lean squad
   * meets a fair fight instead of a wall (hp, waves and guards scale down), and a big one gets a
   * slightly tougher boss so its moves still show (hp and guards only, capped).
   */
  private fitBoss(b: Brute): void {
    const def = b.boss;
    if (!def?.expected || this.count <= 0) return;
    const k = clamp(this.count / def.expected, BOSS_MIN_SCALE, BOSS_MAX_SCALE);
    if (Math.abs(k - 1) < 0.05) return;
    b.hp *= k;
    b.maxHp *= k;
    b.boss = {
      ...def,
      minions: k < 1 ? Math.max(6, Math.round(def.minions * k)) : def.minions,
      minionHp: k < 1 ? def.minionHp * k : def.minionHp,
      guardHp: def.guardHp !== undefined ? def.guardHp * k : undefined,
      // a lean squad also gets more breathing room between charges / volleys, and fewer bombs
      ability: k < 1 ? (def.ability ?? 4.5) / Math.sqrt(k) : def.ability,
      bombs: k < 0.6 && def.bombs !== undefined ? Math.min(def.bombs, 2) : def.bombs,
    };
  }

  private cellOf(x: number, z: number): number {
    const ix = Math.floor((x - GRID_X0) / GRID_CELL);
    const iz = Math.floor((z - this.gridZ0) / GRID_CELL);
    if (ix < 0 || ix >= GRID_NX || iz < 0 || iz >= GRID_NZ) return -1;
    return iz * GRID_NX + ix;
  }

  /** Counting-sort active enemies into a uniform grid around the squad. */
  private buildGrid(): void {
    this.gridZ0 = this.cz - GRID_BACK;
    const start = this.cellStart;
    start.fill(0);
    for (const g of this.groups) {
      if (!g.active || g.alive === 0) continue;
      for (let j = g.start; j < g.end; j++) {
        if (this.estate[j] !== 1) {
          this.eCell[j] = -1;
          continue;
        }
        const c = this.cellOf(this.ex[j], this.ez[j]);
        this.eCell[j] = c;
        if (c >= 0) start[c + 1]++;
      }
    }
    const nCells = GRID_NX * GRID_NZ;
    for (let c = 0; c < nCells; c++) start[c + 1] += start[c];
    this.cellCursor.set(start.subarray(0, nCells));
    for (const g of this.groups) {
      if (!g.active || g.alive === 0) continue;
      for (let j = g.start; j < g.end; j++) {
        const c = this.eCell[j];
        if (c >= 0 && this.estate[j] === 1) this.cellItems[this.cellCursor[c]++] = j;
      }
    }
  }

  private killEnemy(j: number, credit: boolean, visual = credit): void {
    if (this.estate[j] === 2) return;
    this.estate[j] = 2;
    this.groups[this.egroup[j]].alive--;
    this.aliveEnemies--;
    if (credit) {
      this.stats.kills++;
      this.stats.coins += ENEMY_KINDS[this.ekind[j]].coins;
    }
    if (visual && this.deathCount < DEATH_CAP) {
      const o = this.deathCount++ * 3;
      this.deathBuf[o] = this.ex[j];
      this.deathBuf[o + 1] = this.ez[j];
      this.deathBuf[o + 2] = this.ekind[j];
    }
  }

  private updateEnemies(dt: number): void {
    const cx = this.cx;
    const cz = this.cz;
    const a = Math.min(1, 5 * dt);
    let threat = false;
    for (const g of this.groups) {
      if (!g.active || g.alive === 0) continue;
      for (let j = g.start; j < g.end; j++) {
        if (this.estate[j] !== 1) continue;
        if (this.eflash[j] > 0) this.eflash[j] -= dt;
        const r = ENEMY_KINDS[this.ekind[j]].r;
        let x = this.ex[j];
        let z = this.ez[j];
        const dx = cx - x;
        const dz = cz - z;
        const d = Math.hypot(dx, dz) || 1e-3;
        // charge when close to the squad; once the level is over, gather around and stop
        const sp = this.state === 'running' ? this.espeed[j] * (d < 10 ? 1.4 : 1) : d < 4 ? 0 : this.espeed[j] * 0.6;
        this.evx[j] += ((dx / d) * sp - this.evx[j]) * a;
        this.evz[j] += ((dz / d) * sp - this.evz[j]) * a;
        x += this.evx[j] * dt;
        z += this.evz[j] * dt;
        if (Math.abs(x) > LANE_HALF - 2.4) {
          for (let k = 0; k < this.nearCrates.length; k++) {
            const c = this.nearCrates[k];
            if (!c.alive || Math.abs(c.z - z) > 1.2) continue;
            if (pushOutOfBox(x, z, r, c.x, c.z, CRATE_HW, CRATE_HD, tmp2)) {
              x = tmp2[0];
              z = tmp2[1];
            }
          }
          for (let k = 0; k < this.nearCages.length; k++) {
            const c = this.nearCages[k];
            if (!c.alive || Math.abs(c.z - z) > 2) continue;
            if (pushOutOfBox(x, z, r, c.x, c.z, CAGE_HW, CAGE_HD, tmp2)) {
              x = tmp2[0];
              z = tmp2[1];
            }
          }
        }
        this.ex[j] = clamp(x, -LANE_HALF + r, LANE_HALF - r);
        this.ez[j] = z;
        const ahead = z - cz;
        if (ahead < -BEHIND_CULL) {
          this.killEnemy(j, false);
          continue;
        }
        if (ahead > -4 && ahead < HOLD_DIST) threat = true;
      }
    }
    this.threat = threat;
    this.separate();
  }

  /** Pushes overlapping enemies apart (one relaxation pass over the grid). */
  private separate(): void {
    const start = this.cellStart;
    const items = this.cellItems;
    for (let iz = 0; iz < GRID_NZ; iz++) {
      for (let ix = 0; ix < GRID_NX; ix++) {
        const c = iz * GRID_NX + ix;
        const s0 = start[c];
        const s1 = start[c + 1];
        if (s0 === s1) continue;
        for (let p = s0; p < s1; p++) {
          const j = items[p];
          if (this.estate[j] !== 1) continue;
          const rj = ENEMY_KINDS[this.ekind[j]].r;
          // neighbours: same cell (later items) + 4 forward cells (each pair visited once)
          for (let n = 0; n < 5; n++) {
            let nx = ix;
            let nz = iz;
            if (n === 1) nx = ix + 1;
            else if (n === 2) {
              nz = iz + 1;
              nx = ix - 1;
            } else if (n === 3) nz = iz + 1;
            else if (n === 4) {
              nz = iz + 1;
              nx = ix + 1;
            }
            if (nx < 0 || nx >= GRID_NX || nz >= GRID_NZ) continue;
            const nc = nz * GRID_NX + nx;
            const q0 = n === 0 ? p + 1 : start[nc];
            const q1 = start[nc + 1];
            for (let q = q0; q < q1; q++) {
              const k = items[q];
              if (this.estate[k] !== 1) continue;
              const dx = this.ex[k] - this.ex[j];
              const dz = this.ez[k] - this.ez[j];
              const rr = rj + ENEMY_KINDS[this.ekind[k]].r;
              const d2 = dx * dx + dz * dz;
              if (d2 >= rr * rr) continue;
              const d = Math.sqrt(d2) || 1e-3;
              const push = ((rr - d) / d) * 0.25;
              this.ex[j] -= dx * push;
              this.ez[j] -= dz * push;
              this.ex[k] += dx * push;
              this.ez[k] += dz * push;
            }
          }
        }
      }
    }
  }

  /** Enemies that touch a soldier trade 1:1 with it. */
  private resolveContacts(): void {
    if (this.count === 0) return;
    // soldier grid over the squad's bounding box
    let minX = Infinity;
    let maxX = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;
    for (let i = 0; i < this.count; i++) {
      const x = this.sx[i];
      const z = this.sz[i];
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (z < minZ) minZ = z;
      if (z > maxZ) maxZ = z;
    }
    this.sgX0 = minX - SG_CELL;
    this.sgZ0 = minZ - SG_CELL;
    this.sgNx = Math.min(SG_MAX, Math.ceil((maxX - minX) / SG_CELL) + 3);
    this.sgNz = Math.min(SG_MAX, Math.ceil((maxZ - minZ) / SG_CELL) + 3);
    const nCells = this.sgNx * this.sgNz;
    const start = this.sgStart;
    start.fill(0, 0, nCells + 1);
    const cellOfS = (x: number, z: number): number => {
      const ix = Math.floor((x - this.sgX0) / SG_CELL);
      const iz = Math.floor((z - this.sgZ0) / SG_CELL);
      if (ix < 0 || ix >= this.sgNx || iz < 0 || iz >= this.sgNz) return -1;
      return iz * this.sgNx + ix;
    };
    for (let i = 0; i < this.count; i++) {
      const c = cellOfS(this.sx[i], this.sz[i]);
      if (c >= 0) start[c + 1]++;
    }
    for (let c = 0; c < nCells; c++) start[c + 1] += start[c];
    this.sgCursor.set(start.subarray(0, nCells));
    for (let i = 0; i < this.count; i++) {
      const c = cellOfS(this.sx[i], this.sz[i]);
      if (c >= 0) this.sgItems[this.sgCursor[c]++] = i;
    }

    const x0 = minX - 1;
    const x1 = maxX + 1;
    const z0 = minZ - 1;
    const z1 = maxZ + 1;
    const dead = this.deadSoldiers;
    dead.length = 0;
    for (const g of this.groups) {
      if (!g.active || g.alive === 0) continue;
      for (let j = g.start; j < g.end; j++) {
        if (this.estate[j] !== 1) continue;
        const ex = this.ex[j];
        const ez = this.ez[j];
        if (ex < x0 || ex > x1 || ez < z0 || ez > z1) continue;
        const rr = ENEMY_KINDS[this.ekind[j]].r + SOLDIER_R;
        const ix = Math.floor((ex - this.sgX0) / SG_CELL);
        const iz = Math.floor((ez - this.sgZ0) / SG_CELL);
        let hit = -1;
        for (let dz = -1; dz <= 1 && hit < 0; dz++) {
          const cz = iz + dz;
          if (cz < 0 || cz >= this.sgNz) continue;
          for (let dx = -1; dx <= 1 && hit < 0; dx++) {
            const cx = ix + dx;
            if (cx < 0 || cx >= this.sgNx) continue;
            const c = cz * this.sgNx + cx;
            for (let q = start[c]; q < start[c + 1]; q++) {
              const i = this.sgItems[q];
              if (this.sDead[i]) continue;
              const ddx = this.sx[i] - ex;
              const ddz = this.sz[i] - ez;
              if (ddx * ddx + ddz * ddz < rr * rr) {
                hit = i;
                break;
              }
            }
          }
        }
        if (hit >= 0) {
          this.sDead[hit] = 1;
          dead.push(hit);
          this.killEnemy(j, true);
        }
      }
    }
    if (dead.length) this.removeDead(dead);
  }

  private removeDead(dead: number[]): void {
    dead.sort((a, b) => b - a);
    for (const i of dead) if (i < this.count) this.killSoldier(i);
  }

  // ---------------------------------------------------------------- brutes

  private updateBrutes(dt: number): void {
    // iterate by index: a queen may append royal guards while we loop
    for (let bi = 0; bi < this.brutes.length; bi++) {
      const b = this.brutes[bi];
      if (b.hitT > 0) b.hitT -= dt;
      if (b.state === 'dead' || b.state === 'idle') continue;
      // nearest soldier
      let best = Infinity;
      let bx = this.cx;
      let bz = this.cz;
      for (let i = 0; i < this.count; i++) {
        const dx = this.sx[i] - b.x;
        const dz = this.sz[i] - b.z;
        const d2 = dx * dx + dz * dz;
        if (d2 < best) {
          best = d2;
          bx = this.sx[i];
          bz = this.sz[i];
        }
      }
      const dist = Math.sqrt(best) - b.r;
      if (b.state !== 'aim' && b.state !== 'charge') {
        const dx = bx - b.x;
        const dz = bz - b.z;
        const dl = Math.hypot(dx, dz) || 1;
        b.fx = dx / dl;
        b.fz = dz / dl;
      }
      const kind = b.boss ? (b.boss.kind ?? 'warlord') : null;
      if (b.boss) {
        b.spawnT -= dt;
        if (b.spawnT <= 0) {
          b.spawnT = b.boss.every;
          this.spawnMinions(b, b.boss);
        }
        b.abilityT -= dt;
        if (kind === 'queen') this.summonGuards(b);
      }
      if (b.state === 'walk') {
        const centerDist = Math.hypot(this.cx - b.x, this.cz - b.z) - b.r;
        if (this.count > 0 && dist < b.reach) {
          b.state = 'windup';
          b.t = b.windup;
        } else if (kind === 'charger' && b.abilityT <= 0 && this.count > 0 && dist > 3 && dist < CHARGE_MAX - 4) {
          this.startCharge(b, dist);
        } else if (kind === 'bomber' && b.abilityT <= 0 && this.count > 0 && centerDist < 30) {
          b.state = 'throw';
          b.t = 0.55;
        } else if (kind !== 'bomber' || centerDist > 12) {
          // the bomber keeps its distance and lets its bombs do the work
          b.x = clamp(b.x + b.fx * b.speed * dt, -LANE_HALF + b.r, LANE_HALF - b.r);
          b.z += b.fz * b.speed * dt;
        }
      } else if (b.state === 'windup') {
        b.t -= dt;
        if (b.t <= 0) {
          // the blow lands just past the brute's reach, where the front soldiers stand
          const off = b.r + b.reach * 0.6;
          const hx = b.x + b.fx * off;
          const hz = b.z + b.fz * off;
          const n = this.killSoldiersIn(hx, hz, b.smashR);
          this.emit('bruteSmash', hx, hz, n, b.id, '');
          b.state = 'recover';
          b.t = 0.85;
        }
      } else if (b.state === 'aim') {
        b.t -= dt;
        const h = this.hazardOf(b.id, 'line');
        if (h) h.t = Math.max(0, b.t);
        if (b.t <= 0) b.state = 'charge';
      } else if (b.state === 'charge') {
        const step = Math.min(b.travel, CHARGE_SPEED * dt);
        b.x += b.ax * step;
        b.z += b.az * step;
        b.travel -= step;
        const hitWall = Math.abs(b.x) > LANE_HALF - b.r;
        b.x = clamp(b.x, -LANE_HALF + b.r, LANE_HALF - b.r);
        this.killSoldiersIn(b.x, b.z, b.r + 0.35);
        if (b.travel <= 0 || hitWall) {
          this.removeHazards(b.id);
          this.emit('bruteSmash', b.x, b.z, 0, b.id, 'charge');
          // like a bull: catch its breath, then back off to line up the next run
          b.state = 'recover';
          b.t = 1.0;
          b.travel = -1;
          b.abilityT = b.boss?.ability ?? 4.5;
        }
      } else if (b.state === 'throw') {
        b.t -= dt;
        if (b.t <= 0) {
          this.throwBombs(b);
          b.state = 'walk';
          b.abilityT = b.boss?.ability ?? 4.2;
        }
      } else if (b.state === 'recover') {
        b.t -= dt;
        if (b.t <= 0) {
          if (b.travel < 0) {
            b.travel = 0;
            b.state = 'retreat';
            b.t = 4;
          } else b.state = 'walk';
        }
      } else if (b.state === 'retreat') {
        // backs away (still facing the squad) until it has room for another charge
        b.t -= dt;
        b.x = clamp(b.x - b.fx * 2.8 * dt, -LANE_HALF + b.r, LANE_HALF - b.r);
        b.z -= b.fz * 2.8 * dt;
        if (b.t <= 0 || dist > 11) b.state = 'walk';
      }
      if (!b.boss && b.z < this.cz - BEHIND_CULL) b.state = 'dead';
    }
    this.updateHazards(dt);
  }

  /** Kills every soldier within radius r of (x, z); returns how many died. */
  private killSoldiersIn(x: number, z: number, r: number): number {
    const dead = this.deadSoldiers;
    dead.length = 0;
    for (let i = 0; i < this.count; i++) {
      const dx = this.sx[i] - x;
      const dz = this.sz[i] - z;
      if (dx * dx + dz * dz < r * r) dead.push(i);
    }
    const n = dead.length;
    if (n) this.removeDead(dead);
    return n;
  }

  private hazardOf(owner: number, kind: Hazard['kind']): Hazard | undefined {
    return this.hazards.find((h) => h.owner === owner && h.kind === kind);
  }

  private removeHazards(owner: number): void {
    for (let i = this.hazards.length - 1; i >= 0; i--) if (this.hazards[i].owner === owner) this.hazards.splice(i, 1);
  }

  /**
   * Charger: locks onto the squad's center and marks the lane it will run down. The charge slams
   * a couple of meters into the front ranks and stops there (it never ends up behind the squad).
   */
  private startCharge(b: Brute, frontDist: number): void {
    const dx = this.cx - b.x;
    const dz = this.cz - b.z;
    const dl = Math.hypot(dx, dz) || 1;
    b.ax = dx / dl;
    b.az = dz / dl;
    b.fx = b.ax;
    b.fz = b.az;
    b.travel = Math.min(CHARGE_MAX, frontDist + 2.2);
    b.state = 'aim';
    b.t = CHARGE_AIM;
    this.hazards.push({
      kind: 'line',
      owner: b.id,
      x: b.x,
      z: b.z,
      x2: b.x + b.ax * (b.travel + b.r),
      z2: b.z + b.az * (b.travel + b.r),
      ox: b.x,
      oz: b.z,
      r: b.r + 0.35,
      t: CHARGE_AIM,
      total: CHARGE_AIM,
    });
    this.emit('bossCharge', b.x, b.z, b.travel, b.id, '');
  }

  /**
   * Bomber: one bomb on the squad's center and one to a random side, leaving the other side
   * safe; deeper levels add a third bomb in line with the squad.
   */
  private throwBombs(b: Brute): void {
    const n = b.boss?.bombs ?? 2;
    const side = this.rng.chance(0.5) ? 1 : -1;
    // keep the whole blast ring (mostly) on the bridge
    const lim = LANE_HALF - BOMB_R * 0.5;
    const targets: [number, number][] = [
      [this.cx + (this.rng.next() - 0.5) * 0.8, this.cz + (this.rng.next() - 0.5) * 1.2],
      [this.cx + side * (4.4 + this.rng.next() * 0.6), this.cz + (this.rng.next() - 0.5) * 2],
      [this.cx + (this.rng.next() - 0.5) * 0.8, this.cz + side * 3.6],
    ];
    for (let k = 0; k < Math.min(n, targets.length); k++) {
      const [tx, tz] = targets[k];
      this.hazards.push({
        kind: 'bomb',
        owner: b.id,
        x: clamp(tx, -lim, lim),
        z: tz,
        x2: 0,
        z2: 0,
        ox: b.x + b.fx * b.r * 0.6,
        oz: b.z + b.fz * b.r * 0.6,
        r: BOMB_R,
        t: BOMB_FLIGHT + k * 0.12,
        total: BOMB_FLIGHT + k * 0.12,
      });
    }
    this.emit('bombThrow', b.x, b.z, n, b.id, '');
  }

  private updateHazards(dt: number): void {
    for (let i = this.hazards.length - 1; i >= 0; i--) {
      const h = this.hazards[i];
      if (h.kind !== 'bomb') continue;
      h.t -= dt;
      if (h.t > 0) continue;
      const n = this.killSoldiersIn(h.x, h.z, h.r);
      this.emit('bombHit', h.x, h.z, h.r, h.owner, String(n));
      this.hazards.splice(i, 1);
    }
  }

  /** Queen: two royal guards join her at 60% and again at 30% hp. */
  private summonGuards(b: Brute): void {
    const thresholds = [0.6, 0.3];
    if (b.phase >= thresholds.length || b.hp / b.maxHp > thresholds[b.phase]) return;
    b.phase++;
    const hp = b.boss?.guardHp ?? Math.max(10, b.maxHp * 0.08);
    for (const s of [-1, 1]) {
      const g = makeBrute(
        this.brutes.length,
        { x: clamp(b.x + s * (b.r + 1.4), -LANE_HALF + BRUTE_R, LANE_HALF - BRUTE_R), z: b.z - 0.8, hp, trigger: 0 },
        true,
      );
      g.state = 'walk';
      this.brutes.push(g);
    }
    this.emit('guardSummon', b.x, b.z, 2, b.id, '');
  }

  /**
   * Drops dead enemies from the arrays, keeping groups contiguous. Only needed when runtime spawns
   * run out of capacity (very large levels), so the O(n) cost is rare.
   */
  private compactEnemies(): void {
    let w = 0;
    for (const g of this.groups) {
      const start = w;
      for (let j = g.start; j < g.end; j++) {
        if (this.estate[j] === 2) continue;
        if (w !== j) {
          this.ex[w] = this.ex[j];
          this.ez[w] = this.ez[j];
          this.evx[w] = this.evx[j];
          this.evz[w] = this.evz[j];
          this.ehp[w] = this.ehp[j];
          this.espeed[w] = this.espeed[j];
          this.eflash[w] = this.eflash[j];
          this.ekind[w] = this.ekind[j];
          this.estate[w] = this.estate[j];
          this.egroup[w] = this.egroup[j];
        }
        w++;
      }
      g.start = start;
      g.end = w;
    }
    this.eCount = w;
  }

  /** Boss ability: a pack of minions pours out in front of it (runtime group). */
  private spawnMinions(b: Brute, def: BossDef): void {
    if (this.eCount + def.minions > MAX_ENEMIES) this.compactEnemies();
    const n = Math.min(def.minions, MAX_ENEMIES - this.eCount);
    if (n <= 0 || this.groups.length >= 65535) return;
    const gi = this.groups.length;
    const g: Group = { trigger: 0, z0: b.z - b.r - 4, z1: b.z, start: this.eCount, end: this.eCount + n, active: true, alive: n };
    for (let k = 0; k < n; k++) {
      const j = this.eCount++;
      const kind: EnemyKind = this.rng.chance(def.runners ?? 0.3) ? 2 : 0;
      const kr = ENEMY_KINDS[kind];
      this.ex[j] = clamp(b.x + (this.rng.next() - 0.5) * 6, -LANE_HALF + kr.r, LANE_HALF - kr.r);
      // they pour out in front of the boss, but never right on top of the squad
      this.ez[j] = Math.max(b.z - b.r - 0.6 - this.rng.next() * 3.5, this.cz + MINION_MIN_AHEAD + this.rng.next() * 3.5);
      this.evx[j] = 0;
      this.evz[j] = -def.speed;
      this.ekind[j] = kind;
      this.ehp[j] = def.minionHp * kr.hp;
      this.espeed[j] = def.speed * kr.speed * (0.88 + this.rng.next() * 0.24);
      this.estate[j] = 1;
      this.egroup[j] = gi;
      this.eflash[j] = 0;
    }
    this.aliveEnemies += n;
    this.groups.push(g);
    this.emit('bossSpawn', b.x, b.z, n, b.id, '');
  }

  private damageBrute(b: Brute, dmg: number): void {
    b.hp -= dmg;
    b.hitT = 0.1;
    this.propHits++;
    if (b.hp > 0) return;
    b.state = 'dead';
    this.stats.kills++;
    this.removeHazards(b.id);
    if (b.boss) {
      const sibling = this.brutes.find((o) => o !== b && o.boss && o.state !== 'dead');
      const coins = b.boss.kind === 'twin' ? Math.round(BOSS_COINS * 0.6) : BOSS_COINS;
      this.stats.coins += coins;
      if (sibling) {
        // a twin fell: the other one goes berserk
        this.emit('bruteDie', b.x, b.z, coins, b.id, 'twin');
        if (!sibling.enraged) {
          sibling.enraged = true;
          sibling.speed *= 1.35;
          sibling.windup *= 0.8;
          if (sibling.boss) sibling.boss = { ...sibling.boss, every: sibling.boss.every * 0.7 };
          this.emit('bossEnrage', sibling.x, sibling.z, 0, sibling.id, '');
        }
        return;
      }
      this.emit('bossDie', b.x, b.z, coins, b.id, '');
      // the swarm breaks when its master falls
      for (const g of this.groups) {
        if (!g.active || g.alive === 0) continue;
        for (let j = g.start; j < g.end; j++) if (this.estate[j] === 1) this.killEnemy(j, true);
      }
      // ...and so do its royal guards
      for (const o of this.brutes) {
        if (!o.guard || o.state === 'dead') continue;
        o.state = 'dead';
        this.stats.kills++;
        this.emit('bruteDie', o.x, o.z, 0, o.id, 'guard');
      }
    } else {
      this.stats.coins += BRUTE_COINS;
      this.emit('bruteDie', b.x, b.z, BRUTE_COINS, b.id, '');
    }
  }

  // ---------------------------------------------------------------- firing

  /**
   * Flank targets: the nearest crate or cage ahead on each side of the lane (index 0 = left,
   * 1 = right), or null. Only used while no enemy is close.
   */
  private flankTargets(): void {
    const ft = this.flank;
    ft[0] = ft[1] = null;
    if (this.threat) return;
    const consider = (x: number, z: number) => {
      if (Math.abs(x) < FLANK_MIN_X) return;
      const ahead = z - this.cz;
      if (ahead < 1.5 || ahead > BULLET_RANGE - 3) return;
      const s = x < 0 ? 0 : 1;
      const cur = ft[s];
      if (!cur || z < cur.z) ft[s] = { x, z };
    };
    for (const c of this.nearCrates) if (c.alive) consider(c.x, c.z);
    for (const c of this.nearCages) if (c.alive) consider(c.x, c.z);
  }

  private fire(dt: number): void {
    if (this.count === 0) return;
    const shotsPerSec = this.count * this.fireRate * this.multishot;
    const k = Math.max(1, shotsPerSec / BULLET_BUDGET);
    const period = k / this.fireRate;
    const dmg = this.damage * k;
    this.flankTargets();
    const flankFrom = Math.max(0.25, this.shape.halfWidth * FLANK_OUTER);
    for (let i = 0; i < this.count; i++) {
      if (this.sAge[i] < 0.35) continue;
      this.sCool[i] -= dt;
      if (this.sCool[i] > 0) continue;
      this.sCool[i] += period * (0.85 + 0.3 * this.rng.next());
      if (this.sCool[i] < 0) this.sCool[i] = period * 0.5;
      const ox = this.sx[i] + 0.13;
      const oz = this.sz[i] + 0.5;
      // outer ranks angle their fire at a crate / cage on their side when nothing is close
      let a0 = 0;
      const off = this.sx[i] - this.cx;
      if (Math.abs(off) > flankFrom) {
        const t = this.flank[off < 0 ? 0 : 1];
        if (t && t.z - oz > 1 && Math.abs(t.x - ox) <= FLANK_REACH) {
          const a = Math.atan2(t.x - ox, t.z - oz);
          if (Math.abs(a) < FLANK_MAX_ANGLE) a0 = a;
        }
      }
      for (let m = 0; m < this.multishot; m++) {
        const ang = a0 + (this.multishot === 1 ? 0 : (m / (this.multishot - 1) - 0.5) * 0.16);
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
    this.nearCages.length = 0;
    for (const c of this.cages) if (c.alive && c.z > zMin && c.z < zMax) this.nearCages.push(c);
  }

  private updateBullets(dt: number, interact = true): void {
    this.collectNearProps();
    if (!interact) {
      this.nearCrates.length = 0;
      this.nearGates.length = 0;
      this.nearCages.length = 0;
    }
    let n = this.bCount;
    let i = 0;
    const candT = this.candT;
    const candJ = this.candJ;
    while (i < n) {
      const x0 = this.bx[i];
      const z0 = this.bz[i];
      const dx = this.bvx[i] * dt;
      const dz = this.bvz[i] * dt;

      // ---- first solid prop along the segment ----
      let bestT = 2;
      let hitType = 0; // 1 crate, 2 gate, 3 cage, 4 barrel, 5 brute
      let hitRef: Crate | Gate | Cage | Barrel | Brute | null = null;
      let hitSide = 0;
      for (let k = 0; k < this.nearCrates.length; k++) {
        const c = this.nearCrates[k];
        if (!c.alive || Math.abs(c.z - z0) > 3) continue;
        const t = segAabb(x0, z0, dx, dz, c.x - CRATE_HW - BULLET_R, c.x + CRATE_HW + BULLET_R, c.z - CRATE_HD, c.z + CRATE_HD);
        if (t >= 0 && t < bestT) {
          bestT = t;
          hitType = 1;
          hitRef = c;
        }
      }
      for (let k = 0; k < this.nearCages.length; k++) {
        const c = this.nearCages[k];
        if (!c.alive || Math.abs(c.z - z0) > 3) continue;
        const t = segAabb(x0, z0, dx, dz, c.x - CAGE_HW - BULLET_R, c.x + CAGE_HW + BULLET_R, c.z - CAGE_HD, c.z + CAGE_HD);
        if (t >= 0 && t < bestT) {
          bestT = t;
          hitType = 3;
          hitRef = c;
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
            hitType = 2;
            hitRef = g;
            hitSide = s;
          }
        }
      }
      for (let k = 0; interact && k < this.barrels.length; k++) {
        const b = this.barrels[k];
        if (!b.alive || Math.abs(b.z - z0) > 3) continue;
        const t = segCircle(x0, z0, dx, dz, b.x, b.z, BARREL_R + BULLET_R);
        if (t >= 0 && t < bestT) {
          bestT = t;
          hitType = 4;
          hitRef = b;
        }
      }
      for (let k = 0; interact && k < this.brutes.length; k++) {
        const b = this.brutes[k];
        if (b.state === 'dead' || Math.abs(b.z - z0) > b.r + 3) continue;
        const t = segCircle(x0, z0, dx, dz, b.x, b.z, b.r + BULLET_R);
        if (t >= 0 && t < bestT) {
          bestT = t;
          hitType = 5;
          hitRef = b;
        }
      }

      // ---- enemies along the segment (piercing) ----
      let rem = this.bdmg[i];
      let nCand = 0;
      const len2 = dx * dx + dz * dz;
      const R = BULLET_R + 0.36;
      const minX = Math.min(x0, x0 + dx) - R;
      const maxX = Math.max(x0, x0 + dx) + R;
      const minZ = Math.min(z0, z0 + dz) - R;
      const maxZ = Math.max(z0, z0 + dz) + R;
      const ix0 = Math.max(0, Math.floor((minX - GRID_X0) / GRID_CELL));
      const ix1 = Math.min(GRID_NX - 1, Math.floor((maxX - GRID_X0) / GRID_CELL));
      const iz0 = Math.max(0, Math.floor((minZ - this.gridZ0) / GRID_CELL));
      const iz1 = Math.min(GRID_NZ - 1, Math.floor((maxZ - this.gridZ0) / GRID_CELL));
      for (let iz = iz0; iz <= iz1; iz++) {
        for (let ix = ix0; ix <= ix1; ix++) {
          const c = iz * GRID_NX + ix;
          for (let q = this.cellStart[c]; q < this.cellStart[c + 1]; q++) {
            const j = this.cellItems[q];
            if (this.estate[j] !== 1) continue;
            const rx = this.ex[j] - x0;
            const rz = this.ez[j] - z0;
            let t = (rx * dx + rz * dz) / len2;
            t = t < 0 ? 0 : t > 1 ? 1 : t;
            const px = x0 + dx * t - this.ex[j];
            const pz = z0 + dz * t - this.ez[j];
            const rr = ENEMY_KINDS[this.ekind[j]].r + BULLET_R;
            if (px * px + pz * pz > rr * rr || t > bestT) continue;
            // insertion sort by t
            if (nCand < MAX_CAND) {
              let p = nCand++;
              while (p > 0 && candT[p - 1] > t) {
                candT[p] = candT[p - 1];
                candJ[p] = candJ[p - 1];
                p--;
              }
              candT[p] = t;
              candJ[p] = j;
            }
          }
        }
      }
      let spent = false;
      for (let p = 0; p < nCand; p++) {
        const j = candJ[p];
        if (this.estate[j] !== 1) continue;
        const take = Math.min(rem, this.ehp[j]);
        this.ehp[j] -= take;
        rem -= take;
        this.eflash[j] = 0.12;
        this.enemyHits++;
        if (this.hitCount < HIT_CAP) {
          const o = this.hitCount++ * 2;
          this.hitBuf[o] = this.ex[j];
          this.hitBuf[o + 1] = this.ez[j];
        }
        if (this.ehp[j] <= 1e-4) this.killEnemy(j, true);
        if (rem <= 1e-4) {
          spent = true;
          break;
        }
      }

      let alive = !spent;
      if (alive && hitRef) {
        switch (hitType) {
          case 1:
            this.damageCrate(hitRef as Crate, rem);
            break;
          case 2:
            this.damageGate((hitRef as Gate).sides[hitSide], rem);
            break;
          case 3:
            this.damageCage(hitRef as Cage, rem);
            break;
          case 4:
            this.damageBarrel(hitRef as Barrel, rem);
            break;
          case 5:
            this.damageBrute(hitRef as Brute, rem);
            break;
        }
        alive = false;
      }
      if (alive) {
        this.bx[i] = x0 + dx;
        this.bz[i] = z0 + dz;
        this.bdmg[i] = rem;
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
        const [jx, jz] = this.joinPoint(c.x);
        const added = this.addSoldiers(c.value, jx, jz, false);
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

  private damageCage(c: Cage, dmg: number): void {
    c.hp -= dmg;
    c.hitT = 0.1;
    this.propHits++;
    if (c.hp > 0) return;
    c.alive = false;
    const [jx, jz] = this.joinPoint(c.x);
    const added = this.addSoldiers(c.value, jx, jz, false);
    this.stats.rescued += added;
    this.emit('cageBreak', c.x, c.z, added, c.id, '');
    this.emit('join', c.x, c.z, added, c.id, 'cage');
  }

  private damageBarrel(b: Barrel, dmg: number): void {
    b.hp -= dmg;
    b.hitT = 0.1;
    this.propHits++;
    if (b.hp <= 0 && b.fuse < 0) b.fuse = 0;
  }

  private explode(x: number, z: number): void {
    this.emit('explode', x, z, EXPLOSION_R, -1, '');
    const r2 = EXPLOSION_R * EXPLOSION_R;
    for (const g of this.groups) {
      if (g.alive === 0) continue;
      if (!g.active && (g.z1 < z - EXPLOSION_R || g.z0 > z + EXPLOSION_R)) continue;
      for (let j = g.start; j < g.end; j++) {
        if (this.estate[j] === 2) continue;
        const dx = this.ex[j] - x;
        const dz = this.ez[j] - z;
        if (dx * dx + dz * dz < r2) this.killEnemy(j, true);
      }
    }
    for (const b of this.brutes) {
      if (b.state === 'dead') continue;
      if (Math.hypot(b.x - x, b.z - z) < EXPLOSION_R + b.r) this.damageBrute(b, 30);
    }
    for (const b of this.barrels) {
      if (!b.alive || b.fuse >= 0) continue;
      if (Math.hypot(b.x - x, b.z - z) < EXPLOSION_R) b.fuse = 0.12;
    }
  }

  private updateProps(dt: number): void {
    for (const c of this.nearCrates) if (c.hitT > 0) c.hitT -= dt;
    for (const c of this.nearCages) if (c.hitT > 0) c.hitT -= dt;
    for (const g of this.nearGates) for (const s of g.sides) if (s.hitT > 0) s.hitT -= dt;
    for (const b of this.barrels) {
      if (!b.alive) continue;
      if (b.hitT > 0) b.hitT -= dt;
      if (b.fuse >= 0) {
        b.fuse -= dt;
        if (b.fuse <= 0) {
          b.alive = false;
          this.explode(b.x, b.z);
        }
      }
    }
  }

  private damageGate(side: GateSide, dmg: number): void {
    side.hitT = 0.1;
    this.propHits++;
    if (side.kind !== 'add' || side.perHit <= 0 || side.value >= side.max) return;
    side.progress += dmg;
    while (side.progress >= side.perHit && side.value < side.max) {
      side.progress -= side.perHit;
      side.value++;
    }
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
      this.hazards.length = 0; // pending charges / bombs fizzle
      this.emit('lose', this.cx, this.cz, 0, -1, '');
    } else if (this.cz >= this.level.length && !this.brutes.some((b) => b.boss && b.state !== 'dead')) {
      this.state = 'won';
      this.emit('win', this.cx, this.cz, this.count, -1, '');
    }
  }

  protected emit(type: SimEventType, x: number, z: number, value: number, id: number, tag: string): void {
    if (this.events.length < 2048) this.events.push({ type, x, z, value, id, tag });
  }
}

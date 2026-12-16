import { botTarget } from './sim/bot';
import { BASE_DAMAGE, BASE_FIRE_RATE, LANE_HALF } from './sim/constants';
import { generateLevel } from './sim/level';
import { Sim } from './sim/sim';
import type { SimEvent } from './sim/types';
import { GameRenderer } from './render/renderer';
import { Hud } from './ui/hud';
import { Input } from './ui/input';

type Mode = 'menu' | 'playing' | 'result';

const SAVE_KEY = 'bridge-blitz-save-v1';

interface SaveData {
  level: number;
}

function loadSave(): SaveData {
  try {
    const raw = localStorage.getItem(SAVE_KEY);
    if (raw) {
      const d = JSON.parse(raw) as Partial<SaveData>;
      return { level: Math.max(1, Math.floor(Number(d.level) || 1)) };
    }
  } catch {
    /* storage unavailable */
  }
  return { level: 1 };
}

function storeSave(d: SaveData): void {
  try {
    localStorage.setItem(SAVE_KEY, JSON.stringify(d));
  } catch {
    /* storage unavailable */
  }
}

const POWERUP_TEXT: Record<string, string> = {
  rate: 'RAPID FIRE!',
  power: 'POWER UP!',
  multi: 'MULTI SHOT!',
};

/** Top-level orchestrator: game loop, mode switching, wiring sim <-> renderer <-> HUD. */
export class Game {
  readonly renderer: GameRenderer;
  readonly hud: Hud;
  readonly input: Input;
  sim!: Sim;
  mode: Mode = 'menu';
  private save: SaveData;
  private time = 0;
  private last = 0;
  private resultDelay = -1;
  private pendingResult: boolean | null = null;
  private hintShown = false;
  /** When true the built-in bot steers (debug / attract mode: `?auto=1`). */
  autopilot = false;

  constructor(canvas: HTMLCanvasElement, uiRoot: HTMLElement, inputRoot: HTMLElement) {
    this.renderer = new GameRenderer(canvas);
    this.hud = new Hud(uiRoot);
    this.input = new Input(inputRoot);
    this.save = loadSave();
    const params = new URLSearchParams(location.search);
    const forced = Number(params.get('level'));
    if (forced >= 1) this.save.level = Math.floor(forced);
    this.autopilot = params.get('auto') === '1';

    this.hud.onPlay = () => this.play();
    // progress is saved the moment a level is won, so "next" just loads the saved level
    this.hud.onNext = () => {
      this.loadLevel(this.save.level);
      this.play();
    };
    this.hud.onRetry = () => {
      this.loadLevel(this.save.level);
      this.play();
    };
    window.addEventListener('resize', () => this.renderer.resize());
    window.addEventListener('keydown', (e) => {
      if (e.code !== 'Space' && e.code !== 'Enter') return;
      if (e.repeat) return;
      if (this.mode === 'menu' || (this.mode === 'result' && this.pendingResult === null)) {
        if (this.hud.confirm()) e.preventDefault();
      }
    });
  }

  get level(): number {
    return this.save.level;
  }

  start(): void {
    this.loadLevel(this.save.level);
    this.hud.showStart(this.save.level);
    requestAnimationFrame(this.tick);
  }

  loadLevel(n: number): void {
    const def = generateLevel(n);
    this.sim = new Sim(def, { startSoldiers: 5, fireRate: BASE_FIRE_RATE, damage: BASE_DAMAGE }, n * 31 + 7);
    this.renderer.setSim(this.sim);
    this.input.reset();
    this.input.enabled = false;
    this.hud.setLevel(n);
    this.hud.hideResult();
    this.hud.showHint(false);
    this.hud.clearFx();
    this.resultDelay = -1;
    this.pendingResult = null;
    this.mode = 'menu';
  }

  play(): void {
    if (this.mode === 'playing') return;
    this.hud.hideStart();
    this.hud.hideResult();
    this.mode = 'playing';
    this.input.enabled = true;
    if (!this.hintShown && this.save.level === 1) {
      this.hintShown = true;
      this.hud.showHint(true);
    }
  }

  private readonly tick = (now: number): void => {
    const dt = this.last ? Math.min(0.1, (now - this.last) / 1000) : 1 / 60;
    this.last = now;
    this.time += dt;
    this.update(dt);
    requestAnimationFrame(this.tick);
  };

  /** Advances the game by dt seconds (also used by automated tests). */
  update(dt: number): void {
    const sim = this.sim;
    if (this.mode !== 'menu') {
      this.input.worldPerPx = ((LANE_HALF * 2) / this.renderer.lanePixelWidth(sim)) * 1.2;
      const steps = Math.max(1, Math.ceil(dt * 60 - 0.01));
      const h = dt / steps;
      for (let i = 0; i < steps; i++) {
        if (this.autopilot && sim.state === 'running') this.input.targetX = botTarget(sim);
        this.input.update(h, sim.maxCx());
        sim.step(h, { targetX: this.input.targetX });
      }
      if (this.input.dragging || Math.abs(this.input.targetX) > 0.5) this.hud.showHint(false);
    }
    this.processEvents(sim.events);
    this.renderer.consumeBuffers(sim);
    sim.events.length = 0;
    sim.deathCount = 0;
    sim.hitCount = 0;
    sim.shotsFired = 0;
    sim.propHits = 0;
    sim.enemyHits = 0;

    if (this.resultDelay >= 0) {
      this.resultDelay -= dt;
      if (this.resultDelay < 0 && this.pendingResult !== null) {
        this.hud.showResult({
          won: this.pendingResult,
          level: sim.level.index,
          survivors: sim.count,
          crates: sim.stats.cratesBroken,
        });
        this.pendingResult = null;
      }
    }

    this.renderer.frame(sim, dt, this.time);
    this.updateHud();
  }

  /** Debug helper: advances the simulation quickly without rendering every frame. */
  fastForward(seconds: number): void {
    const sim = this.sim;
    if (this.mode === 'menu') this.play();
    const h = 1 / 60;
    for (let t = 0; t < seconds && sim.state === 'running'; t += h) {
      if (this.autopilot) this.input.targetX = botTarget(sim);
      this.input.update(h, sim.maxCx());
      sim.step(h, { targetX: this.input.targetX });
      // keep only the events that change the game flow
      const flow = sim.events.filter((e) => e.type === 'win' || e.type === 'lose');
      sim.events.length = 0;
      sim.deathCount = 0;
      sim.hitCount = 0;
      if (flow.length) this.processEvents(flow);
    }
  }

  private processEvents(events: readonly SimEvent[]): void {
    if (events.length === 0) return;
    this.renderer.handleEvents(events);
    for (const e of events) {
      switch (e.type) {
        case 'join': {
          if (e.value <= 0 || e.tag === 'cage') break;
          const p = this.renderer.project(e.x, 1.4, e.z);
          if (p.visible) this.hud.floatText(`+${e.value}`, p.x, p.y, 'blue');
          break;
        }
        case 'powerup': {
          const p = this.renderer.project(e.x, 1.6, e.z);
          if (p.visible) this.hud.floatText(POWERUP_TEXT[e.tag] ?? 'POWER UP!', p.x, p.y, 'gold big');
          break;
        }
        case 'cageBreak': {
          const p = this.renderer.project(e.x, 2.4, e.z);
          if (p.visible) this.hud.floatText(`+${e.value} 구출!`, p.x, p.y, 'green big');
          break;
        }
        case 'bruteDie': {
          const p = this.renderer.project(e.x, 2.6, e.z);
          if (p.visible) this.hud.floatText('KO!', p.x, p.y, 'gold big');
          break;
        }
        case 'wave':
          this.hud.banner(e.value >= 400 ? '대군이 몰려온다!' : '적 출현!');
          break;
        case 'gatePass': {
          const p = this.renderer.project(e.x, 2.2, e.z);
          const txt = e.value >= 0 ? `+${e.value}` : `${e.value}`;
          if (p.visible) this.hud.floatText(txt, p.x, p.y, e.value >= 0 ? 'blue big' : 'red big');
          break;
        }
        case 'win':
          this.mode = 'result';
          this.input.enabled = false;
          this.pendingResult = true;
          this.resultDelay = 1.2;
          this.hud.showHint(false);
          this.save.level = this.sim.level.index + 1;
          storeSave(this.save);
          break;
        case 'lose':
          this.mode = 'result';
          this.input.enabled = false;
          this.pendingResult = false;
          this.resultDelay = 1.0;
          this.hud.showHint(false);
          this.renderer.shake(0.6);
          break;
        default:
          break;
      }
    }
  }

  private updateHud(): void {
    const sim = this.sim;
    this.hud.setProgress(sim.progress);
    const front = sim.cz + sim.shape.halfDepth * 0.2;
    const p = this.renderer.project(sim.cx, 1.9, front);
    this.hud.setCount(sim.count, p.x, p.y, p.visible);
  }
}

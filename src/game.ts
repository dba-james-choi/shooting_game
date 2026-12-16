import { haptic, Sfx } from './audio/sfx';
import { buyUpgrade, levelReward, loadSave, simConfig, storeSave, type SaveData, type UpgradeId } from './meta';
import { botTarget } from './sim/bot';
import { LANE_HALF } from './sim/constants';
import { generateLevel } from './sim/level';
import { Sim } from './sim/sim';
import type { SimEvent } from './sim/types';
import { GameRenderer } from './render/renderer';
import { Hud, type ResultInfo } from './ui/hud';
import { Input } from './ui/input';

export type Mode = 'menu' | 'playing' | 'paused' | 'result';

const POWERUP_TEXT: Record<string, string> = {
  rate: 'RAPID FIRE!',
  power: 'POWER UP!',
  multi: 'MULTI SHOT!',
};

/** Top-level orchestrator: game loop, mode switching, wiring sim <-> renderer <-> HUD <-> audio. */
export class Game {
  readonly renderer: GameRenderer;
  readonly hud: Hud;
  readonly input: Input;
  readonly sfx = new Sfx();
  sim!: Sim;
  mode: Mode = 'menu';
  save: SaveData;
  /** When true the built-in bot steers (debug / attract mode: `?auto=1`). */
  autopilot = false;
  private time = 0;
  private last = 0;
  private resultDelay = -1;
  private pendingResult: boolean | null = null;
  private hintShown = false;
  private readonly forcedLevel: number;
  /** Level the player is on. `save.level` is the furthest level unlocked (a ?level=N override is not saved). */
  private current: number;
  // adaptive quality
  private perfAcc = 0;
  private perfFrames = 0;
  private perfSlow = 0;

  constructor(canvas: HTMLCanvasElement, uiRoot: HTMLElement, inputRoot: HTMLElement) {
    this.renderer = new GameRenderer(canvas);
    this.hud = new Hud(uiRoot);
    this.input = new Input(inputRoot);
    this.save = loadSave();
    const params = new URLSearchParams(location.search);
    this.forcedLevel = Math.floor(Number(params.get('level')) || 0);
    this.current = this.forcedLevel >= 1 ? this.forcedLevel : this.save.level;
    this.autopilot = params.get('auto') === '1';
    const q = params.get('quality');
    if (q === 'low') this.renderer.setQuality(0);
    else if (q === 'medium') this.renderer.setQuality(1);
    else if (q !== 'high' && window.matchMedia?.('(pointer: coarse)').matches) {
      // phones/tablets start at medium; adaptive quality can still step down further
      this.renderer.setQuality(1);
    }
    this.sfx.setMuted(this.save.muted);
    this.hud.setMuted(this.save.muted);
    this.bindUi();
  }

  private bindUi(): void {
    const hud = this.hud;
    hud.onPlay = () => {
      this.sfx.unlock();
      this.sfx.click();
      this.play();
    };
    hud.onNext = () => {
      this.sfx.click();
      this.loadLevel(this.current);
      this.play();
    };
    hud.onRetry = () => {
      this.sfx.click();
      this.loadLevel(this.current);
      this.play();
    };
    hud.onMenu = () => {
      this.sfx.click();
      this.toMenu();
    };
    hud.onPause = () => this.pause();
    hud.onResume = () => this.resume();
    hud.onRestart = () => {
      this.sfx.click();
      this.loadLevel(this.sim.level.index);
      this.play();
    };
    hud.onToggleSound = () => {
      this.sfx.unlock();
      this.save.muted = !this.save.muted;
      this.sfx.setMuted(this.save.muted);
      hud.setMuted(this.save.muted);
      storeSave(this.save);
      this.sfx.click();
    };
    hud.onBuy = (id) => this.buy(id);

    window.addEventListener('resize', () => this.renderer.resize());
    window.addEventListener('keydown', (e) => {
      if (e.repeat) return;
      if (e.code === 'Escape' || e.code === 'KeyP') {
        if (this.mode === 'playing') this.pause();
        else if (this.mode === 'paused') this.resume();
        return;
      }
      if (e.code !== 'Space' && e.code !== 'Enter') return;
      // a focused button handles Enter/Space itself (e.g. a shop card)
      if ((e.target as HTMLElement | null)?.closest?.('button')) return;
      if (this.mode === 'playing' || (this.mode === 'result' && this.pendingResult !== null)) return;
      this.sfx.unlock();
      if (this.hud.confirm()) e.preventDefault();
    });
    document.addEventListener('visibilitychange', () => {
      if (document.hidden && this.mode === 'playing') this.pause();
    });
    window.addEventListener('pointerdown', () => this.sfx.unlock(), { once: true });
  }

  get level(): number {
    return this.current;
  }

  start(): void {
    this.toMenu();
    requestAnimationFrame(this.tick);
  }

  toMenu(): void {
    this.loadLevel(this.current);
    this.hud.renderShop(this.save);
    this.hud.setCoins(this.save.coins);
    this.hud.showStart(this.current);
    this.sfx.resume();
  }

  loadLevel(n: number): void {
    const def = generateLevel(n);
    this.sim = new Sim(def, simConfig(this.save), n * 31 + 7);
    this.renderer.setSim(this.sim);
    this.input.reset();
    this.input.enabled = false;
    this.hud.setLevel(n);
    this.hud.hideResult();
    this.hud.hidePause();
    this.hud.showHint(false);
    this.hud.setBoss(null);
    this.hud.clearFx();
    this.resultDelay = -1;
    this.pendingResult = null;
    this.mode = 'menu';
  }

  play(): void {
    if (this.mode === 'playing') return;
    // audio may have been suspended by a pause (e.g. pause -> restart)
    this.sfx.unlock();
    this.hud.hideStart();
    this.hud.hideResult();
    this.hud.hidePause();
    this.mode = 'playing';
    this.input.enabled = true;
    this.hud.banner(this.sim.level.boss ? `LEVEL ${this.sim.level.index} · BOSS!` : `LEVEL ${this.sim.level.index}`);
    if (!this.hintShown && this.sim.level.index === 1) {
      this.hintShown = true;
      this.hud.showHint(true);
    }
  }

  pause(): void {
    if (this.mode !== 'playing') return;
    this.mode = 'paused';
    this.input.enabled = false;
    this.hud.showPause();
    this.sfx.suspend();
  }

  resume(): void {
    if (this.mode !== 'paused') return;
    this.sfx.unlock();
    this.hud.hidePause();
    this.mode = 'playing';
    this.input.enabled = true;
    this.input.reset(this.sim.cx);
  }

  private buy(id: UpgradeId): void {
    if (!buyUpgrade(this.save, id)) return;
    this.sfx.unlock();
    this.sfx.coin();
    storeSave(this.save);
    this.hud.renderShop(this.save);
    this.hud.flashCard(id);
    this.hud.setCoins(this.save.coins);
    // rebuild the preview so the new start squad is visible right away
    this.loadLevel(this.current);
    this.hud.focusCard(id);
  }

  private readonly tick = (now: number): void => {
    const dt = this.last ? Math.min(0.1, (now - this.last) / 1000) : 1 / 60;
    this.last = now;
    if (dt > 0) {
      this.time += dt;
      this.update(dt);
      this.trackPerformance(dt);
    }
    requestAnimationFrame(this.tick);
  };

  /** Advances the game by dt seconds (also used by automated tests). */
  update(dt: number): void {
    if (!(dt >= 0)) return; // NaN / negative frames would poison the camera smoothing
    const sim = this.sim;
    if (this.mode === 'playing' || this.mode === 'result') {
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
    this.sfx.shots(sim.shotsFired);
    this.sfx.kills(sim.deathCount);
    this.renderer.consumeBuffers(sim);
    sim.events.length = 0;
    sim.deathCount = 0;
    sim.hitCount = 0;
    sim.shotsFired = 0;
    sim.propHits = 0;
    sim.enemyHits = 0;

    if (this.resultDelay >= 0) {
      this.resultDelay -= dt;
      if (this.resultDelay < 0 && this.pendingResult !== null) this.showResult(this.pendingResult);
    }

    this.renderer.frame(sim, this.mode === 'paused' ? 0 : dt, this.time);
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
      sim.shotsFired = 0;
      sim.propHits = 0;
      sim.enemyHits = 0;
      if (flow.length) this.processEvents(flow);
    }
  }

  private finishLevel(won: boolean): void {
    const sim = this.sim;
    this.mode = 'result';
    this.input.enabled = false;
    this.pendingResult = won;
    this.resultDelay = won ? 1.3 : 1.0;
    this.hud.showHint(false);
    const reward = levelReward(sim.level.index, won, sim.stats.coins, sim.count);
    this.save.coins += reward.total;
    if (won) {
      this.current = sim.level.index + 1;
      // only in-order progress unlocks levels (a ?level=N jump ahead doesn't skip the ones between)
      if (sim.level.index === this.save.level) {
        this.save.level = this.current;
        this.save.best = Math.max(this.save.best, this.current);
      }
    }
    storeSave(this.save);
    // snapshot what the result screen shows, so it matches the reward exactly
    this.lastResult = { won, level: sim.level.index, survivors: sim.count, kills: sim.stats.kills, reward };
  }

  private lastResult: ResultInfo | null = null;

  private showResult(won: boolean): void {
    const sim = this.sim;
    this.hud.showResult(
      this.lastResult ?? {
        won,
        level: sim.level.index,
        survivors: sim.count,
        kills: sim.stats.kills,
        reward: levelReward(sim.level.index, won, sim.stats.coins, sim.count),
      },
    );
    this.hud.setCoins(this.save.coins);
    this.hud.renderShop(this.save);
    this.pendingResult = null;
  }

  private processEvents(events: readonly SimEvent[]): void {
    if (events.length === 0) return;
    this.renderer.handleEvents(events);
    let soldierDeaths = 0;
    for (const e of events) {
      switch (e.type) {
        case 'crateBreak':
          this.sfx.crate();
          break;
        case 'join': {
          if (e.value <= 0) break;
          this.sfx.join();
          if (e.tag === 'cage') break;
          const p = this.renderer.project(e.x, 1.4, e.z);
          if (p.visible) this.hud.floatText(`+${e.value}`, p.x, p.y, 'blue');
          break;
        }
        case 'powerup': {
          this.sfx.powerup();
          const p = this.renderer.project(e.x, 1.6, e.z);
          if (p.visible) this.hud.floatText(POWERUP_TEXT[e.tag] ?? 'POWER UP!', p.x, p.y, 'gold big');
          break;
        }
        case 'cageBreak': {
          this.sfx.powerup();
          const p = this.renderer.project(e.x, 2.4, e.z);
          if (p.visible) this.hud.floatText(`+${e.value} 구출!`, p.x, p.y, 'green big');
          break;
        }
        case 'gatePass': {
          this.sfx.gate(e.value >= 0);
          const p = this.renderer.project(e.x, 2.2, e.z);
          const txt = e.value >= 0 ? `+${e.value}` : `${e.value}`;
          if (p.visible) this.hud.floatText(txt, p.x, p.y, e.value >= 0 ? 'blue big' : 'red big');
          if (e.value < 0) haptic(40);
          break;
        }
        case 'soldierDie':
          soldierDeaths++;
          break;
        case 'explode':
          this.sfx.explode();
          haptic(35);
          break;
        case 'bruteSmash':
          this.sfx.smash();
          haptic(60);
          break;
        case 'bruteDie': {
          this.sfx.explode();
          const p = this.renderer.project(e.x, 2.6, e.z);
          if (p.visible) this.hud.floatText('KO!', p.x, p.y, 'gold big');
          break;
        }
        case 'bossSpawn':
          this.sfx.bossRoar();
          break;
        case 'bossDie': {
          this.sfx.explode();
          this.sfx.win();
          haptic(120);
          this.renderer.shake(1);
          this.hud.banner('BOSS 격파!');
          break;
        }
        case 'wave':
          this.sfx.wave();
          this.hud.banner(e.value >= 400 ? '대군이 몰려온다!' : '적 출현!');
          break;
        case 'win':
          this.sfx.win();
          this.finishLevel(true);
          break;
        case 'lose':
          this.sfx.lose();
          haptic(150);
          this.renderer.shake(0.6);
          this.finishLevel(false);
          break;
        default:
          break;
      }
    }
    if (soldierDeaths) this.sfx.soldierDown(soldierDeaths);
  }

  private updateHud(): void {
    const sim = this.sim;
    this.hud.setProgress(sim.progress);
    const front = sim.cz + sim.shape.halfDepth * 0.2;
    const p = this.renderer.project(sim.cx, 1.9, front);
    this.hud.setCount(sim.count, p.x, p.y, p.visible);
    if (this.mode === 'playing') this.hud.setCoins(this.save.coins + Math.round(sim.stats.coins * 0.15));
    let boss: number | null = null;
    if (this.mode === 'playing' || this.mode === 'paused') {
      for (const b of sim.brutes) {
        if (b.boss && b.state !== 'idle' && b.state !== 'dead') boss = b.hp / b.maxHp;
      }
    }
    this.hud.setBoss(boss);
  }

  /** Drops render quality when frames are consistently slow (mobile GPUs). */
  private trackPerformance(dt: number): void {
    if (this.mode !== 'playing') return;
    this.perfAcc += dt;
    this.perfFrames++;
    if (this.perfAcc < 2) return;
    const avg = this.perfAcc / this.perfFrames;
    this.perfAcc = 0;
    this.perfFrames = 0;
    if (avg > 1 / 42) this.perfSlow++;
    else this.perfSlow = 0;
    if (this.perfSlow >= 2 && this.renderer.quality > 0) {
      this.renderer.setQuality(this.renderer.quality - 1);
      this.perfSlow = 0;
    }
  }
}

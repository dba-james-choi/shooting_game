import { UPGRADES, type SaveData, type UpgradeId, type Reward } from '../meta';

export interface ResultInfo {
  won: boolean;
  level: number;
  survivors: number;
  kills: number;
  reward: Reward;
  /** The run used its revive: kill coins earned before it were paid out at that point. */
  revived?: boolean;
}

const ICONS: Record<UpgradeId, string> = {
  squad:
    '<svg viewBox="0 0 24 24"><path d="M12 3C7.6 3 4 6.4 4 10.6V13h16v-2.4C20 6.4 16.4 3 12 3z" fill="#5aa2ff"/><rect x="3" y="12.5" width="18" height="2.6" rx="1.3" fill="#2353c4"/><rect x="6.5" y="15.5" width="11" height="4" rx="2" fill="#7ef6ff"/></svg>',
  rate: '<svg viewBox="0 0 24 24"><path d="M13.5 2 5 13.5h5.5L9 22l9.5-12.5H13z" fill="#ffd23f" stroke="#a86b00" stroke-width="1.2" stroke-linejoin="round"/></svg>',
  power:
    '<svg viewBox="0 0 24 24"><path d="M12 1.8l2.3 5.4 5.6-2.1-2.4 5.4 5 3.1-5.8 1.2.6 5.9-4.6-3.7-4.4 3.9.4-5.9-5.9-1L7 10.7 4.4 5.3l5.6 1.9z" fill="#ff6a2b" stroke="#9c2a00" stroke-width="1"/><circle cx="12" cy="12" r="3.2" fill="#ffd23f"/></svg>',
};

const COIN = '<i class="coin"></i>';

function el<T extends HTMLElement = HTMLElement>(root: ParentNode, sel: string): T {
  const e = root.querySelector(sel);
  if (!e) throw new Error(`missing element ${sel}`);
  return e as T;
}

const fmt = (n: number): string => {
  if (n >= 1e9) return `${(n / 1e9).toFixed(1)}B`;
  if (n >= 1e6) return `${(n / 1e6).toFixed(n >= 1e7 ? 0 : 1)}M`;
  if (n >= 1e5) return `${Math.floor(n / 1e3)}k`;
  return Math.floor(n).toLocaleString('en-US');
};

/** DOM overlay: top bar, squad counter, floating texts, menus and shop. */
export class Hud {
  onPlay: () => void = () => {};
  onNext: () => void = () => {};
  onRetry: () => void = () => {};
  onMenu: () => void = () => {};
  onBuy: (id: UpgradeId) => void = () => {};
  onPause: () => void = () => {};
  onResume: () => void = () => {};
  onRestart: () => void = () => {};
  onToggleSound: () => void = () => {};
  onToggleMusic: () => void = () => {};
  onRevive: () => void = () => {};
  onSkipRevive: () => void = () => {};

  /** True while a menu / result / pause overlay covers the game. */
  overlayOpen = true;

  private readonly root: HTMLElement;
  private readonly levelEl: HTMLElement;
  private readonly fill: HTMLElement;
  private readonly count: HTMLElement;
  private readonly fx: HTMLElement;
  private readonly start: HTMLElement;
  private readonly result: HTMLElement;
  private readonly pause: HTMLElement;
  private readonly revive: HTMLElement;
  private readonly hint: HTMLElement;
  private readonly bannerEl: HTMLElement;
  private readonly coinsEl: HTMLElement;
  private readonly bossEl: HTMLElement;
  private readonly bossFill: HTMLElement;
  private readonly pauseBtn: HTMLElement;
  private lastCount = -1;
  private lastCoins = -1;

  constructor(root: HTMLElement) {
    this.root = root;
    root.innerHTML = `
      <div class="topbar">
        <div class="pill level">LEVEL <b data-level>1</b></div>
        <div class="progress"><div class="fill"></div><div class="flag">FINISH</div></div>
        <div class="pill coins">${COIN}<b data-coins>0</b></div>
        <button class="icon-btn interactive" data-pause aria-label="일시정지">II</button>
      </div>
      <div class="bossbar hidden" data-boss><span data-boss-name>BOSS</span><div class="track"><div class="fill"></div></div></div>
      <div class="squad-count" data-count>0</div>
      <div class="fx-layer"></div>
      <div class="banner hidden" data-banner></div>
      <div class="hint hidden"><div class="hand">👆</div><span>좌우로 드래그해서 이동</span></div>
      <div class="overlay start">
        <div class="corner-btns">
          <button class="icon-btn music interactive" data-music aria-label="배경음악">🎵</button>
          <button class="icon-btn sound interactive" data-sound aria-label="효과음">🔊</button>
        </div>
        <div class="logo"><span class="l1">BRIDGE</span><span class="l2">BLITZ</span></div>
        <p class="tagline">분대를 키우고, 몰려오는 무리를 막아라!</p>
        <div class="start-meta">
          <div class="start-level">LEVEL <b data-start-level>1</b></div>
          <div class="pill coins big">${COIN}<b data-start-coins>0</b></div>
        </div>
        <div class="shop" data-shop></div>
        <button class="btn play interactive" data-play>PLAY</button>
        <p class="controls">드래그 / ← → / A D 로 좌우 이동 · 사격은 자동</p>
      </div>
      <div class="overlay result hidden">
        <div class="result-title" data-result-title></div>
        <div class="result-stats" data-result-stats></div>
        <div class="reward" data-reward></div>
        <button class="btn interactive" data-result-btn></button>
        <button class="link-btn interactive" data-result-menu>업그레이드 / 메뉴</button>
      </div>
      <div class="overlay pause hidden">
        <div class="result-title">일시정지</div>
        <button class="btn interactive" data-resume>계속하기</button>
        <button class="btn secondary interactive" data-restart>처음부터</button>
        <button class="link-btn interactive" data-pause-menu>메뉴로</button>
        <div class="row-btns">
          <button class="icon-btn music interactive" data-music aria-label="배경음악">🎵</button>
          <button class="icon-btn sound interactive" data-sound aria-label="효과음">🔊</button>
        </div>
      </div>
      <div class="overlay revive hidden">
        <div class="result-title">전멸!</div>
        <div class="revive-ring" data-revive-ring><span data-revive-sec>8</span></div>
        <p class="revive-msg">병사 <b data-revive-n>0</b>명으로 이 자리에서 다시 싸울까요?</p>
        <button class="btn interactive" data-revive-btn>이어하기 <i class="coin"></i><b data-revive-cost>0</b></button>
        <div class="revive-have">보유 코인 <i class="coin"></i><b data-revive-have>0</b><span data-revive-earned></span> · 레벨당 1번</div>
        <button class="link-btn interactive" data-revive-skip>포기하기</button>
      </div>`;
    this.levelEl = el(root, '[data-level]');
    this.fill = el(root, '.progress .fill');
    this.count = el(root, '[data-count]');
    this.fx = el(root, '.fx-layer');
    this.start = el(root, '.overlay.start');
    this.result = el(root, '.overlay.result');
    this.pause = el(root, '.overlay.pause');
    this.revive = el(root, '.overlay.revive');
    this.hint = el(root, '.hint');
    this.bannerEl = el(root, '[data-banner]');
    this.coinsEl = el(root, '[data-coins]');
    this.bossEl = el(root, '[data-boss]');
    this.bossFill = el(this.bossEl, '.fill');
    this.pauseBtn = el(root, '[data-pause]');
    this.bannerEl.addEventListener('animationend', () => this.bannerEl.classList.add('hidden'));

    el(root, '[data-play]').addEventListener('click', () => this.onPlay());
    el(root, '[data-result-btn]').addEventListener('click', () => {
      if (this.result.dataset.won === '1') this.onNext();
      else this.onRetry();
    });
    el(root, '[data-result-menu]').addEventListener('click', () => this.onMenu());
    el(root, '[data-resume]').addEventListener('click', () => this.onResume());
    el(root, '[data-restart]').addEventListener('click', () => this.onRestart());
    el(root, '[data-pause-menu]').addEventListener('click', () => this.onMenu());
    this.pauseBtn.addEventListener('click', () => this.onPause());
    root.querySelectorAll('[data-sound]').forEach((b) => b.addEventListener('click', () => this.onToggleSound()));
    root.querySelectorAll('[data-music]').forEach((b) => b.addEventListener('click', () => this.onToggleMusic()));
    el(root, '[data-revive-btn]').addEventListener('click', () => {
      if (!this.revive.querySelector('[data-revive-btn]')!.classList.contains('disabled')) this.onRevive();
    });
    el(root, '[data-revive-skip]').addEventListener('click', () => this.onSkipRevive());
    el(root, '[data-shop]').addEventListener('click', (e) => {
      const card = (e.target as HTMLElement).closest<HTMLElement>('[data-upg]');
      if (card && !card.classList.contains('disabled')) this.onBuy(card.dataset.upg as UpgradeId);
    });
  }

  private syncOverlay(): void {
    this.overlayOpen = [this.start, this.result, this.pause, this.revive].some((o) => !o.classList.contains('hidden'));
    this.pauseBtn.classList.toggle('hidden', this.overlayOpen);
    // the start menu shows level and coins itself
    this.root.classList.toggle('menu-open', !this.start.classList.contains('hidden'));
  }

  setLevel(n: number): void {
    this.levelEl.textContent = String(n);
    el(this.start, '[data-start-level]').textContent = String(n);
  }

  setProgress(f: number): void {
    this.fill.style.width = `${(f * 100).toFixed(1)}%`;
  }

  setCoins(n: number): void {
    if (n === this.lastCoins) return;
    this.lastCoins = n;
    this.coinsEl.textContent = fmt(n);
    el(this.start, '[data-start-coins]').textContent = fmt(n);
  }

  setBoss(f: number | null, name = 'BOSS'): void {
    this.bossEl.classList.toggle('hidden', f === null);
    this.root.classList.toggle('boss-on', f !== null);
    if (f === null) return;
    this.bossFill.style.width = `${Math.max(0, Math.min(1, f)) * 100}%`;
    const label = el(this.bossEl, '[data-boss-name]');
    if (label.textContent !== name) label.textContent = name;
  }

  setMusicMuted(m: boolean): void {
    this.root.querySelectorAll('[data-music]').forEach((b) => b.classList.toggle('off', m));
  }

  setMuted(m: boolean): void {
    this.root.querySelectorAll('[data-sound]').forEach((b) => {
      b.textContent = m ? '🔇' : '🔊';
      b.classList.toggle('off', m);
    });
  }

  setCount(n: number, x: number, y: number, visible: boolean): void {
    this.count.style.display = visible && n > 0 && !this.overlayOpen ? 'block' : 'none';
    this.count.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translate(-50%, -100%)`;
    if (n !== this.lastCount) {
      if (this.lastCount >= 0) {
        this.count.classList.remove('bump', 'drop');
        void this.count.offsetWidth;
        this.count.classList.add(n > this.lastCount ? 'bump' : 'drop');
      }
      this.count.textContent = String(n);
      this.lastCount = n;
    }
  }

  floatText(text: string, x: number, y: number, cls = ''): void {
    if (this.fx.childElementCount > 40) this.fx.firstElementChild?.remove();
    const d = document.createElement('div');
    d.className = `float ${cls}`;
    d.textContent = text;
    d.style.left = `${x}px`;
    d.style.top = `${y}px`;
    d.addEventListener('animationend', () => d.remove());
    this.fx.appendChild(d);
  }

  banner(text: string): void {
    this.bannerEl.textContent = text;
    this.bannerEl.classList.remove('hidden');
    this.bannerEl.style.animation = 'none';
    void this.bannerEl.offsetWidth;
    this.bannerEl.style.animation = '';
  }

  showHint(on: boolean): void {
    this.hint.classList.toggle('hidden', !on);
  }

  renderShop(save: SaveData): void {
    const shop = el(this.start, '[data-shop]');
    shop.innerHTML = UPGRADES.map((u) => {
      const lvl = save.upgrades[u.id];
      const maxed = lvl >= u.max;
      const cost = u.cost(lvl);
      const can = !maxed && save.coins >= cost;
      return `<button class="card interactive ${can ? '' : 'disabled'} ${maxed ? 'maxed' : ''}" data-upg="${u.id}">
        <div class="icon">${ICONS[u.id]}</div>
        <div class="name">${u.name}</div>
        <div class="lvl">Lv.${lvl}</div>
        <div class="eff">${maxed ? 'MAX' : u.effect(lvl)}</div>
        <div class="cost">${maxed ? '—' : `${COIN}${fmt(cost)}`}</div>
      </button>`;
    }).join('');
  }

  /** Restores keyboard focus to a shop card after the shop was re-rendered. */
  focusCard(id: UpgradeId): void {
    this.start.querySelector<HTMLElement>(`[data-upg="${id}"]`)?.focus({ preventScroll: true });
  }

  flashCard(id: UpgradeId): void {
    const card = this.start.querySelector<HTMLElement>(`[data-upg="${id}"]`);
    if (!card) return;
    card.classList.remove('bought');
    void card.offsetWidth;
    card.classList.add('bought');
  }

  showStart(level: number): void {
    this.setLevel(level);
    this.result.classList.add('hidden');
    this.pause.classList.add('hidden');
    this.start.classList.remove('hidden');
    this.showHint(false);
    this.syncOverlay();
  }

  hideStart(): void {
    this.start.classList.add('hidden');
    this.syncOverlay();
  }

  showPause(): void {
    this.pause.classList.remove('hidden');
    this.syncOverlay();
  }

  hidePause(): void {
    this.pause.classList.add('hidden');
    this.syncOverlay();
  }

  /** Activates the visible overlay's primary button (keyboard shortcut). */
  confirm(): boolean {
    for (const [o, sel] of [
      [this.revive, '[data-revive-btn]'],
      [this.pause, '[data-resume]'],
      [this.result, '[data-result-btn]'],
      [this.start, '[data-play]'],
    ] as const) {
      if (!o.classList.contains('hidden')) {
        el<HTMLButtonElement>(o, sel).click();
        return true;
      }
    }
    return false;
  }

  showResult(info: ResultInfo): void {
    this.result.dataset.won = info.won ? '1' : '0';
    this.result.classList.toggle('won', info.won);
    this.result.classList.toggle('lost', !info.won);
    el(this.result, '[data-result-title]').textContent = info.won ? 'LEVEL CLEAR!' : '전멸...';
    el(this.result, '[data-result-stats]').innerHTML = `
      <div><span>LEVEL</span><b>${info.level}</b></div>
      <div><span>처치</span><b>${fmt(info.kills)}</b></div>
      <div><span>생존 병력</span><b>${info.survivors}</b></div>`;
    const r = info.reward;
    el(this.result, '[data-reward]').innerHTML = `
      <div class="rows">
        <div><span>${info.revived ? '처치 보상 (부활 후)' : '처치 보상'}</span><b>${COIN}${fmt(r.kills)}</b></div>
        ${info.won ? `<div><span>클리어 보너스</span><b>${COIN}${fmt(r.clear)}</b></div>` : ''}
        ${info.won ? `<div><span>생존 보너스</span><b>${COIN}${fmt(r.survivors)}</b></div>` : ''}
      </div>
      <div class="total">+${fmt(r.total)} ${COIN}</div>`;
    el(this.result, '[data-result-btn]').textContent = info.won ? '다음 레벨 ▶' : '다시 도전';
    this.result.classList.remove('hidden');
    this.showHint(false);
    this.syncOverlay();
  }

  showRevive(info: { soldiers: number; cost: number; have: number; earned: number }): void {
    el(this.revive, '[data-revive-earned]').textContent = info.earned > 0 ? ` (이번 판 +${fmt(info.earned)} 포함)` : '';
    el(this.revive, '[data-revive-n]').textContent = String(info.soldiers);
    el(this.revive, '[data-revive-cost]').textContent = fmt(info.cost);
    el(this.revive, '[data-revive-have]').textContent = fmt(info.have);
    const btn = el(this.revive, '[data-revive-btn]');
    const can = info.have >= info.cost;
    btn.classList.toggle('disabled', !can);
    btn.setAttribute('aria-disabled', String(!can));
    this.revive.classList.toggle('poor', !can);
    this.revive.classList.remove('hidden');
    this.showHint(false);
    this.syncOverlay();
  }

  /** Updates the countdown ring (seconds left out of total). */
  setReviveTime(left: number, total: number): void {
    el(this.revive, '[data-revive-sec]').textContent = String(Math.max(0, Math.ceil(left)));
    const ring = el(this.revive, '[data-revive-ring]');
    ring.style.setProperty('--p', `${Math.max(0, Math.min(1, left / total)) * 100}%`);
  }

  hideRevive(): void {
    this.revive.classList.add('hidden');
    this.syncOverlay();
  }

  hideResult(): void {
    this.result.classList.add('hidden');
    this.syncOverlay();
  }

  clearFx(): void {
    this.fx.replaceChildren();
  }
}

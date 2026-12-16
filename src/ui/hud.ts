export interface ResultInfo {
  won: boolean;
  level: number;
  survivors: number;
  crates: number;
}

function el<T extends HTMLElement = HTMLElement>(root: ParentNode, sel: string): T {
  const e = root.querySelector(sel);
  if (!e) throw new Error(`missing element ${sel}`);
  return e as T;
}

/** DOM overlay: top bar, squad counter, floating texts and menus. */
export class Hud {
  onPlay: () => void = () => {};
  onNext: () => void = () => {};
  onRetry: () => void = () => {};

  private readonly levelEl: HTMLElement;
  private readonly fill: HTMLElement;
  private readonly count: HTMLElement;
  private readonly fx: HTMLElement;
  private readonly start: HTMLElement;
  private readonly result: HTMLElement;
  private readonly hint: HTMLElement;
  private readonly bannerEl: HTMLElement;
  private lastCount = -1;
  /** True while a menu / result overlay covers the game. */
  overlayOpen = true;

  constructor(root: HTMLElement) {
    root.innerHTML = `
      <div class="topbar">
        <div class="pill level">LEVEL <b data-level>1</b></div>
        <div class="progress"><div class="fill"></div><div class="flag">FINISH</div></div>
      </div>
      <div class="squad-count" data-count>0</div>
      <div class="fx-layer"></div>
      <div class="banner hidden" data-banner></div>
      <div class="hint hidden"><div class="hand">👆</div><span>좌우로 드래그해서 이동</span></div>
      <div class="overlay start">
        <div class="logo"><span class="l1">BRIDGE</span><span class="l2">BLITZ</span></div>
        <p class="tagline">분대를 키우고, 몰려오는 무리를 막아라!</p>
        <div class="start-level">LEVEL <b data-start-level>1</b></div>
        <button class="btn play" data-play>PLAY</button>
        <p class="controls">드래그 / ← → / A D 로 좌우 이동 · 사격은 자동</p>
      </div>
      <div class="overlay result hidden">
        <div class="result-title" data-result-title></div>
        <div class="result-stats" data-result-stats></div>
        <button class="btn" data-result-btn></button>
      </div>`;
    this.levelEl = el(root, '[data-level]');
    this.fill = el(root, '.progress .fill');
    this.count = el(root, '[data-count]');
    this.fx = el(root, '.fx-layer');
    this.start = el(root, '.overlay.start');
    this.result = el(root, '.overlay.result');
    this.hint = el(root, '.hint');
    this.bannerEl = el(root, '[data-banner]');
    this.bannerEl.addEventListener('animationend', () => this.bannerEl.classList.add('hidden'));
    el(root, '[data-play]').addEventListener('click', () => this.onPlay());
    el(root, '[data-result-btn]').addEventListener('click', () => {
      if (this.result.dataset.won === '1') this.onNext();
      else this.onRetry();
    });
  }

  setLevel(n: number): void {
    this.levelEl.textContent = String(n);
    el(this.start, '[data-start-level]').textContent = String(n);
  }

  setProgress(f: number): void {
    this.fill.style.width = `${(f * 100).toFixed(1)}%`;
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

  showStart(level: number): void {
    this.setLevel(level);
    this.start.classList.remove('hidden');
    this.overlayOpen = true;
  }

  hideStart(): void {
    this.start.classList.add('hidden');
    this.overlayOpen = !this.result.classList.contains('hidden');
  }

  /** Activates the visible overlay's primary button (keyboard shortcut). */
  confirm(): boolean {
    if (!this.result.classList.contains('hidden')) {
      el<HTMLButtonElement>(this.result, '[data-result-btn]').click();
      return true;
    }
    if (!this.start.classList.contains('hidden')) {
      this.onPlay();
      return true;
    }
    return false;
  }

  showResult(info: ResultInfo): void {
    this.result.dataset.won = info.won ? '1' : '0';
    this.result.classList.toggle('won', info.won);
    this.result.classList.toggle('lost', !info.won);
    el(this.result, '[data-result-title]').textContent = info.won ? 'LEVEL CLEAR!' : '전멸...';
    el(this.result, '[data-result-stats]').innerHTML = info.won
      ? `<div><span>생존 병력</span><b>${info.survivors}</b></div><div><span>부순 상자</span><b>${info.crates}</b></div>`
      : `<div><span>LEVEL</span><b>${info.level}</b></div><div><span>부순 상자</span><b>${info.crates}</b></div>`;
    el(this.result, '[data-result-btn]').textContent = info.won ? '다음 레벨 ▶' : '다시 도전';
    this.result.classList.remove('hidden');
    this.overlayOpen = true;
    this.showHint(false);
  }

  hideResult(): void {
    this.result.classList.add('hidden');
    this.overlayOpen = !this.start.classList.contains('hidden');
  }

  clearFx(): void {
    this.fx.replaceChildren();
  }
}

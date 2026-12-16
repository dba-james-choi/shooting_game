import * as THREE from 'three';

export interface LabelStyle {
  bg: string;
  fg: string;
  border?: string;
  stroke?: string;
  w?: number;
  h?: number;
}

const FONT = '"Arial Black", "Arial Bold", "Segoe UI", "Helvetica Neue", Arial, sans-serif';

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

export function drawLabel(canvas: HTMLCanvasElement, text: string, style: LabelStyle): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const W = canvas.width;
  const H = canvas.height;
  ctx.clearRect(0, 0, W, H);
  const pad = Math.round(H * 0.05);
  const r = Math.round(H * 0.16);

  roundRect(ctx, pad, pad, W - pad * 2, H - pad * 2, r);
  ctx.fillStyle = style.bg;
  ctx.fill();
  // soft top highlight
  const g = ctx.createLinearGradient(0, pad, 0, H - pad);
  g.addColorStop(0, 'rgba(255,255,255,0.38)');
  g.addColorStop(0.5, 'rgba(255,255,255,0.05)');
  g.addColorStop(1, 'rgba(0,0,0,0.18)');
  ctx.fillStyle = g;
  ctx.fill();
  ctx.lineWidth = Math.max(4, H * 0.06);
  ctx.strokeStyle = style.border ?? 'rgba(255,255,255,0.9)';
  ctx.stroke();

  let size = Math.floor(H * 0.6);
  ctx.font = `900 ${size}px ${FONT}`;
  while (ctx.measureText(text).width > W * 0.84 && size > 12) {
    size -= 3;
    ctx.font = `900 ${size}px ${FONT}`;
  }
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  ctx.lineWidth = size * 0.18;
  ctx.strokeStyle = style.stroke ?? 'rgba(12,22,48,0.85)';
  const ty = H / 2 + size * 0.05;
  ctx.strokeText(text, W / 2, ty);
  ctx.fillStyle = style.fg;
  ctx.fillText(text, W / 2, ty);
}

const cache = new Map<string, THREE.CanvasTexture>();
const CACHE_MAX = 160;

function makeTexture(canvas: HTMLCanvasElement): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/** Cached static label texture. */
export function labelTexture(text: string, style: LabelStyle): THREE.CanvasTexture {
  const key = `${text}|${style.bg}|${style.fg}|${style.border ?? ''}|${style.w ?? 256}x${style.h ?? 160}`;
  let tex = cache.get(key);
  if (!tex) {
    const canvas = document.createElement('canvas');
    canvas.width = style.w ?? 256;
    canvas.height = style.h ?? 160;
    drawLabel(canvas, text, style);
    tex = makeTexture(canvas);
    if (cache.size >= CACHE_MAX) {
      // evict the oldest entry; materials using it re-upload on demand if it is still shown
      const oldest = cache.keys().next().value as string;
      cache.get(oldest)?.dispose();
      cache.delete(oldest);
    }
    cache.set(key, tex);
  }
  return tex;
}

/** A label whose text changes at runtime (gate values). */
export class DynamicLabel {
  readonly texture: THREE.CanvasTexture;
  private readonly canvas: HTMLCanvasElement;
  private key = '';

  constructor(w = 256, h = 128) {
    this.canvas = document.createElement('canvas');
    this.canvas.width = w;
    this.canvas.height = h;
    this.texture = makeTexture(this.canvas);
  }

  set(text: string, style: LabelStyle): void {
    const key = `${text}|${style.bg}|${style.fg}`;
    if (key === this.key) return;
    this.key = key;
    drawLabel(this.canvas, text, style);
    this.texture.needsUpdate = true;
  }

  dispose(): void {
    this.texture.dispose();
  }
}

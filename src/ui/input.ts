import { clamp } from '../core/math';

/**
 * Relative drag steering (touch or mouse) plus keyboard (A/D or arrows).
 * Produces an absolute target x for the squad center.
 */
export class Input {
  targetX = 0;
  enabled = false;
  /** World meters per CSS pixel of horizontal drag. */
  worldPerPx = 0.02;
  private pointerId: number | null = null;
  private lastX = 0;
  private readonly keys = new Set<string>();

  constructor(target: HTMLElement) {
    target.addEventListener('pointerdown', (e) => {
      if (!this.enabled || this.pointerId !== null) return;
      if ((e.target as HTMLElement).closest('button, .interactive')) return;
      this.pointerId = e.pointerId;
      this.lastX = e.clientX;
      try {
        target.setPointerCapture(e.pointerId);
      } catch {
        /* ignore */
      }
    });
    target.addEventListener('pointermove', (e) => {
      if (e.pointerId !== this.pointerId) return;
      const dx = e.clientX - this.lastX;
      this.lastX = e.clientX;
      if (this.enabled) this.targetX += dx * this.worldPerPx;
    });
    const end = (e: PointerEvent) => {
      if (e.pointerId === this.pointerId) this.pointerId = null;
    };
    target.addEventListener('pointerup', end);
    target.addEventListener('pointercancel', end);
    window.addEventListener('keydown', (e) => {
      this.keys.add(e.code);
      if (e.code.startsWith('Arrow')) e.preventDefault();
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    window.addEventListener('blur', () => this.keys.clear());
  }

  get dragging(): boolean {
    return this.pointerId !== null;
  }

  update(dt: number, maxX: number): void {
    let dir = 0;
    if (this.keys.has('ArrowLeft') || this.keys.has('KeyA')) dir -= 1;
    if (this.keys.has('ArrowRight') || this.keys.has('KeyD')) dir += 1;
    if (this.enabled && dir !== 0) this.targetX += dir * 11 * dt;
    if (!Number.isFinite(this.targetX)) this.targetX = 0;
    this.targetX = clamp(this.targetX, -maxX, maxX);
  }

  reset(x = 0): void {
    this.targetX = x;
    this.pointerId = null;
  }
}

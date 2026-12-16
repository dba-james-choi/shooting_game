import { describe, expect, it } from 'vitest';
import { LANE_HALF } from '../src/sim/constants';
import { generateLevel } from '../src/sim/level';

describe('level generator', () => {
  it('is deterministic per level index', () => {
    expect(generateLevel(3)).toEqual(generateLevel(3));
    expect(generateLevel(3)).not.toEqual(generateLevel(4));
  });

  it('places everything on the lane and before the finish line', () => {
    for (let i = 1; i <= 30; i++) {
      const lvl = generateLevel(i);
      expect(lvl.length).toBeGreaterThan(60);
      for (const c of lvl.crates) {
        expect(Math.abs(c.x)).toBeLessThan(LANE_HALF);
        expect(c.z).toBeGreaterThan(5);
        expect(c.z).toBeLessThan(lvl.length);
        expect(c.hp).toBeGreaterThan(0);
      }
      for (const g of lvl.gates) {
        expect(g.z).toBeLessThan(lvl.length);
      }
    }
  });
});

describe('level generator limits', () => {
  it('produces sane levels for absurd level numbers', () => {
    for (const n of [0, -3, 61, 500, 10_000, Number.NaN]) {
      const lvl = generateLevel(n);
      expect(Number.isFinite(lvl.length)).toBe(true);
      expect(lvl.length).toBeLessThan(2000);
      const total = lvl.packs.reduce((a, p) => a + p.count, 0);
      expect(total).toBeLessThanOrEqual(6000);
      for (const p of lvl.packs) {
        expect(Number.isFinite(p.hp)).toBe(true);
        expect(Number.isFinite(p.l)).toBe(true);
      }
    }
  });
});

describe('level layout', () => {
  it('never places dormant packs over later sections, crates, cages or gates', () => {
    for (let L = 1; L <= 40; L++) {
      const lvl = generateLevel(L);
      const sections = lvl.sections ?? [];
      for (const p of lvl.packs) {
        // the section that owns this pack is the last one starting at or before its trigger
        const own = sections.filter((s) => s.z <= p.trigger + 1e-6).pop();
        const next = sections.find((s) => s.z > (own?.z ?? -Infinity));
        if (own?.kind === 'horde' || own?.kind === 'boss') continue; // the final sections run to the end
        if (next) expect(p.z + p.l, `L${L} pack at ${p.z.toFixed(0)} spills into ${next.kind}`).toBeLessThanOrEqual(next.z + 1e-6);
      }
      for (const g of lvl.gates) {
        for (const p of lvl.packs) {
          if (g.z > p.z && g.z < p.z + p.l) throw new Error(`L${L}: gate at ${g.z} inside a pack`);
        }
      }
    }
  });
});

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

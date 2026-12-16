import { describe, expect, it } from 'vitest';
import { LANE_HALF, MAX_SOLDIERS } from '../src/sim/constants';
import { formationShape, UNIT_OFFSETS } from '../src/sim/formation';

describe('formation', () => {
  it('stays inside the lane for every squad size', () => {
    for (let n = 1; n <= MAX_SOLDIERS; n++) {
      const s = formationShape(n);
      expect(s.halfWidth).toBeLessThanOrEqual(LANE_HALF);
      let maxX = 0;
      for (let i = 0; i < n; i++) maxX = Math.max(maxX, Math.abs(UNIT_OFFSETS[i * 2] * s.kx));
      expect(maxX).toBeLessThanOrEqual(LANE_HALF - 0.3);
    }
  });

  it('keeps soldiers apart', () => {
    const n = 200;
    const s = formationShape(n);
    let minD = Infinity;
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        const dx = (UNIT_OFFSETS[i * 2] - UNIT_OFFSETS[j * 2]) * s.kx;
        const dz = (UNIT_OFFSETS[i * 2 + 1] - UNIT_OFFSETS[j * 2 + 1]) * s.kz;
        minD = Math.min(minD, Math.hypot(dx, dz));
      }
    }
    expect(minD).toBeGreaterThan(0.3);
  });
});

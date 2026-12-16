import { BULLET_RANGE, LANE_HALF } from './constants';
import type { Gate, Sim } from './sim';

function gateChoice(sim: Sim, g: Gate): number {
  const val = (i: number) => {
    const s = g.sides[i];
    if (s.kind === 'mul') return sim.count * (s.value - 1);
    // an add gate we can still shoot up is worth a bit more than its current value
    return s.value + (s.max - s.value) * 0.35;
  };
  return val(0) >= val(1) ? 0 : 1;
}

/**
 * Simple autopilot used for balance tests and the attract mode.
 * Returns the lateral position the squad should aim for.
 */
export function botTarget(sim: Sim): number {
  const cx = sim.cx;
  const cz = sim.cz;

  // 1) threats: aim at the proximity-weighted center of nearby enemies
  let wSum = 0;
  let xSum = 0;
  let near = 0;
  for (const g of sim.groups) {
    if (!g.active || g.alive === 0) continue;
    for (let j = g.start; j < g.end; j++) {
      if (sim.estate[j] !== 1) continue;
      const ahead = sim.ez[j] - cz;
      if (ahead < -3 || ahead > 24) continue;
      if (ahead < 14) near++;
      const w = 1 / (1 + Math.max(0, ahead)) ** 2;
      wSum += w;
      xSum += sim.ex[j] * w;
    }
  }
  for (const b of sim.brutes) {
    if (b.state === 'dead' || b.state === 'idle') continue;
    const ahead = b.z - cz;
    if (ahead < -3 || ahead > 24) continue;
    near += 5;
    const w = 4 / (1 + Math.max(0, ahead)) ** 2;
    wSum += w;
    xSum += b.x * w;
  }
  if (near > 0 && wSum > 0) return xSum / wSum;

  // 2) about to cross a gate: commit to the better side
  let nextGate: Gate | null = null;
  for (const g of sim.gates) {
    if (g.passed) continue;
    nextGate = g;
    break;
  }
  if (nextGate && nextGate.z - cz < 9) return gateChoice(sim, nextGate) === 0 ? -LANE_HALF / 2 : LANE_HALF / 2;

  // 3) barrels while enemies are around them
  if (wSum > 0) {
    for (const b of sim.barrels) {
      if (!b.alive) continue;
      const ahead = b.z - cz;
      if (ahead > 4 && ahead < BULLET_RANGE - 4) return b.x;
    }
    return xSum / wSum;
  }

  // 4) best crate / cage in range
  let best = -Infinity;
  let bestX = Number.NaN;
  for (const c of sim.crates) {
    if (!c.alive) continue;
    const ahead = c.z - cz;
    if (ahead < 1.5 || ahead > BULLET_RANGE - 3) continue;
    if (nextGate && c.z > nextGate.z) continue;
    const value = c.kind === 'soldier' ? c.value : 3;
    const score = value / Math.max(1, c.hp) - ahead * 0.002 - Math.abs(c.x - cx) * 0.02;
    if (score > best) {
      best = score;
      bestX = c.x;
    }
  }
  for (const c of sim.cages) {
    if (!c.alive) continue;
    const ahead = c.z - cz;
    if (ahead < 1.5 || ahead > BULLET_RANGE - 3) continue;
    const score = (c.value / Math.max(1, c.hp)) * 1.3;
    if (score > best) {
      best = score;
      bestX = c.x;
    }
  }
  if (!Number.isNaN(bestX)) return bestX;

  // 5) shoot the chosen side of the next gate
  if (nextGate && nextGate.z - cz < BULLET_RANGE) {
    return gateChoice(sim, nextGate) === 0 ? -LANE_HALF / 2 : LANE_HALF / 2;
  }
  return cx;
}

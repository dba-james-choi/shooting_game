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
 * Lateral intervals the squad center must stay out of right now: charge lanes and bomb landing
 * spots that will hit the squad's row soon. Each interval is widened by the formation's half-width.
 */
export function hazardIntervals(sim: Sim): [number, number][] {
  const out: [number, number][] = [];
  if (sim.hazards.length === 0) return out;
  const half = Math.max(0.4, LANE_HALF - 0.2 - sim.maxCx()) + 0.35;
  const cz = sim.cz;
  for (const h of sim.hazards) {
    if (h.kind === 'bomb') {
      if (h.t > 1.6 || Math.abs(h.z - cz) > h.r + half) continue;
      out.push([h.x - h.r - half, h.x + h.r + half]);
    } else {
      // x of the charge lane where it crosses the squad's row (clamped to the segment)
      const dz = h.z2 - h.z;
      const k = Math.abs(dz) < 1e-6 ? 0 : Math.max(0, Math.min(1, (cz - h.z) / dz));
      const x = h.x + (h.x2 - h.x) * k;
      out.push([x - h.r - half, x + h.r + half]);
    }
  }
  return out;
}

/** Nearest x to `want` (within the squad's lateral limits) that lies outside every interval. */
export function safeX(sim: Sim, want: number, bad: [number, number][]): number {
  const lim = sim.maxCx();
  const inside = (x: number) => bad.some(([a, b]) => x > a && x < b);
  const w = Math.max(-lim, Math.min(lim, want));
  if (!inside(w)) return w;
  let bestX = w;
  let bestD = Infinity;
  for (const [a, b] of bad) {
    for (const c of [a - 0.05, b + 0.05]) {
      if (c < -lim || c > lim || inside(c)) continue;
      const d = Math.abs(c - sim.cx) + Math.abs(c - w) * 0.25;
      if (d < bestD) {
        bestD = d;
        bestX = c;
      }
    }
  }
  if (bestD < Infinity) return bestX;
  // no fully safe spot: take the lane edge farthest from the hazards' middle
  const mid = bad.reduce((s, [a, b]) => s + (a + b) / 2, 0) / bad.length;
  return mid > 0 ? -lim : lim;
}

/**
 * Simple autopilot used for balance tests and the attract mode.
 * Returns the lateral position the squad should aim for, stepping out of telegraphed attacks.
 */
export function botTarget(sim: Sim): number {
  const want = baseTarget(sim);
  const bad = hazardIntervals(sim);
  return bad.length ? safeX(sim, want, bad) : want;
}

function baseTarget(sim: Sim): number {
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

/**
 * A less-than-perfect autopilot: it re-plans only every few hundred ms (reaction time) and
 * aims with some noise. skill = 1 behaves like `botTarget`; ~0.5 approximates a casual player.
 */
export function createBot(skill: number, seed = 1): (sim: Sim) => number {
  let s = seed >>> 0 || 1;
  const rand = () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
  const k = Math.max(0, Math.min(1, skill));
  let target = 0;
  let timer = 0;
  let lastT = -1;
  /** Per-gate decision (made once): true = this player takes the wrong side. */
  const flipped = new Map<number, boolean>();
  return (sim: Sim) => {
    const dt = lastT < 0 ? 0 : sim.time - lastT;
    lastT = sim.time;
    timer -= dt;
    if (timer <= 0) {
      timer = (0.05 + (1 - k) * 0.55) * (0.5 + rand());
      // casual players sometimes just don't steer for a moment
      if (rand() < (1 - k) * 0.45) {
        target = sim.cx;
        return target;
      }
      target = botTarget(sim) + (rand() - 0.5) * 2 * (1 - k) * 1.8;
      // ...and sometimes take the wrong gate
      for (const g of sim.gates) {
        if (g.passed || g.z - sim.cz > 9) continue;
        if (!flipped.has(g.id)) flipped.set(g.id, rand() < (1 - k) * 0.3);
        if (flipped.get(g.id)) target = -target;
        break;
      }
    }
    return target;
  };
}

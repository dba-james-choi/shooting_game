import { BASE_DAMAGE, BASE_FIRE_RATE } from './sim/constants';
import type { SimConfig } from './sim/types';
import { damageMul, rateMul, startSoldiers } from './sim/upgrades';

export { damageMul, rateMul, startSoldiers };

export type UpgradeId = 'squad' | 'rate' | 'power';

export interface UpgradeDef {
  id: UpgradeId;
  name: string;
  icon: string;
  /** Text for the next level's effect. */
  effect: (level: number) => string;
  cost: (level: number) => number;
  max: number;
}

export const UPGRADES: UpgradeDef[] = [
  {
    id: 'squad',
    name: '시작 병력',
    icon: '🪖',
    effect: (l) => `${startSoldiers(l)} → ${startSoldiers(l + 1)}명`,
    cost: (l) => Math.round(50 * Math.pow(1.28, l)),
    max: 40,
  },
  {
    id: 'rate',
    name: '연사 속도',
    icon: '⚡',
    effect: (l) => `+${Math.round(rateMul(l + 1) * 100 - 100)}%`,
    cost: (l) => Math.round(70 * Math.pow(1.3, l)),
    max: 40,
  },
  {
    id: 'power',
    name: '화력',
    icon: '💥',
    effect: (l) => `+${Math.round(damageMul(l + 1) * 100 - 100)}%`,
    cost: (l) => Math.round(70 * Math.pow(1.3, l)),
    max: 40,
  },
];


export interface SaveData {
  v: 1;
  level: number;
  best: number;
  coins: number;
  upgrades: Record<UpgradeId, number>;
  muted: boolean;
  musicMuted: boolean;
}

const SAVE_KEY = 'bridge-blitz-save-v1';

export function defaultSave(): SaveData {
  return {
    v: 1,
    level: 1,
    best: 1,
    coins: 0,
    upgrades: { squad: 0, rate: 0, power: 0 },
    muted: false,
    musicMuted: false,
  };
}

const int = (v: unknown, min: number, max: number, fallback: number): number => {
  const n = Math.floor(Number(v));
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
};

/** Parses untrusted stored data into a valid SaveData. */
export function sanitizeSave(raw: unknown): SaveData {
  const d = defaultSave();
  if (!raw || typeof raw !== 'object') return d;
  const r = raw as Partial<SaveData> & { upgrades?: Partial<Record<UpgradeId, unknown>> };
  d.level = int(r.level, 1, 9999, 1);
  d.best = Math.max(d.level, int(r.best, 1, 9999, 1));
  d.coins = int(r.coins, 0, 1e12, 0);
  for (const u of UPGRADES) d.upgrades[u.id] = int(r.upgrades?.[u.id], 0, u.max, 0);
  d.muted = r.muted === true;
  d.musicMuted = r.musicMuted === true;
  return d;
}

export function loadSave(): SaveData {
  try {
    const raw = localStorage.getItem(SAVE_KEY);
    if (raw) return sanitizeSave(JSON.parse(raw));
  } catch {
    /* storage unavailable or corrupt */
  }
  return defaultSave();
}

export function storeSave(d: SaveData): void {
  try {
    localStorage.setItem(SAVE_KEY, JSON.stringify(d));
  } catch {
    /* storage unavailable */
  }
}

export function simConfig(save: SaveData): SimConfig {
  return {
    startSoldiers: startSoldiers(save.upgrades.squad),
    fireRate: BASE_FIRE_RATE * rateMul(save.upgrades.rate),
    damage: BASE_DAMAGE * damageMul(save.upgrades.power),
  };
}

/** Attempts to buy one level of an upgrade. Returns true on success. */
export function buyUpgrade(save: SaveData, id: UpgradeId): boolean {
  const def = UPGRADES.find((u) => u.id === id);
  if (!def) return false;
  const lvl = save.upgrades[id];
  if (lvl >= def.max) return false;
  const cost = def.cost(lvl);
  if (save.coins < cost) return false;
  save.coins -= cost;
  save.upgrades[id] = lvl + 1;
  return true;
}

/** Coins needed to continue after a defeat (once per level). */
export const reviveCost = (level: number): number => 20 + 10 * Math.max(1, level);

/** Soldiers a revived squad gets: half of the biggest squad of the run, at least 5. */
export const reviveSoldiers = (maxSoldiers: number): number => Math.max(5, Math.round(maxSoldiers * 0.5));

export interface Reward {
  kills: number;
  clear: number;
  survivors: number;
  total: number;
}

/** Coins for a finished (won or lost) level. */
export function levelReward(level: number, won: boolean, killCoins: number, survivors: number): Reward {
  const kills = Math.round(killCoins * 0.15);
  const clear = won ? 40 + 20 * level : 0;
  const surv = won ? Math.round(survivors * 0.5) : 0;
  return { kills, clear, survivors: surv, total: kills + clear + surv };
}

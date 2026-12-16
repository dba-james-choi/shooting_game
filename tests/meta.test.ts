import { describe, expect, it } from 'vitest';
import { buyUpgrade, defaultSave, levelReward, sanitizeSave, simConfig, UPGRADES } from '../src/meta';

describe('meta progression', () => {
  it('sanitizes garbage save data', () => {
    expect(sanitizeSave(null)).toEqual(defaultSave());
    const s = sanitizeSave({ level: -5, coins: 'abc', upgrades: { squad: 999, rate: 2.7 }, muted: 'yes' });
    expect(s.level).toBe(1);
    expect(s.coins).toBe(0);
    expect(s.upgrades.squad).toBe(UPGRADES[0].max);
    expect(s.upgrades.rate).toBe(2);
    expect(s.upgrades.power).toBe(0);
    expect(s.muted).toBe(false);
  });

  it('buys upgrades only when affordable and applies them', () => {
    const s = defaultSave();
    expect(buyUpgrade(s, 'rate')).toBe(false);
    s.coins = 1000;
    const base = simConfig(s);
    expect(buyUpgrade(s, 'rate')).toBe(true);
    expect(buyUpgrade(s, 'squad')).toBe(true);
    expect(buyUpgrade(s, 'power')).toBe(true);
    expect(s.coins).toBeLessThan(1000);
    const up = simConfig(s);
    expect(up.fireRate).toBeGreaterThan(base.fireRate);
    expect(up.damage).toBeGreaterThan(base.damage);
    expect(up.startSoldiers).toBeGreaterThan(base.startSoldiers);
  });

  it('costs grow with level', () => {
    for (const u of UPGRADES) expect(u.cost(5)).toBeGreaterThan(u.cost(0));
  });

  it('pays more for wins than losses', () => {
    const w = levelReward(3, true, 500, 40);
    const l = levelReward(3, false, 500, 0);
    expect(w.total).toBeGreaterThan(l.total);
    expect(l.total).toBeGreaterThan(0);
  });
});

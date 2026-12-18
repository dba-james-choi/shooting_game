/** Upgrade formulas shared by the meta layer and the level generator. */
export const startSoldiers = (l: number): number => 5 + 2 * l;
export const rateMul = (l: number): number => 1 + 0.08 * l;
export const damageMul = (l: number): number => 1 + 0.1 * l;

/**
 * Upgrade levels (per stat) a typical player has bought by the time they reach `level`. Prices grow
 * exponentially, so after level ~20 upgrades come slower (fitted to the progression bots).
 */
export const expectedUpgrades = (level: number): number => {
  const l = Math.max(0, level - 1);
  return Math.min(40, l <= 19 ? 0.75 * l : 14.25 + 0.4 * (l - 19));
};

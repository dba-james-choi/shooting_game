/** Upgrade formulas shared by the meta layer and the level generator. */
export const startSoldiers = (l: number): number => 5 + 2 * l;
export const rateMul = (l: number): number => 1 + 0.08 * l;
export const damageMul = (l: number): number => 1 + 0.1 * l;

/** Upgrade levels (per stat) a typical player has bought by the time they reach `level`. */
export const expectedUpgrades = (level: number): number => Math.min(40, 0.75 * Math.max(0, level - 1));

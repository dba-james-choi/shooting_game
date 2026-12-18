export type CrateKind = 'soldier' | 'rate' | 'power' | 'multi';

export interface CrateDef {
  x: number;
  z: number;
  kind: CrateKind;
  /** Soldiers granted (soldier crates) or effect strength (power-ups). */
  value: number;
  hp: number;
}

export type GateKind = 'add' | 'mul';

export interface GateSideDef {
  kind: GateKind;
  value: number;
  /** Damage needed to raise an 'add' gate by +1. 0 = cannot be changed by shooting. */
  perHit: number;
  /** Highest value shooting can raise an 'add' gate to. */
  max: number;
}

export interface GateDef {
  z: number;
  left: GateSideDef;
  right: GateSideDef;
}

/** 0 = imp, 1 = armored, 2 = runner. */
export type EnemyKind = 0 | 1 | 2;

/** A rectangle of enemies that wakes up as a group. */
export interface PackDef {
  x: number;
  /** Near edge of the pack. */
  z: number;
  w: number;
  l: number;
  count: number;
  /** Fractions of armored / runner enemies. */
  armored: number;
  runners: number;
  speed: number;
  /** Hit points of a basic enemy / an armored one. */
  hp: number;
  armorHp: number;
  /** The group wakes up when the squad center passes this z. */
  trigger: number;
  /** Late levels: squad size this pack was sized for (hp eases off for a smaller squad). */
  expected?: number;
}

export interface BarrelDef {
  x: number;
  z: number;
}

/**
 * Boss archetypes:
 * - warlord: slow giant, ground smash + minion waves
 * - charger: telegraphs a straight charge through the squad (dodge sideways)
 * - bomber: keeps its distance and lobs bombs at marked spots
 * - queen: frequent broods, summons royal guards at 60% / 30% hp
 * - twin: two smaller giants; the survivor enrages when its sibling falls
 */
export type BossKind = 'warlord' | 'charger' | 'bomber' | 'queen' | 'twin';

export interface BossDef {
  /** Archetype (default warlord). */
  kind?: BossKind;
  /** Minions spawned per wave, their hp and the seconds between waves. */
  minions: number;
  minionHp: number;
  every: number;
  speed: number;
  /** Share of runners in minion waves (default 0.3). */
  runners?: number;
  /** Seconds between special attacks (charge / bomb volley). */
  ability?: number;
  /** Bombs per volley (bomber). */
  bombs?: number;
  /** Hp of each royal guard (queen). */
  guardHp?: number;
  /**
   * Squad size the fight was sized for. If a smaller squad arrives, the boss scales its hp and
   * minion waves down to match (never up), so a lean run meets a fair fight instead of a wall.
   */
  expected?: number;
}

export interface BruteDef {
  x: number;
  z: number;
  hp: number;
  trigger: number;
  /** Present for the level boss (a giant brute that spawns minions). */
  boss?: BossDef;
  /** Late levels: squad size this brute was sized for (hp eases off for a smaller squad). */
  expected?: number;
}

export interface CageDef {
  x: number;
  z: number;
  value: number;
  hp: number;
}

export interface LevelDef {
  index: number;
  /** z of the finish line. */
  length: number;
  crates: CrateDef[];
  gates: GateDef[];
  packs: PackDef[];
  barrels: BarrelDef[];
  brutes: BruteDef[];
  cages: CageDef[];
  boss: boolean;
  /** Generator's estimate of the squad size when the final horde starts (balancing aid). */
  expectedSquad?: number;
  /** z where the final horde section starts. */
  hordeZ?: number;
  /** Section starts with the generator's expected squad size (balancing aid). */
  sections?: { z: number; kind: string; expected: number }[];
}

export interface SimConfig {
  startSoldiers: number;
  fireRate: number;
  damage: number;
}

export interface SimInput {
  /** Desired lateral position of the squad center. */
  targetX: number;
}

export type SimEventType =
  | 'crateBreak'
  | 'gatePass'
  | 'join'
  | 'soldierDie'
  | 'powerup'
  | 'explode'
  | 'bruteSmash'
  | 'bruteDie'
  | 'bossDie'
  | 'bossSpawn'
  | 'bossCharge'
  | 'bossEnrage'
  | 'bombThrow'
  | 'bombHit'
  | 'guardSummon'
  | 'cageBreak'
  | 'revive'
  | 'wave'
  | 'win'
  | 'lose';

export interface SimEvent {
  type: SimEventType;
  x: number;
  z: number;
  /** Generic numeric payload (amount, value, ...). */
  value: number;
  /** Entity id (crate / gate id) where relevant. */
  id: number;
  /** Extra discriminator (crate kind, gate side, ...). */
  tag: string;
}

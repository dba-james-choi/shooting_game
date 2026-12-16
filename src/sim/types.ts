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
}

export interface GateDef {
  z: number;
  left: GateSideDef;
  right: GateSideDef;
}

export interface LevelDef {
  index: number;
  /** z of the finish line. */
  length: number;
  crates: CrateDef[];
  gates: GateDef[];
  boss: boolean;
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
  | 'crateHit'
  | 'crateBreak'
  | 'gateHit'
  | 'gatePass'
  | 'join'
  | 'soldierDie'
  | 'powerup'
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

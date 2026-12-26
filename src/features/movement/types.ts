import type { CharacterSpeeds, MovementFeats } from "../../core/types";

export type MovementMode = "land" | "fly" | "climb" | "swim" | "burrow" | "step" | "crawl";

export type TerrainZoneKind =
  | "platform"
  | "pit"
  | "difficult"
  | "greater_difficult"
  | "water"
  | "balance"
  | "boundary"
  | "trigger";

export interface TerrainZone {
  id: string;
  kind: TerrainZoneKind;
  name: string;
  /** Grid-cell inclusive rectangle bounds */
  minGx: number;
  maxGx: number;
  minGy: number;
  maxGy: number;
  /** Floor elevation in feet: > 0 for elevated platforms, < 0 for holes/pits, 0 for ground terrain */
  elevationFt: number;
  /** Climb DC for platform edges / pit walls, Swim DC for water, Balance DC for ledges, or Reflex DC for trap */
  dc?: number;
  /** For hidden pit traps or GM-only trigger zones: invisible to players until revealed/triggered */
  hidden?: boolean;
  /** For `trigger` zones: optional PlannedEncounter ID to launch on 1 click */
  linkedEncounterId?: string;
  /** For `trigger` zones: GM description (e.g. "Ambush triggers when party enters hall") */
  triggerNote?: string;
  /** For `trigger` zones: if true, holds player movement and asks GM what happens */
  pauseAndAskGm?: boolean;
  /** Whether a one-shot trigger or hidden pit has already fired */
  triggered?: boolean;
  createdAt: number;
}

export interface TokenAltitudeState {
  tokenId: string;
  elevationFt: number;
  /** Tracked per combat turn so flying creatures who didn't Fly fall at End Turn */
  usedFlyActionThisTurn?: boolean;
  updatedAt: number;
}

export interface TerrainSyncPayload {
  zones: TerrainZone[];
  altitudes: Record<string, TokenAltitudeState>;
  /** Current combat phase so background runtime auto-enables drag in Free Roam and strict budget in Combat */
  battlePhase: "free_roam" | "initiative" | "combat";
  updatedAt: number;
}

export interface TriggerCrossedPayload {
  id: string;
  zoneId: string;
  zoneName: string;
  zoneKind: TerrainZoneKind;
  tokenId: string;
  tokenName: string;
  playerId: string;
  playerName: string;
  entryPosition: { x: number; y: number };
  previousPosition: { x: number; y: number };
  linkedEncounterId?: string;
  triggerNote?: string;
  dc?: number;
  elevationFt: number;
  at: number;
}

export type RequiredMovementCheckKind =
  | "long_jump"
  | "high_jump"
  | "climb"
  | "swim"
  | "balance"
  | "fall";

export interface RequiredMovementCheck {
  kind: RequiredMovementCheckKind;
  title: string;
  skillLabel: "Athletics" | "Acrobatics" | "Reflex";
  dc: number;
  actionCost: 0 | 1 | 2;
  /** Horizontal gap distance in feet (for Long Jump) or vertical height/fall in feet */
  distanceFt: number;
  summary: string;
  canGrabEdge?: boolean;
  canArrestFall?: boolean;
  zoneId?: string;
  zoneName?: string;
}

export interface MovementEvaluationInput {
  fromCell: { gx: number; gy: number };
  toCell: { gx: number; gy: number };
  fromElevationFt: number;
  targetElevationFt?: number;
  mode: MovementMode;
  speeds: CharacterSpeeds;
  feats?: MovementFeats;
  activeConditions?: string[];
  remainingActions?: number;
  enforceTurnBudget: boolean;
  zones: TerrainZone[];
  /** True when evaluating for a player (respects `boundary` and `hidden` pits) */
  isPlayer: boolean;
}

export interface MovementEvaluationResult {
  allowed: boolean;
  blockedReason?: string;
  modeUsed: MovementMode;
  effectiveSpeedFt: number;
  horizontalDistanceFt: number;
  terrainExtraFt: number;
  verticalCostFt: number;
  totalMovementCostFt: number;
  actionsRequired: number;
  exceedsTurnBudget: boolean;
  startGroundElevationFt: number;
  endGroundElevationFt: number;
  resultingElevationFt: number;
  /** Free Leap cleared a pit or low ledge with no check required */
  usedFreeLeap: boolean;
  /** Required physical-dice check(s) (Long Jump, High Jump, Climb, Swim, Balance, Fall) */
  requiredChecks: RequiredMovementCheck[];
  /** Hidden pit or GM trigger zone crossed along the path */
  crossedTriggers: TerrainZone[];
  /** Path grid cells traversed */
  traversedCells: Array<{ gx: number; gy: number }>;
  summaryLabel: string;
}

export const TERRAIN_ZONE_META: Record<
  TerrainZoneKind,
  {
    label: string;
    shortTag: string;
    color: string;
    defaultElevationFt: number;
    defaultDc?: number;
    defaultHidden?: boolean;
  }
> = {
  platform: {
    label: "Height / Platform (+ft)",
    shortTag: "Platform",
    color: "#f59e0b",
    defaultElevationFt: 10,
    defaultDc: 15,
  },
  pit: {
    label: "Hole / Pit (-ft)",
    shortTag: "Pit",
    color: "#ef4444",
    defaultElevationFt: -20,
    defaultDc: 15,
  },
  difficult: {
    label: "Difficult Terrain (+5 ft)",
    shortTag: "DT",
    color: "#a16207",
    defaultElevationFt: 0,
  },
  greater_difficult: {
    label: "Greater Difficult (+10 ft)",
    shortTag: "GDT",
    color: "#9a3412",
    defaultElevationFt: 0,
  },
  water: {
    label: "Water / Swim Zone",
    shortTag: "Water",
    color: "#0ea5e9",
    defaultElevationFt: 0,
    defaultDc: 15,
  },
  balance: {
    label: "Narrow / Slippery (Balance)",
    shortTag: "Balance",
    color: "#06b6d4",
    defaultElevationFt: 0,
    defaultDc: 15,
  },
  boundary: {
    label: "Movement Boundary (Wall/Limit)",
    shortTag: "Boundary",
    color: "#dc2626",
    defaultElevationFt: 0,
  },
  trigger: {
    label: "GM Trigger Zone (Ask/Event)",
    shortTag: "Trigger",
    color: "#a855f7",
    defaultElevationFt: 0,
    defaultHidden: true,
  },
};

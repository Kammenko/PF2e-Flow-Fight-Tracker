import type { TokenSnapshot } from "../../core/types";

export const CONNECTOR_SCHEMA = "pf2e-battle-connector/v1" as const;

export const ALLOWED_CONNECTOR_COMMANDS = [
  "PING",
  "BEGIN_COMBAT",
  "ADVANCE_TURN",
  "END_BATTLE",
  "APPLY_HP_DELTA",
  "SET_CONDITION",
  "REMOVE_CONDITION",
  "SUBMIT_INITIATIVE",
  "SET_TEMP_HP",
  "END_TURN",
  "REPORT_ACTION",
] as const;

export type AllowedConnectorCommandType =
  (typeof ALLOWED_CONNECTOR_COMMANDS)[number];

const ALLOWED_COMMAND_SET = new Set<string>(ALLOWED_CONNECTOR_COMMANDS);

export function isAllowedConnectorCommandType(
  value: string
): value is AllowedConnectorCommandType {
  return ALLOWED_COMMAND_SET.has(value);
}

export type ConnectorTransportMode = "http" | "ws";

export type ConnectorConnectionStatus =
  | "disconnected"
  | "connecting"
  | "connected"
  | "error";

export type ConnectorRole = "gm" | "player";

export type ConnectorHpView = "none" | "bar" | "steps" | "words" | "full";

export type ConnectorHpSteps = 0 | 1 | 2 | 3 | 4;

export type ConnectorPhase = "free_roam" | "initiative" | "combat";

export type ConnectorCombatantKind = "pc" | "creature" | "hazard";

export type ConnectorHpWords =
  | "Unhurt"
  | "Hurt"
  | "Bloodied"
  | "Near death"
  | "Down";

export interface ConnectorCapabilities {
  serverTicksFrightened: boolean;
  supportsTempHp: boolean;
  supportsHazards: boolean;
  supportsConditionDurations: boolean;
  supportsCombatLog: boolean;
  supportsStatblocks?: boolean;
}

export interface ConnectorMeResponse {
  schema: typeof CONNECTOR_SCHEMA;
  serverName: string;
  role: ConnectorRole;
  displayName: string;
  ownedCharacterIds: string[];
  capabilities: ConnectorCapabilities;
}

export interface ConnectorFightSummary {
  fightId: string;
  name?: string;
  phase: ConnectorPhase;
  round: number;
  version: number;
  combatantCount?: number;
}

export interface ConnectorCombatant {
  id: string;
  kind: ConnectorCombatantKind;
  name: string;
  characterId?: string | null;
  isOwnedByMe?: boolean;
  initiative?: number | null;
  hp?: number;
  hpMax?: number;
  tempHp?: number;
  hpPercent?: number;
  hpSteps?: ConnectorHpSteps;
  hpWords?: ConnectorHpWords | string;
  hpView?: ConnectorHpView;
  ac?: number;
  conditions: Record<string, number | null>;
  isDefeated: boolean;
  tokenImageUrl?: string | null;
}

export interface ConnectorFightState {
  schema: typeof CONNECTOR_SCHEMA;
  fightId: string;
  phase: ConnectorPhase;
  round: number;
  version: number;
  currentCombatantId: string | null;
  /** GM-only exception: true when a hidden creature is acting (currentCombatantId is null). */
  hiddenTurn?: boolean;
  /** Player-only: true only when this player may end their own PC's active turn. */
  canEndTurn?: boolean;
  combatants: ConnectorCombatant[];
}

export interface ConnectorStatblockIwrEntry {
  type: string;
  value: number;
  exceptions?: string[];
}

export interface ConnectorStatblockStrike {
  name: string;
  attackBonus: number;
  damageFormula: string;
  damageType: string;
  traits?: string[];
  effectNote?: string | null;
}

export interface ConnectorStatblockSpell {
  name: string;
  tradition?: string | null;
  dc?: number | null;
  attackBonus?: number | null;
  rank?: number | null;
  description?: string | null;
}

export interface ConnectorStatblockAbility {
  name: string;
  actions?: string | null;
  traits?: string[];
  description?: string | null;
}

export interface ConnectorStatblock {
  schema: typeof CONNECTOR_SCHEMA;
  combatantId: string;
  kind: "creature" | "hazard";
  name: string;
  level: number;
  traits: string[];
  ac: number;
  hpMax: number;
  hardness?: number | null;
  perception: number;
  speed: string;
  saves: {
    fortitude: number;
    reflex: number;
    will: number;
  };
  iwr: {
    immunities: string[];
    weaknesses: ConnectorStatblockIwrEntry[];
    resistances: ConnectorStatblockIwrEntry[];
  };
  strikes: ConnectorStatblockStrike[];
  spells: ConnectorStatblockSpell[];
  abilities: ConnectorStatblockAbility[];
}

export interface ConnectorDamageEntry {
  amount: number;
  type: string;
}

export interface ConnectorActionSaveSpec {
  type: "reflex" | "fortitude" | "will";
  dc: number;
  basic: boolean;
}

export interface ConnectorActionAttackSpec {
  die: number;
  total: number;
}

export type ConnectorCommand =
  | { type: "PING" }
  | {
      type: "BEGIN_COMBAT";
      fightId: string;
    }
  | {
      type: "ADVANCE_TURN";
      fightId: string;
      delta: 1 | -1;
      expectedCurrentId?: string | null;
      expectedRound?: number;
      expectedVersion?: number;
    }
  | {
      type: "END_BATTLE";
      fightId: string;
    }
  | {
      type: "APPLY_HP_DELTA";
      fightId: string;
      combatantId: string;
      delta: number;
      damageType?: string;
      iwrNote?: string;
    }
  | {
      type: "SET_CONDITION";
      fightId: string;
      combatantId: string;
      name: string;
      value?: number | null;
      rounds?: number | null;
    }
  | {
      type: "REMOVE_CONDITION";
      fightId: string;
      combatantId: string;
      name: string;
    }
  | {
      type: "SUBMIT_INITIATIVE";
      fightId: string;
      combatantId: string;
      value: number;
    }
  | {
      type: "SET_TEMP_HP";
      fightId: string;
      combatantId: string;
      tempHp: number;
    }
  | {
      type: "END_TURN";
      fightId: string;
      expectedCurrentId: string;
      expectedRound: number;
    }
  | {
      type: "REPORT_ACTION";
      fightId: string;
      actorId: string;
      name: string;
      damage: ConnectorDamageEntry[];
      targets: string[];
      save?: ConnectorActionSaveSpec;
      attack?: ConnectorActionAttackSpec;
    };

export interface ConnectorCommandEnvelope {
  schema: typeof CONNECTOR_SCHEMA;
  requestId: string;
  origin: "obr";
  command: ConnectorCommand;
}

export interface ConnectorCommandResult {
  ok: boolean;
  status?: number;
  code?: string;
  error?: string;
  version?: number;
  ignored?: boolean;
  role?: ConnectorRole;
  serverTime?: string;
  state?: ConnectorFightState;
}

export interface ConnectorConfig {
  enabled: boolean;
  transport: ConnectorTransportMode;
  baseUrl: string;
  wsUrl: string;
  token: string;
  selectedFightId?: string;
  pollIntervalMs?: number;
}

/** Deliberately empty signal so zero fight data ever travels over OBR.broadcast. */
export type ConnectorNudgePayload = Record<string, never>;

export interface ConnectorMapPlacement {
  key: string; // `${fightId}:${combatantId}`
  fightId: string;
  combatantId: string;
  linkedTokenId?: string;
  position?: { x: number; y: number };
  gridCell?: { x: number; y: number };
  scale?: { x: number; y: number };
  rotation?: number;
  tokenSnapshot?: TokenSnapshot;
  updatedAt: number;
}

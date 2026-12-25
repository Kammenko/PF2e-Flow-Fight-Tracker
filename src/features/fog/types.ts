import type { TokenSnapshot } from "../../core/types";

export type FogVisionMode =
  | "off"
  | "directional_individual"
  | "directional_shared"
  | "reveal_all";

export interface TokenVisionOverride {
  tokenId: string;
  /** Vision cone angle in degrees (30..360). Undefined inherits global default. */
  coneAngleDeg?: number;
  /** Vision range in feet (5..300). Undefined inherits global or PF2e sheet sense. */
  rangeFt?: number;
  /**
   * Offset in degrees added to OBR `item.rotation` so tokens whose artwork faces
   * up/down/left/right align with the vision cone (0 = right/+X or OBR default top).
   */
  facingOffsetDeg?: number;
  /** Set false to disable vision emission for this specific token. */
  enabled?: boolean;
}

export interface FogGlobalConfig {
  mode: FogVisionMode;
  /** Default cone angle in degrees (e.g. 90, 120, 180, 360). */
  defaultConeAngleDeg: number;
  /** Soft peripheral falloff added to outerAngle in degrees (default 18). */
  softEdgeDeg: number;
  /** Default vision range in feet when not overridden (default 60). */
  defaultRangeFt: number;
  /** Global facing offset applied to token rotation (default -90 so 0 deg = facing UP/North). */
  defaultFacingOffsetDeg: number;
  /** When true, previously seen tiles stay dimmed showing static map/structures. */
  rememberExplored: boolean;
  /** Opacity of the dim shroud over explored-but-unseen areas (0.35..0.85, default 0.58). */
  exploredShroudOpacity: number;
  /** When true, GM hides enemy tokens on shared scene and players see local live mirrors ONLY in active sight. */
  hideOutOfSightTokens: boolean;
  /** Incremented by GM to wipe players' locally persisted explored tile memory. */
  exploredResetNonce: number;
  /** Optional per-token overrides keyed by tokenId. */
  tokenOverrides: Record<string, TokenVisionOverride>;
  /** Party PC token IDs owned by players (used to identify viewers cleanly). */
  partyTokenIds: string[];
  updatedAt: number;
}

export interface FogPoint {
  x: number;
  y: number;
}

export interface FogWallSegment {
  wallId: string;
  a: FogPoint;
  b: FogPoint;
  blocking: boolean;
  isDoor?: boolean;
}

export interface FogDoorInfo {
  id: string;
  name: string;
  blocking: boolean;
}

export interface FogViewer {
  tokenId: string;
  position: FogPoint;
  /** Facing angle in standard screen degrees (0 = East/+X, 90 = South/+Y, -90 = North/-Y). */
  facingDeg: number;
  coneAngleDeg: number;
  rangePx: number;
}

/**
 * Lightweight broadcast snapshot of GM-hidden enemy/NPC tokens so players'
 * browsers can render local live mirrors strictly when inside active line-of-sight.
 */
export interface FogHiddenTokenInfo {
  tokenId: string;
  name: string;
  position: FogPoint;
  rotation: number;
  scale: { x: number; y: number };
  tokenSnapshot?: TokenSnapshot;
  /** True when the creature is Stealthed / GM-hidden in Battle Tracker (never shown even in LOS). */
  isStealthed: boolean;
}

export interface FogHiddenTokensPayload {
  tokens: FogHiddenTokenInfo[];
  updatedAt: number;
}

export const DEFAULT_FOG_CONFIG: FogGlobalConfig = {
  mode: "off",
  defaultConeAngleDeg: 110,
  softEdgeDeg: 18,
  defaultRangeFt: 60,
  defaultFacingOffsetDeg: -90,
  rememberExplored: true,
  exploredShroudOpacity: 0.58,
  hideOutOfSightTokens: true,
  exploredResetNonce: 0,
  tokenOverrides: {},
  partyTokenIds: [],
  updatedAt: 0,
};

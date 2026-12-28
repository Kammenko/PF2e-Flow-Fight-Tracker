import type { TokenSnapshot } from "../../core/types";

export type FogVisionMode =
  | "off"
  | "directional_individual"
  | "directional_shared"
  | "reveal_all";

export type WeakSenseKind = "hearing" | "scent" | "tremorsense" | "lifesense";

export interface WeakSenseEntry {
  kind: WeakSenseKind;
  /** Detection radius in feet (e.g. 30 ft). Works in 360 degrees around the viewer. */
  rangeFt: number;
  /**
   * Whether this sense can detect through walls:
   * - `hearing`: true (automatically halved/muffled through walls)
   * - `tremorsense` / `lifesense`: true (full range through walls)
   * - `scent`: false (blocked by solid walls, detects 360° in open corridors & behind back)
   */
  throughWalls: boolean;
  enabled: boolean;
}

export interface TokenVisionOverride {
  tokenId: string;
  /** Optional friendly label for non-PC tokens configured individually by the GM. */
  label?: string;
  /**
   * Which player sees through this token in `directional_individual` mode:
   * - undefined / "": Auto (linked Pathbuilder sheet or OBR token creator)
   * - "__ALL__": Every player sees through this token (e.g. shared torch/lantern/scout)
   * - <playerId>: That specific Owlbear player
   */
  ownerPlayerId?: string;
  /** Friendly player name backup in case playerId changes across reconnects. */
  ownerPlayerName?: string;
  /** Vision cone angle in degrees (30..360). Undefined inherits global default. */
  coneAngleDeg?: number;
  /** Vision range in feet (5..300). Undefined inherits global or PF2e sheet sense. */
  rangeFt?: number;
  /**
   * Offset in degrees added to OBR `item.rotation` so tokens whose artwork faces
   * up/down/left/right align with the vision cone (-90 = Top/Up, 0 = Right, 90 = Down, 180 = Left).
   */
  facingOffsetDeg?: number;
  /** Set false to blind/disable vision emission for this specific token. */
  enabled?: boolean;
  /** Optional per-token imprecise/weak senses overriding global defaults. */
  weakSenses?: WeakSenseEntry[];
}

export interface FogGlobalConfig {
  mode: FogVisionMode;
  /**
   * Opt-in house rule: restrict sight to a directional facing cone instead of PF2e RAW 360° vision.
   * Default `false` (PF2e RAW 360° line-of-sight).
   */
  directionalVisionEnabled?: boolean;
  /** Default cone angle in degrees when `directionalVisionEnabled` is true (e.g. 90, 110, 120, 180). */
  defaultConeAngleDeg: number;
  /** Soft peripheral falloff in degrees (reserved for smooth visuals). */
  softEdgeDeg: number;
  /** Default vision range in feet when not overridden (default 60). */
  defaultRangeFt: number;
  /** Global facing offset applied to token rotation (default -90 so 0 deg = facing UP/North). */
  defaultFacingOffsetDeg: number;
  /** Default weak/imprecise senses applied to viewers unless overridden per token. */
  defaultWeakSenses: WeakSenseEntry[];
  /** When true, previously seen tiles stay dimmed showing static map/structures. */
  rememberExplored: boolean;
  /** Opacity of the dim shroud over explored-but-unseen areas (0.35..0.85, default 0.58). */
  exploredShroudOpacity: number;
  /** When true, GM hides enemy tokens on shared scene and players see local live mirrors ONLY in active sight. */
  hideOutOfSightTokens: boolean;
  /** When true, player tokens are locked against free dragging; players move via Click-to-Move destination tile. */
  lockTokenMovement: boolean;
  /** When true, Click-to-Move blocks movement paths crossing solid walls or closed doors. */
  blockMovementThroughWalls: boolean;
  /** When true, Click-to-Move automatically rotates the token to face its movement direction. */
  autoFaceOnMove: boolean;
  /** When true, vision accounts for 3D elevation (platforms, pits, token altitude, and wall heights). Default true. */
  elevationAwareVision?: boolean;
  /** Incremented by GM to wipe players' locally persisted explored tile memory. */
  exploredResetNonce: number;
  /** Per-token individual vision & weak-sense settings keyed by tokenId. */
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
  /** Optional wall height in feet above `baseElevationFt`. Null/undefined = full floor-to-ceiling wall. */
  heightFt?: number | null;
  /** Optional base floor elevation of the wall in feet (default 0). */
  baseElevationFt?: number;
}

export interface FogDoorInfo {
  id: string;
  name: string;
  blocking: boolean;
  heightFt?: number | null;
}

export interface FogViewer {
  tokenId: string;
  position: FogPoint;
  /** Facing angle in standard screen degrees (0 = East/+X, 90 = South/+Y, -90 = North/-Y). */
  facingDeg: number;
  coneAngleDeg: number;
  rangePx: number;
  /** Standing/flying base elevation in feet (default 0). Eye height is `elevationFt + 5`. */
  elevationFt?: number;
  /** Weak/imprecise senses active on this viewer (360-degree mystery ping detection). */
  weakSenses?: WeakSenseEntry[];
}

export interface DetectedWeakSensePing {
  tokenId: string;
  position: FogPoint;
  senseKind: WeakSenseKind;
  label: string;
  muffled: boolean;
}

/**
 * Lightweight broadcast snapshot of GM-hidden enemy/NPC tokens so players'
 * browsers can render local live mirrors strictly when inside active line-of-sight
 * and mystery pings when detected only by weak/imprecise senses.
 */
export interface FogHiddenTokenInfo {
  tokenId: string;
  name: string;
  position: FogPoint;
  rotation: number;
  scale: { x: number; y: number };
  tokenSnapshot?: TokenSnapshot;
  /** Base elevation of this hidden token in feet (default 0). */
  elevationFt?: number;
  /** True when the creature is Stealthed / GM-hidden in Battle Tracker (never shown even in LOS). */
  isStealthed: boolean;
}

export interface FogHiddenTokensPayload {
  tokens: FogHiddenTokenInfo[];
  updatedAt: number;
}

export interface TokenMoveRequestPayload {
  requestId: string;
  tokenId: string;
  playerId: string;
  playerName: string;
  toPosition: FogPoint;
  rotation?: number;
  at: number;
}

export const DEFAULT_WEAK_SENSES: WeakSenseEntry[] = [
  { kind: "hearing", rangeFt: 30, throughWalls: true, enabled: true },
  { kind: "scent", rangeFt: 30, throughWalls: false, enabled: false },
  { kind: "tremorsense", rangeFt: 30, throughWalls: true, enabled: false },
  { kind: "lifesense", rangeFt: 30, throughWalls: true, enabled: false },
];

export const WEAK_SENSE_META: Record<
  WeakSenseKind,
  { label: string; pingText: string; color: string; defaultThroughWalls: boolean }
> = {
  hearing: {
    label: "Hearing",
    pingText: "? Sound",
    color: "#fbbf24",
    defaultThroughWalls: true,
  },
  scent: {
    label: "Scent",
    pingText: "? Scent",
    color: "#34d399",
    defaultThroughWalls: false,
  },
  tremorsense: {
    label: "Tremorsense",
    pingText: "? Tremor",
    color: "#a78bfa",
    defaultThroughWalls: true,
  },
  lifesense: {
    label: "Lifesense",
    pingText: "? Presence",
    color: "#38bdf8",
    defaultThroughWalls: true,
  },
};

export const DEFAULT_FOG_CONFIG: FogGlobalConfig = {
  mode: "off",
  directionalVisionEnabled: false,
  defaultConeAngleDeg: 110,
  softEdgeDeg: 18,
  defaultRangeFt: 60,
  defaultFacingOffsetDeg: -90,
  defaultWeakSenses: DEFAULT_WEAK_SENSES.map((s) => ({ ...s })),
  rememberExplored: true,
  exploredShroudOpacity: 0.58,
  hideOutOfSightTokens: true,
  lockTokenMovement: false,
  blockMovementThroughWalls: true,
  autoFaceOnMove: false,
  elevationAwareVision: true,
  exploredResetNonce: 0,
  tokenOverrides: {},
  partyTokenIds: [],
  updatedAt: 0,
};

/**
 * PF2e RAW uses 360° vision. Directional facing cones apply only when the GM
 * explicitly enables `directionalVisionEnabled`.
 */
export function getEffectiveConeAngleDeg(
  config: Pick<FogGlobalConfig, "directionalVisionEnabled" | "defaultConeAngleDeg">,
  tokenOverride?: Pick<TokenVisionOverride, "coneAngleDeg">
): number {
  if (!config.directionalVisionEnabled) {
    return 360;
  }
  const raw = tokenOverride?.coneAngleDeg ?? config.defaultConeAngleDeg ?? 110;
  return Math.max(30, Math.min(360, raw));
}

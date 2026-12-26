import type { CharacterSheet } from "../../core/types";
import {
  WEAK_SENSE_META,
  type DetectedWeakSensePing,
  type FogGlobalConfig,
  type FogHiddenTokenInfo,
  type FogPoint,
  type FogViewer,
  type FogWallSegment,
  type WeakSenseEntry,
} from "./types.ts";

/** Normalizes any degree value into [0, 360). */
export function normalizeAngleDeg(deg: number): number {
  const mod = deg % 360;
  return mod < 0 ? mod + 360 : mod;
}

/** Returns shortest signed angular difference (b - a) in (-180, 180]. */
export function shortestAngleDiffDeg(a: number, b: number): number {
  let diff = normalizeAngleDeg(b) - normalizeAngleDeg(a);
  if (diff > 180) diff -= 360;
  if (diff <= -180) diff += 360;
  return diff;
}

function orient2d(a: FogPoint, b: FogPoint, c: FogPoint): number {
  return (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
}

/**
 * Strict segment-segment intersection test (returns true when segment AB crosses CD).
 * Uses a tiny epsilon to avoid blocking vision right on a wall's open endpoint.
 */
export function segmentsIntersect(
  a: FogPoint,
  b: FogPoint,
  c: FogPoint,
  d: FogPoint
): boolean {
  const eps = 1e-6;
  if (
    Math.max(a.x, b.x) < Math.min(c.x, d.x) - eps ||
    Math.max(c.x, d.x) < Math.min(a.x, b.x) - eps ||
    Math.max(a.y, b.y) < Math.min(c.y, d.y) - eps ||
    Math.max(c.y, d.y) < Math.min(a.y, b.y) - eps
  ) {
    return false;
  }

  const o1 = orient2d(a, b, c);
  const o2 = orient2d(a, b, d);
  const o3 = orient2d(c, d, a);
  const o4 = orient2d(c, d, b);

  if (
    ((o1 > eps && o2 < -eps) || (o1 < -eps && o2 > eps)) &&
    ((o3 > eps && o4 < -eps) || (o3 < -eps && o4 > eps))
  ) {
    return true;
  }

  const onSegment = (p: FogPoint, q: FogPoint, r: FogPoint) =>
    r.x >= Math.min(p.x, q.x) - eps &&
    r.x <= Math.max(p.x, q.x) + eps &&
    r.y >= Math.min(p.y, q.y) - eps &&
    r.y <= Math.max(p.y, q.y) + eps;

  if (Math.abs(o1) <= eps && onSegment(a, b, c)) return true;
  if (Math.abs(o2) <= eps && onSegment(a, b, d)) return true;
  if (Math.abs(o3) <= eps && onSegment(c, d, a)) return true;
  if (Math.abs(o4) <= eps && onSegment(c, d, b)) return true;

  return false;
}

/**
 * Checks unobstructed 2D line-of-sight between `origin` and `target` across all
 * blocking wall segments.
 */
export function hasLineOfSight(
  origin: FogPoint,
  target: FogPoint,
  walls: FogWallSegment[]
): boolean {
  for (const wall of walls) {
    if (!wall.blocking) continue;
    if (segmentsIntersect(origin, target, wall.a, wall.b)) {
      return false;
    }
  }
  return true;
}

/**
 * Tests whether `target` is inside a viewer's range, directional facing cone,
 * and unblocked by walls.
 */
export function isPointInVisionCone(params: {
  viewer: FogViewer;
  target: FogPoint;
  walls: FogWallSegment[];
  personalSpacePx?: number;
}): boolean {
  const { viewer, target, walls, personalSpacePx = 8 } = params;
  const dx = target.x - viewer.position.x;
  const dy = target.y - viewer.position.y;
  const distSq = dx * dx + dy * dy;

  if (distSq <= personalSpacePx * personalSpacePx) {
    return true;
  }
  if (viewer.rangePx <= 0 || distSq > viewer.rangePx * viewer.rangePx) {
    return false;
  }

  const clampedAngle = Math.max(0, Math.min(360, viewer.coneAngleDeg));
  if (clampedAngle <= 0) return false;

  if (clampedAngle < 359.5) {
    const angleToTargetDeg = (Math.atan2(dy, dx) * 180) / Math.PI;
    const diff = Math.abs(shortestAngleDiffDeg(viewer.facingDeg, angleToTargetDeg));
    if (diff > clampedAngle / 2) {
      return false;
    }
  }

  return hasLineOfSight(viewer.position, target, walls);
}

export function gridCellKey(gx: number, gy: number): string {
  return `${gx},${gy}`;
}

export function parseGridCellKey(key: string): { gx: number; gy: number } | null {
  const parts = key.split(",");
  if (parts.length !== 2) return null;
  const gx = Number(parts[0]);
  const gy = Number(parts[1]);
  if (!Number.isFinite(gx) || !Number.isFinite(gy)) return null;
  return { gx, gy };
}

/**
 * Samples grid squares around all active viewers and returns the set of
 * currently visible grid cell keys (`"gx,gy"`).
 */
export function computeVisibleGridCells(params: {
  viewers: FogViewer[];
  walls: FogWallSegment[];
  dpi: number;
}): Set<string> {
  const { viewers, walls, dpi } = params;
  const visible = new Set<string>();
  if (dpi <= 0 || viewers.length === 0) return visible;

  const half = dpi / 2;
  for (const viewer of viewers) {
    if (viewer.rangePx <= 0 || viewer.coneAngleDeg <= 0) continue;
    const maxCells = Math.ceil(viewer.rangePx / dpi) + 1;
    const originGx = Math.floor(viewer.position.x / dpi);
    const originGy = Math.floor(viewer.position.y / dpi);

    // Viewer always sees the square they occupy
    visible.add(gridCellKey(originGx, originGy));

    for (let dx = -maxCells; dx <= maxCells; dx++) {
      for (let dy = -maxCells; dy <= maxCells; dy++) {
        const gx = originGx + dx;
        const gy = originGy + dy;
        const key = gridCellKey(gx, gy);
        if (visible.has(key)) continue;

        const center: FogPoint = {
          x: gx * dpi + half,
          y: gy * dpi + half,
        };
        if (
          isPointInVisionCone({
            viewer,
            target: center,
            walls,
            personalSpacePx: dpi * 0.45,
          })
        ) {
          visible.add(key);
        }
      }
    }
  }

  return visible;
}

/**
 * Returns the subset of explored grid cells that are NOT currently in active
 * line-of-sight — these receive the dimmed static-map shroud while live tokens
 * on them remain hidden!
 */
export function computeExploredOnlyCells(
  explored: Set<string>,
  currentlyVisible: Set<string>
): Set<string> {
  const exploredOnly = new Set<string>();
  for (const key of explored) {
    if (!currentlyVisible.has(key)) {
      exploredOnly.add(key);
    }
  }
  return exploredOnly;
}

export interface HorizontalCellRun {
  gx: number;
  gy: number;
  widthCells: number;
}

/**
 * Run-length merges adjacent horizontal grid cells into minimal disjoint
 * rectangles so an entire 50x50 dungeon map renders in ONE super-fast path
 * with zero overlapping-hole artifacts!
 */
export function mergeGridCellsToHorizontalRuns(
  cells: Set<string>
): HorizontalCellRun[] {
  const rows = new Map<number, number[]>();
  for (const key of cells) {
    const parsed = parseGridCellKey(key);
    if (!parsed) continue;
    let list = rows.get(parsed.gy);
    if (!list) {
      list = [];
      rows.set(parsed.gy, list);
    }
    list.push(parsed.gx);
  }

  const runs: HorizontalCellRun[] = [];
  const sortedYs = Array.from(rows.keys()).sort((a, b) => a - b);
  for (const gy of sortedYs) {
    const xs = rows.get(gy)!.sort((a, b) => a - b);
    if (xs.length === 0) continue;
    let start = xs[0];
    let prev = xs[0];
    for (let i = 1; i < xs.length; i++) {
      if (xs[i] === prev + 1) {
        prev = xs[i];
      } else {
        runs.push({ gx: start, gy, widthCells: prev - start + 1 });
        start = xs[i];
        prev = xs[i];
      }
    }
    runs.push({ gx: start, gy, widthCells: prev - start + 1 });
  }
  return runs;
}

/**
 * Computes mutually disjoint unexplored grid runs within `[minGx..maxGx, minGy..maxGy]`
 * for purely local player pitch-black fog (so the GM's shared scene fog stays OFF!).
 */
export function computeUnexploredCellRuns(params: {
  bounds: { minGx: number; maxGx: number; minGy: number; maxGy: number };
  visibleCells: Set<string>;
  exploredCells: Set<string>;
}): HorizontalCellRun[] {
  const { bounds, visibleCells, exploredCells } = params;
  const runs: HorizontalCellRun[] = [];

  for (let gy = bounds.minGy; gy <= bounds.maxGy; gy++) {
    let runStart: number | null = null;
    for (let gx = bounds.minGx; gx <= bounds.maxGx; gx++) {
      const k = gridCellKey(gx, gy);
      const revealed = visibleCells.has(k) || exploredCells.has(k);
      if (!revealed) {
        if (runStart === null) runStart = gx;
      } else if (runStart !== null) {
        runs.push({ gx: runStart, gy, widthCells: gx - runStart });
        runStart = null;
      }
    }
    if (runStart !== null) {
      runs.push({
        gx: runStart,
        gy,
        widthCells: bounds.maxGx - runStart + 1,
      });
    }
  }

  return runs;
}

/**
 * Determines which GM-hidden tokens should be shown as live local mirrors on a
 * player's map right now.
 */
export function filterVisibleHiddenTokens(params: {
  mode: FogGlobalConfig["mode"];
  hiddenTokens: FogHiddenTokenInfo[];
  viewers: FogViewer[];
  walls: FogWallSegment[];
  dpi: number;
}): FogHiddenTokenInfo[] {
  const { mode, hiddenTokens, viewers, walls, dpi } = params;
  if (mode === "off") return [];
  if (mode === "reveal_all") {
    return hiddenTokens.filter((t) => !t.isStealthed);
  }
  if (viewers.length === 0) return [];

  const result: FogHiddenTokenInfo[] = [];
  for (const tok of hiddenTokens) {
    if (tok.isStealthed) continue;
    const seen = viewers.some((viewer) =>
      isPointInVisionCone({
        viewer,
        target: tok.position,
        walls,
        personalSpacePx: Math.max(12, dpi * 0.4),
      })
    );
    if (seen) {
      result.push(tok);
    }
  }
  return result;
}

/**
 * Detects unseen, non-stealthed enemies via PF2e weak / imprecise senses
 * (Hearing, Scent, Tremorsense, Lifesense):
 * - Works in 360° around the viewer (even behind their facing cone!).
 * - Skips enemies already visually observed (`visibleTokenIds`).
 * - Skips stealthed/undetected enemies (`isStealthed: true`).
 * - Wall behavior:
 *   - `hearing` with `throughWalls: true`: detects through walls at HALF range (muffled!).
 *   - `tremorsense` / `lifesense` with `throughWalls: true`: full range through walls.
 *   - `scent` (or any sense with `throughWalls: false`): requires unobstructed LOS,
 *     still detects behind the viewer's back in open rooms/corridors.
 */
export function detectWeakSensePings(params: {
  mode: FogGlobalConfig["mode"];
  hiddenTokens: FogHiddenTokenInfo[];
  visibleTokenIds: Set<string>;
  viewers: FogViewer[];
  walls: FogWallSegment[];
  dpi: number;
}): DetectedWeakSensePing[] {
  const { mode, hiddenTokens, visibleTokenIds, viewers, walls, dpi } = params;
  if (mode === "off" || mode === "reveal_all" || dpi <= 0 || viewers.length === 0) {
    return [];
  }

  const pings: DetectedWeakSensePing[] = [];

  for (const tok of hiddenTokens) {
    if (tok.isStealthed) continue;
    if (visibleTokenIds.has(tok.tokenId)) continue;

    let bestPing: { ping: DetectedWeakSensePing; distSq: number } | null = null;

    for (const viewer of viewers) {
      const senses = viewer.weakSenses ?? [];
      if (senses.length === 0) continue;

      const dx = tok.position.x - viewer.position.x;
      const dy = tok.position.y - viewer.position.y;
      const distSq = dx * dx + dy * dy;
      let losChecked: boolean | null = null;
      const checkLos = () => {
        if (losChecked === null) {
          losChecked = hasLineOfSight(viewer.position, tok.position, walls);
        }
        return losChecked;
      };

      for (const sense of senses) {
        if (!sense.enabled || sense.rangeFt <= 0) continue;
        const baseRangePx = (sense.rangeFt / 5) * dpi;
        if (distSq > baseRangePx * baseRangePx) continue;

        const clearLos = checkLos();
        let detected = false;
        let muffled = false;

        if (clearLos) {
          detected = true;
        } else if (sense.throughWalls) {
          if (sense.kind === "hearing") {
            // Hearing through solid walls works at half range (muffled sound)
            const muffledPx = baseRangePx * 0.5;
            if (distSq <= muffledPx * muffledPx) {
              detected = true;
              muffled = true;
            }
          } else {
            // Tremorsense & Lifesense penetrate walls at full range
            detected = true;
          }
        }

        if (detected) {
          if (!bestPing || distSq < bestPing.distSq) {
            const meta = WEAK_SENSE_META[sense.kind];
            bestPing = {
              distSq,
              ping: {
                tokenId: tok.tokenId,
                position: { x: tok.position.x, y: tok.position.y },
                senseKind: sense.kind,
                label: muffled ? `${meta.pingText} (muffled)` : meta.pingText,
                muffled,
              },
            };
          }
        }
      }
    }

    if (bestPing) {
      pings.push(bestPing.ping);
    }
  }

  return pings;
}

/**
 * Converts a polyline `Wall` (`points[]` + `position` + `rotation` + `scale`)
 * into world-space `FogWallSegment[]`.
 */
export function wallPointsToWorldSegments(params: {
  wallId: string;
  points: FogPoint[];
  position: FogPoint;
  rotationDeg?: number;
  scale?: { x: number; y: number };
  blocking: boolean;
  isDoor?: boolean;
}): FogWallSegment[] {
  const {
    wallId,
    points,
    position,
    rotationDeg = 0,
    scale = { x: 1, y: 1 },
    blocking,
    isDoor,
  } = params;
  if (!Array.isArray(points) || points.length < 2) return [];

  const rad = (rotationDeg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);

  const transform = (p: FogPoint): FogPoint => {
    const sx = p.x * scale.x;
    const sy = p.y * scale.y;
    return {
      x: position.x + sx * cos - sy * sin,
      y: position.y + sx * sin + sy * cos,
    };
  };

  const segments: FogWallSegment[] = [];
  for (let i = 0; i < points.length - 1; i++) {
    segments.push({
      wallId,
      a: transform(points[i]),
      b: transform(points[i + 1]),
      blocking,
      isDoor,
    });
  }
  return segments;
}

/**
 * Infers a helpful default PF2e vision range (in feet) from a CharacterSheet's
 * traits/feats/ancestry when the GM hasn't set an explicit range override.
 */
export function inferPf2eVisionRangeFt(
  sheet: Pick<CharacterSheet, "ancestry" | "combatFeats"> | null | undefined,
  fallbackRangeFt: number
): number {
  if (!sheet) return fallbackRangeFt;
  const featText = (sheet.combatFeats?.featNames ?? []).join(" ").toLowerCase();
  const ancestry = (sheet.ancestry ?? "").toLowerCase();

  if (
    featText.includes("greater darkvision") ||
    featText.includes("darkvision") ||
    ancestry.includes("dwarf") ||
    ancestry.includes("orc") ||
    ancestry.includes("fetchling") ||
    ancestry.includes("goblin") ||
    ancestry.includes("kobold")
  ) {
    return Math.max(fallbackRangeFt, 60);
  }
  if (
    featText.includes("low-light") ||
    ancestry.includes("elf") ||
    ancestry.includes("gnome") ||
    ancestry.includes("strix")
  ) {
    return Math.max(fallbackRangeFt, 45);
  }
  return fallbackRangeFt;
}

/**
 * Auto-detects PF2e imprecise/weak senses (Scent, Tremorsense, Lifesense) from
 * a character's feats/ancestry on top of the global default weak senses.
 */
export function inferPf2eWeakSenses(
  sheet: Pick<CharacterSheet, "ancestry" | "combatFeats"> | null | undefined,
  defaults: WeakSenseEntry[]
): WeakSenseEntry[] {
  const cloned = defaults.map((s) => ({ ...s }));
  if (!sheet) return cloned;
  const featText = (sheet.combatFeats?.featNames ?? []).join(" ").toLowerCase();
  const ancestry = (sheet.ancestry ?? "").toLowerCase();

  const enableSense = (kind: WeakSenseEntry["kind"], rangeFt = 30) => {
    const existing = cloned.find((s) => s.kind === kind);
    if (existing) {
      existing.enabled = true;
      existing.rangeFt = Math.max(existing.rangeFt, rangeFt);
    } else {
      cloned.push({
        kind,
        rangeFt,
        throughWalls: WEAK_SENSE_META[kind].defaultThroughWalls,
        enabled: true,
      });
    }
  };

  if (
    featText.includes("scent") ||
    ancestry.includes("gnoll") ||
    ancestry.includes("kholo") ||
    ancestry.includes("shoony") ||
    ancestry.includes("kitsune") ||
    ancestry.includes("catfolk") ||
    ancestry.includes("ratfolk") ||
    ancestry.includes("ysoki")
  ) {
    enableSense("scent", 30);
  }
  if (featText.includes("tremorsense")) {
    enableSense("tremorsense", 30);
  }
  if (featText.includes("lifesense")) {
    enableSense("lifesense", 30);
  }
  return cloned;
}

/**
 * Resolves which scene CHARACTER token IDs a player sees through.
 * Supports:
 * 1. GM explicit `ownerPlayerId` (exact playerId, `"__ALL__"` shared light/scout, or `ownerPlayerName`)
 * 2. GM-assigned Pathbuilder sheets (`linkedSheetTokenIds`)
 * 3. Tokens created directly by this player in Owlbear (`createdUserId === playerId`)
 * 4. Player's manual fallback token selection (`playerFallbackTokenId`)
 * 5. In `directional_shared`, all party/configured tokens.
 */
export function resolvePlayerViewerTokenIds(params: {
  mode: FogGlobalConfig["mode"];
  playerId: string;
  playerName: string;
  linkedSheetTokenIds: string[];
  playerFallbackTokenId?: string | null;
  config: FogGlobalConfig;
  sceneTokens: Array<{ id: string; createdUserId?: string; name?: string }>;
}): Set<string> {
  const {
    mode,
    playerId,
    playerName,
    linkedSheetTokenIds,
    playerFallbackTokenId,
    config,
    sceneTokens,
  } = params;

  const owned = new Set<string>();
  const lowerPlayerName = playerName.trim().toLowerCase();

  // 1. Linked Pathbuilder sheets assigned to this player
  for (const tid of linkedSheetTokenIds) {
    if (tid) owned.add(tid);
  }

  // 2. Explicit GM per-token owner assignments (or "__ALL__" shared torches/scouts)
  for (const [tid, ov] of Object.entries(config.tokenOverrides ?? {})) {
    if (!ov) continue;
    if (ov.ownerPlayerId === "__ALL__") {
      owned.add(tid);
    } else if (ov.ownerPlayerId && ov.ownerPlayerId === playerId) {
      owned.add(tid);
    } else if (
      ov.ownerPlayerName &&
      lowerPlayerName &&
      ov.ownerPlayerName.trim().toLowerCase() === lowerPlayerName
    ) {
      owned.add(tid);
    }
  }

  // 3. Tokens created directly by this player in OBR
  for (const tok of sceneTokens) {
    if (tok.createdUserId && tok.createdUserId === playerId) {
      owned.add(tok.id);
    }
  }

  // 4. Player self-selected fallback token (when GM hasn't explicitly assigned one)
  if (owned.size === 0 && playerFallbackTokenId) {
    if (sceneTokens.some((t) => t.id === playerFallbackTokenId)) {
      owned.add(playerFallbackTokenId);
    }
  }

  if (mode === "directional_shared") {
    const shared = new Set<string>(owned);
    for (const tid of config.partyTokenIds ?? []) {
      if (tid) shared.add(tid);
    }
    for (const tid of Object.keys(config.tokenOverrides ?? {})) {
      shared.add(tid);
    }
    return shared;
  }

  return owned;
}

export interface EvaluatedClickMove {
  fromCell: { gx: number; gy: number };
  toCell: { gx: number; gy: number };
  snappedPosition: FogPoint;
  distanceFt: number;
  blockedByWall: boolean;
  facingRotationDeg: number;
}

/**
 * Pure PF2e 5-10-5 Click-to-Move path evaluator:
 * - Snaps the target pointer to the nearest grid square center,
 * - Calculates exact PF2e 5-10-5 movement distance in feet,
 * - Checks wall/closed-door obstruction along the straight path,
 * - Computes token rotation so the token faces its movement direction.
 */
export function evaluateClickMovePath(params: {
  fromPosition: FogPoint;
  targetPointer: FogPoint;
  dpi: number;
  walls: FogWallSegment[];
  blockThroughWalls: boolean;
  facingOffsetDeg: number;
  currentRotationDeg: number;
}): EvaluatedClickMove {
  const {
    fromPosition,
    targetPointer,
    dpi,
    walls,
    blockThroughWalls,
    facingOffsetDeg,
    currentRotationDeg,
  } = params;
  const safeDpi = dpi > 0 ? dpi : 150;
  const fromCell = {
    gx: Math.floor(fromPosition.x / safeDpi),
    gy: Math.floor(fromPosition.y / safeDpi),
  };
  const toCell = {
    gx: Math.floor(targetPointer.x / safeDpi),
    gy: Math.floor(targetPointer.y / safeDpi),
  };
  const snappedPosition: FogPoint = {
    x: toCell.gx * safeDpi + safeDpi / 2,
    y: toCell.gy * safeDpi + safeDpi / 2,
  };

  const dxCells = Math.abs(toCell.gx - fromCell.gx);
  const dyCells = Math.abs(toCell.gy - fromCell.gy);
  const diagonals = Math.min(dxCells, dyCells);
  const straights = Math.max(dxCells, dyCells) - diagonals;
  // Exact PF2e 5-10-5 alternating diagonal distance: every 2nd diagonal costs +5 extra ft
  const distanceFt = (straights + diagonals + Math.floor(diagonals / 2)) * 5;

  const sameCell = fromCell.gx === toCell.gx && fromCell.gy === toCell.gy;
  const blockedByWall =
    !sameCell &&
    blockThroughWalls &&
    !hasLineOfSight(fromPosition, snappedPosition, walls);

  let facingRotationDeg = currentRotationDeg;
  if (!sameCell) {
    const moveAngleDeg =
      (Math.atan2(
        snappedPosition.y - fromPosition.y,
        snappedPosition.x - fromPosition.x
      ) *
        180) /
      Math.PI;
    facingRotationDeg = normalizeAngleDeg(moveAngleDeg - facingOffsetDeg);
  }

  return {
    fromCell,
    toCell,
    snappedPosition,
    distanceFt,
    blockedByWall,
    facingRotationDeg,
  };
}

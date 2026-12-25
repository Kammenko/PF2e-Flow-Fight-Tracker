import type { CharacterSheet } from "../../core/types";
import type {
  FogGlobalConfig,
  FogHiddenTokenInfo,
  FogPoint,
  FogViewer,
  FogWallSegment,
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
  // Fast bounding-box rejection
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

  // Proper crossing
  if (
    ((o1 > eps && o2 < -eps) || (o1 < -eps && o2 > eps)) &&
    ((o3 > eps && o4 < -eps) || (o3 < -eps && o4 > eps))
  ) {
    return true;
  }

  // Segment endpoint lying strictly inside the other segment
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
 * - `coneAngleDeg >= 360` checks full 360-degree vision.
 * - `coneAngleDeg < 360` checks `|shortestAngleDiff(facingDeg, angleToTarget)| <= coneAngleDeg / 2`.
 * - A tiny close-proximity personal space (`personalSpacePx`) lets a viewer see their own tile cleanly.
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
 * Uses a multi-point check (center + slight offsets) only when needed, keeping
 * wall occlusion crisp and fast even on 200x200 maps.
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

/**
 * Determines which GM-hidden tokens should be shown as live local mirrors on a
 * player's map right now.
 * - Stealthed creatures (`isStealthed: true`) are NEVER revealed automatically.
 * - In `reveal_all`, all non-stealthed tokens are visible.
 * - In directional modes, a token is visible ONLY if at least one active viewer
 *   has unobstructed directional line-of-sight to it right now!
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

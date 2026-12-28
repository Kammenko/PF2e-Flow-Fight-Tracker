import type {
  AoeShape,
  AoeSpatialSummary,
  TokenRef,
} from "../../core/types";

export interface GridCoord {
  x: number;
  y: number;
}

export type EightDirection = "N" | "NE" | "E" | "SE" | "S" | "SW" | "W" | "NW";

export interface TokenFootprint {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  cells: GridCoord[];
}

export interface AoeComputationResult {
  cells: GridCoord[];
  originGrid: GridCoord;
  direction?: EightDirection;
  missingCasterToken?: boolean;
}

/**
 * Exact PF2e 5-10-5 alternating diagonal grid distance in feet.
 * Every 2nd diagonal costs 10 ft instead of 5 ft:
 *   distance = (max(|dx|, |dy|) + floor(min(|dx|, |dy|) / 2)) * 5
 */
export function pf2eDistanceFt(dx: number, dy: number): number {
  const adx = Math.abs(dx);
  const ady = Math.abs(dy);
  const dMin = Math.min(adx, ady);
  const dMax = Math.max(adx, ady);
  return (dMax + Math.floor(dMin / 2)) * 5;
}

export function worldToGridCell(worldX: number, worldY: number, dpi: number): GridCoord {
  return {
    x: Math.floor(worldX / dpi),
    y: Math.floor(worldY / dpi),
  };
}

export function worldToGridIntersection(
  worldX: number,
  worldY: number,
  dpi: number
): GridCoord {
  return {
    x: Math.round(worldX / dpi),
    y: Math.round(worldY / dpi),
  };
}

/**
 * Computes all grid cells occupied by a token (1x1 Medium/Small, 2x2 Large, etc.).
 */
export function getTokenFootprint(token: TokenRef, dpi: number): TokenFootprint {
  const w = Math.max(1, token.gridSize?.width ?? 1);
  const h = Math.max(1, token.gridSize?.height ?? 1);

  const minX =
    w === 1
      ? Math.floor(token.position.x / dpi)
      : Math.round(token.position.x / dpi - w / 2);
  const minY =
    h === 1
      ? Math.floor(token.position.y / dpi)
      : Math.round(token.position.y / dpi - h / 2);
  const maxX = minX + w - 1;
  const maxY = minY + h - 1;

  const cells: GridCoord[] = [];
  for (let x = minX; x <= maxX; x++) {
    for (let y = minY; y <= maxY; y++) {
      cells.push({ x, y });
    }
  }

  return { minX, minY, maxX, maxY, cells };
}

function makeSingleCellFootprint(cell: GridCoord): TokenFootprint {
  return {
    minX: cell.x,
    minY: cell.y,
    maxX: cell.x,
    maxY: cell.y,
    cells: [cell],
  };
}

function isInsideFootprint(gx: number, gy: number, fp: TokenFootprint): boolean {
  return gx >= fp.minX && gx <= fp.maxX && gy >= fp.minY && gy <= fp.maxY;
}

/**
 * Snaps a direction vector (dx, dy) in screen/world coordinates (Y+ = South)
 * to one of the 8 PF2e compass directions.
 */
export function snapToEightDirection(dx: number, dy: number): EightDirection {
  if (dx === 0 && dy === 0) return "E";
  const angleDeg = (Math.atan2(dy, dx) * 180) / Math.PI;
  const normalized = (angleDeg + 360) % 360;
  const sector = Math.round(normalized / 45) % 8;
  const dirs: EightDirection[] = ["E", "SE", "S", "SW", "W", "NW", "N", "NE"];
  return dirs[sector];
}

/**
 * PF2e Burst: snaps to a grid intersection (ix, iy) and expands by radiusFt
 * in 5-10-5 squares. (e.g. 5-ft = 4 sq, 10-ft = 12 sq, 20-ft = 44 sq).
 */
export function computeBurstSquares(
  intersection: GridCoord,
  radiusFt: number
): GridCoord[] {
  const maxStep = Math.ceil(radiusFt / 5);
  const cells: GridCoord[] = [];

  for (let gx = intersection.x - maxStep; gx < intersection.x + maxStep; gx++) {
    for (let gy = intersection.y - maxStep; gy < intersection.y + maxStep; gy++) {
      const dx = gx >= intersection.x ? gx - intersection.x + 1 : intersection.x - gx;
      const dy = gy >= intersection.y ? gy - intersection.y + 1 : intersection.y - gy;
      if (pf2eDistanceFt(dx, dy) <= radiusFt) {
        cells.push({ x: gx, y: gy });
      }
    }
  }

  return cells;
}

/**
 * PF2e Cone: originates strictly outward from the caster's space in 8 directions.
 * - Orthogonal: first square shares an edge with caster's space (|lat| <= f - 1).
 * - Diagonal: first square touches a corner of caster's space (dx >= 1, dy >= 1).
 * Never overlaps the caster's own square(s).
 */
export function computeConeSquares(
  casterOrigin: GridCoord | TokenFootprint,
  direction: EightDirection,
  sizeFt: number
): GridCoord[] {
  const fp =
    "cells" in casterOrigin ? casterOrigin : makeSingleCellFootprint(casterOrigin);
  const maxStep = Math.ceil(sizeFt / 5);
  const cells: GridCoord[] = [];
  const seen = new Set<string>();

  const addCell = (gx: number, gy: number) => {
    if (isInsideFootprint(gx, gy, fp)) return;
    const key = `${gx},${gy}`;
    if (!seen.has(key)) {
      seen.add(key);
      cells.push({ x: gx, y: gy });
    }
  };

  const diagConfig: Partial<
    Record<EightDirection, { sx: number; sy: number; ax: number; ay: number }>
  > = {
    NE: { sx: 1, sy: -1, ax: fp.maxX, ay: fp.minY },
    SE: { sx: 1, sy: 1, ax: fp.maxX, ay: fp.maxY },
    SW: { sx: -1, sy: 1, ax: fp.minX, ay: fp.maxY },
    NW: { sx: -1, sy: -1, ax: fp.minX, ay: fp.minY },
  };

  const diag = diagConfig[direction];
  if (diag) {
    for (let dx = 1; dx <= maxStep; dx++) {
      for (let dy = 1; dy <= maxStep; dy++) {
        if (pf2eDistanceFt(dx, dy) <= sizeFt) {
          addCell(diag.ax + diag.sx * dx, diag.ay + diag.sy * dy);
        }
      }
    }
    return cells;
  }

  // Orthogonal cone: shoots outward from the facing edge of the caster's space.
  // First square shares an edge with the token space (|lat| <= f - 1 for 90-deg fan).
  const midX = Math.floor((fp.minX + fp.maxX) / 2);
  const midY = Math.floor((fp.minY + fp.maxY) / 2);

  for (let f = 1; f <= maxStep; f++) {
    const maxLat = f - 1;
    for (let lat = -maxLat; lat <= maxLat; lat++) {
      if (pf2eDistanceFt(f, Math.abs(lat)) <= sizeFt) {
        switch (direction) {
          case "E":
            addCell(fp.maxX + f, midY + lat);
            break;
          case "W":
            addCell(fp.minX - f, midY + lat);
            break;
          case "S":
            addCell(midX + lat, fp.maxY + f);
            break;
          case "N":
            addCell(midX + lat, fp.minY - f);
            break;
        }
      }
    }
  }

  return cells;
}

/**
 * PF2e Emanation: radiates outward from every side of the caster's token space
 * in 5-10-5 squares, with an optional includeCaster toggle.
 */
export function computeEmanationSquares(
  casterOrigin: GridCoord | TokenFootprint,
  radiusFt: number,
  includeCaster: boolean
): GridCoord[] {
  const fp =
    "cells" in casterOrigin ? casterOrigin : makeSingleCellFootprint(casterOrigin);
  const maxStep = Math.ceil(radiusFt / 5);
  const cells: GridCoord[] = [];

  for (let gx = fp.minX - maxStep; gx <= fp.maxX + maxStep; gx++) {
    for (let gy = fp.minY - maxStep; gy <= fp.maxY + maxStep; gy++) {
      const inside = isInsideFootprint(gx, gy, fp);
      if (inside) {
        if (includeCaster) {
          cells.push({ x: gx, y: gy });
        }
        continue;
      }

      // PF2e emanation measures outward from the nearest square of the caster's space
      const dx = gx < fp.minX ? fp.minX - gx : gx > fp.maxX ? gx - fp.maxX : 0;
      const dy = gy < fp.minY ? fp.minY - gy : gy > fp.maxY ? gy - fp.maxY : 0;
      if (pf2eDistanceFt(dx, dy) <= radiusFt) {
        cells.push({ x: gx, y: gy });
      }
    }
  }

  return cells;
}

/**
 * PF2e Line: 5-ft wide supercover grid trace originating strictly from the caster's
 * token space outward toward targetWorld, extending up to lengthFt in 5-10-5 distance.
 * Never includes the caster's own square(s).
 */
export function computeLineSquares(
  casterOrigin: GridCoord | TokenFootprint,
  targetWorld: { x: number; y: number },
  dpi: number,
  lengthFt: number
): GridCoord[] {
  const fp =
    "cells" in casterOrigin ? casterOrigin : makeSingleCellFootprint(casterOrigin);

  const startX = (fp.minX + fp.maxX + 1) / 2;
  const startY = (fp.minY + fp.maxY + 1) / 2;
  const endX = targetWorld.x / dpi;
  const endY = targetWorld.y / dpi;

  let vx = endX - startX;
  let vy = endY - startY;
  const len = Math.hypot(vx, vy);
  if (len < 1e-6) {
    vx = 1;
    vy = 0;
  } else {
    vx /= len;
    vy /= len;
  }

  const maxCells = Math.ceil(lengthFt / 5) + 4;
  const cells: GridCoord[] = [];
  const seen = new Set<string>();

  const stepX = vx > 0 ? 1 : vx < 0 ? -1 : 0;
  const stepY = vy > 0 ? 1 : vy < 0 ? -1 : 0;

  const tDeltaX = stepX !== 0 ? Math.abs(1 / vx) : Number.POSITIVE_INFINITY;
  const tDeltaY = stepY !== 0 ? Math.abs(1 / vy) : Number.POSITIVE_INFINITY;

  let cx = Math.floor(startX);
  let cy = Math.floor(startY);

  const nextBoundaryX = stepX > 0 ? cx + 1 : cx;
  const nextBoundaryY = stepY > 0 ? cy + 1 : cy;

  let tMaxX =
    stepX !== 0 ? Math.abs((nextBoundaryX - startX) / vx) : Number.POSITIVE_INFINITY;
  let tMaxY =
    stepY !== 0 ? Math.abs((nextBoundaryY - startY) / vy) : Number.POSITIVE_INFINITY;

  const EPS = 1e-6;

  const distFromFootprintFt = (gx: number, gy: number): number => {
    const dx = gx < fp.minX ? fp.minX - gx : gx > fp.maxX ? gx - fp.maxX : 0;
    const dy = gy < fp.minY ? fp.minY - gy : gy > fp.maxY ? gy - fp.maxY : 0;
    return pf2eDistanceFt(dx, dy);
  };

  const pushIfValid = (gx: number, gy: number): boolean => {
    if (isInsideFootprint(gx, gy, fp)) return true;
    if (distFromFootprintFt(gx, gy) > lengthFt) {
      return false;
    }
    const key = `${gx},${gy}`;
    if (!seen.has(key)) {
      seen.add(key);
      cells.push({ x: gx, y: gy });
    }
    return true;
  };

  for (let i = 0; i < maxCells * 3; i++) {
    if (Math.abs(tMaxX - tMaxY) < EPS) {
      const nx = cx + stepX;
      const ny = cy + stepY;
      // Only include supercover corner neighbors that are outside the caster's space
      pushIfValid(nx, cy);
      pushIfValid(cx, ny);
      cx = nx;
      cy = ny;
      tMaxX += tDeltaX;
      tMaxY += tDeltaY;
      if (!pushIfValid(cx, cy)) break;
    } else if (tMaxX < tMaxY) {
      cx += stepX;
      tMaxX += tDeltaX;
      if (!pushIfValid(cx, cy)) break;
    } else {
      cy += stepY;
      tMaxY += tDeltaY;
      if (!pushIfValid(cx, cy)) break;
    }
  }

  return cells;
}

export function computeAoeArea(params: {
  shape: AoeShape;
  sizeFt: number;
  cursorWorld: { x: number; y: number };
  /** Optional explicit Burst center world point (used when click-dragging a Burst outward to size it). */
  burstCenterWorld?: { x: number; y: number };
  casterToken?: TokenRef;
  /** Legacy fallback point if caller supplies raw caster coordinates */
  casterWorld?: { x: number; y: number };
  dpi: number;
  includeCaster: boolean;
}): AoeComputationResult {
  const {
    shape,
    sizeFt,
    cursorWorld,
    burstCenterWorld,
    casterToken,
    casterWorld,
    dpi,
    includeCaster,
  } = params;

  if (shape === "freehand") {
    const cell = worldToGridCell(cursorWorld.x, cursorWorld.y, dpi);
    return {
      cells: [cell],
      originGrid: cell,
    };
  }

  if (shape === "burst") {
    const center = burstCenterWorld ?? cursorWorld;
    const intersection = worldToGridIntersection(center.x, center.y, dpi);
    return {
      cells: computeBurstSquares(intersection, sizeFt),
      originGrid: intersection,
    };
  }

  // Per PF2e rules, Cone, Line, and Emanation MUST originate from the caster's token square(s).
  let footprint: TokenFootprint | null = null;
  if (casterToken) {
    footprint = getTokenFootprint(casterToken, dpi);
  } else if (casterWorld) {
    footprint = makeSingleCellFootprint(
      worldToGridCell(casterWorld.x, casterWorld.y, dpi)
    );
  }

  if (!footprint) {
    return {
      cells: [],
      originGrid: { x: 0, y: 0 },
      missingCasterToken: true,
    };
  }

  const originGrid = { x: footprint.minX, y: footprint.minY };

  if (shape === "emanation") {
    return {
      cells: computeEmanationSquares(footprint, sizeFt, includeCaster),
      originGrid,
    };
  }

  const casterCenter = {
    x: ((footprint.minX + footprint.maxX + 1) / 2) * dpi,
    y: ((footprint.minY + footprint.maxY + 1) / 2) * dpi,
  };
  const direction = snapToEightDirection(
    cursorWorld.x - casterCenter.x,
    cursorWorld.y - casterCenter.y
  );

  if (shape === "cone") {
    return {
      cells: computeConeSquares(footprint, direction, sizeFt),
      originGrid,
      direction,
    };
  }

  // Line
  return {
    cells: computeLineSquares(footprint, cursorWorld, dpi, sizeFt),
    originGrid,
    direction,
  };
}

export function findOverlappingTokens(
  cells: GridCoord[],
  tokens: TokenRef[],
  dpi: number
): TokenRef[] {
  const cellSet = new Set(cells.map((c) => `${c.x},${c.y}`));
  return tokens.filter((token) => {
    const fp = getTokenFootprint(token, dpi);
    return fp.cells.some((c) => cellSet.has(`${c.x},${c.y}`));
  });
}

export function buildSpatialSummary(params: {
  shape: AoeShape;
  sizeFt: number;
  originGrid: GridCoord;
  direction?: EightDirection;
  includeCaster?: boolean;
  affectedSquaresCount: number;
  caughtTargets: TokenRef[];
}): AoeSpatialSummary {
  const {
    shape,
    sizeFt,
    originGrid,
    direction,
    includeCaster,
    affectedSquaresCount,
    caughtTargets,
  } = params;

  const targetNames = caughtTargets.map((t) => t.name);
  const dirPart = direction ? ` aimed ${direction}` : "";
  const casterPart =
    shape === "emanation"
      ? includeCaster
        ? " (including caster)"
        : " (excluding caster)"
      : "";
  const originLabel =
    shape === "freehand"
      ? `drawn area near (${originGrid.x}, ${originGrid.y})`
      : shape === "burst"
      ? `grid intersection (${originGrid.x}, ${originGrid.y})`
      : `caster space (${originGrid.x}, ${originGrid.y})`;
  const targetsPart =
    targetNames.length > 0
      ? `catching ${targetNames.length} target${targetNames.length === 1 ? "" : "s"}: ${targetNames.join(", ")}`
      : "catching 0 targets";
  const shapeDesc =
    shape === "freehand"
      ? "Custom drawn area"
      : `${sizeFt}-ft ${shape}${dirPart}${casterPart}`;

  return {
    shape,
    sizeFt,
    originGrid,
    direction,
    includeCaster: shape === "emanation" ? includeCaster : undefined,
    affectedSquaresCount,
    caughtTargetNames: targetNames,
    summaryText: `${shapeDesc} from ${originLabel}, covering ${affectedSquaresCount} squares and ${targetsPart}.`,
  };
}

/**
 * Resolves the caster token for Cone / Line / Emanation per PF2e rules
 * (must originate from the player's owned token):
 * 1. Explicit `casterTokenId` (linked sheet / Hub placement)
 * 2. Player-pinned caster token in this scene
 * 3. Currently selected token (if owned by player or GM)
 * 4. Token on map created/owned by `playerId` (`createdUserId === playerId`)
 * 5. Token whose name matches `casterName` (case-insensitive)
 */
export function resolveOwnedCasterToken(params: {
  tokens: TokenRef[];
  casterTokenId?: string;
  pinnedCasterTokenId?: string | null;
  selectedTokenId?: string | null;
  playerId?: string;
  casterName?: string;
  isGm?: boolean;
}): TokenRef | undefined {
  const {
    tokens,
    casterTokenId,
    pinnedCasterTokenId,
    selectedTokenId,
    playerId,
    casterName,
    isGm,
  } = params;

  if (casterTokenId) {
    const found = tokens.find((t) => t.id === casterTokenId);
    if (found) return found;
  }
  if (pinnedCasterTokenId) {
    const found = tokens.find((t) => t.id === pinnedCasterTokenId);
    if (found) return found;
  }
  if (selectedTokenId) {
    const selected = tokens.find((t) => t.id === selectedTokenId);
    if (
      selected &&
      (isGm || !playerId || !selected.createdUserId || selected.createdUserId === playerId)
    ) {
      return selected;
    }
  }
  if (playerId) {
    const owned = tokens.filter((t) => t.createdUserId === playerId);
    if (owned.length === 1) return owned[0];
    if (owned.length > 1 && casterName) {
      const lower = casterName.trim().toLowerCase();
      const byName = owned.find((t) => t.name.trim().toLowerCase() === lower);
      if (byName) return byName;
      return owned[0];
    }
  }
  if (casterName) {
    const lower = casterName.trim().toLowerCase();
    const byName = tokens.find((t) => t.name.trim().toLowerCase() === lower);
    if (byName) return byName;
  }
  if (selectedTokenId) {
    return tokens.find((t) => t.id === selectedTokenId);
  }
  return undefined;
}

/**
 * Computes a dynamic 5-ft-snapped PF2e size when a user drags outward on the map
 * to draw a Burst, Cone, Line, or Emanation.
 */
export function computeDraggedAoeSizeFt(params: {
  originWorld: { x: number; y: number };
  cursorWorld: { x: number; y: number };
  dpi: number;
  minFt?: number;
  maxFt?: number;
}): number {
  const { originWorld, cursorWorld, dpi, minFt = 5, maxFt = 120 } = params;
  if (dpi <= 0) return minFt;
  const dx = Math.round(Math.abs(cursorWorld.x - originWorld.x) / dpi);
  const dy = Math.round(Math.abs(cursorWorld.y - originWorld.y) / dpi);
  const distFt = pf2eDistanceFt(dx, dy);
  return Math.max(minFt, Math.min(maxFt, Math.max(5, distFt)));
}

/**
 * Supercover grid interpolation between two cells so fast freehand dragging
 * never skips intermediate grid squares.
 */
export function interpolateFreehandCells(
  from: GridCoord,
  to: GridCoord
): GridCoord[] {
  const out: GridCoord[] = [];
  let x0 = from.x;
  let y0 = from.y;
  const x1 = to.x;
  const y1 = to.y;
  const dx = Math.abs(x1 - x0);
  const dy = Math.abs(y1 - y0);
  const sx = x0 < x1 ? 1 : -1;
  const sy = y0 < y1 ? 1 : -1;
  let err = dx - dy;

  for (let i = 0; i < 200; i++) {
    out.push({ x: x0, y: y0 });
    if (x0 === x1 && y0 === y1) break;
    const e2 = 2 * err;
    if (e2 > -dy) {
      err -= dy;
      x0 += sx;
    }
    if (e2 < dx) {
      err += dx;
      y0 += sy;
    }
  }
  return out;
}


function isFootprintAdjacent(a: TokenFootprint, target: TokenFootprint): boolean {
  const gapX = Math.max(0, target.minX - a.maxX, a.minX - target.maxX);
  const gapY = Math.max(0, target.minY - a.maxY, a.minY - target.maxY);
  return Math.max(gapX, gapY) === 1;
}

function footprintCenter(fp: TokenFootprint): { x: number; y: number } {
  return {
    x: (fp.minX + fp.maxX + 1) / 2,
    y: (fp.minY + fp.maxY + 1) / 2,
  };
}

function segmentCrossesOppositeSides(
  a: { x: number; y: number },
  b: { x: number; y: number },
  target: TokenFootprint
): boolean {
  const rx0 = target.minX;
  const rx1 = target.maxX + 1;
  const ry0 = target.minY;
  const ry1 = target.maxY + 1;
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const eps = 1e-9;

  const hitsVertical = (xEdge: number): boolean => {
    if (Math.abs(dx) < eps) return false;
    const t = (xEdge - a.x) / dx;
    if (t < -eps || t > 1 + eps) return false;
    const y = a.y + t * dy;
    return y >= ry0 - eps && y <= ry1 + eps;
  };

  const hitsHorizontal = (yEdge: number): boolean => {
    if (Math.abs(dy) < eps) return false;
    const t = (yEdge - a.y) / dy;
    if (t < -eps || t > 1 + eps) return false;
    const x = a.x + t * dx;
    return x >= rx0 - eps && x <= rx1 + eps;
  };

  const hitsLeftRight = hitsVertical(rx0) && hitsVertical(rx1);
  const hitsTopBottom = hitsHorizontal(ry0) && hitsHorizontal(ry1);
  return hitsLeftRight || hitsTopBottom;
}

/**
 * Exact PF2e flanking check (supports 1x1 Medium/Small and 2x2+ Large/Huge tokens):
 * - Both attacker and at least one ally must be adjacent (5 ft) to the target's space.
 * - The line between attacker center and ally center must pass through opposite sides
 *   or opposite corners of the target's footprint.
 */
export function isFlanked(
  attackerFootprint: TokenFootprint,
  targetFootprint: TokenFootprint,
  allyFootprints: TokenFootprint[]
): { flanked: boolean; flankingAllyIndex?: number } {
  if (!isFootprintAdjacent(attackerFootprint, targetFootprint)) {
    return { flanked: false };
  }
  const attackerCenter = footprintCenter(attackerFootprint);

  for (let i = 0; i < allyFootprints.length; i++) {
    const ally = allyFootprints[i];
    if (!isFootprintAdjacent(ally, targetFootprint)) continue;
    const allyCenter = footprintCenter(ally);
    if (segmentCrossesOppositeSides(attackerCenter, allyCenter, targetFootprint)) {
      return { flanked: true, flankingAllyIndex: i };
    }
  }

  return { flanked: false };
}

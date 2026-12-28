import OBR, {
  buildImage,
  buildPath,
  buildShape,
  buildText,
  buildWall,
  Command,
  isImage,
  isWall,
  type Item,
  type PathCommand,
  type Wall,
} from "@owlbear-rodeo/sdk";
import { EXTENSION_ID, ICON_URL } from "../../core/constants";
import type { TerrainZone, TokenAltitudeState } from "../movement/types";
import {
  WEAK_SENSE_META,
  type FogDoorInfo,
  type FogGlobalConfig,
  type FogHiddenTokenInfo,
  type FogPoint,
  type FogViewer,
  type FogWallSegment,
} from "./types";
import {
  computeExploredOnlyCells,
  computeUnexploredCellRuns,
  computeVisibleGridCells,
  detectWeakSensePings,
  filterVisibleHiddenTokens,
  getVisibleGroundElevationAtCell,
  mergeGridCellsToHorizontalRuns,
  wallPointsToWorldSegments,
  type HorizontalCellRun,
} from "./visibilityMath";

const FOG_LOCAL_META_KEY = `${EXTENSION_ID}/fog-local-item`;
const FOG_UNEXPLORED_PATH_ID = `${EXTENSION_ID}/fog-unexplored-path`;
const FOG_EXPLORED_SHROUD_ID = `${EXTENSION_ID}/fog-explored-shroud`;
const FOG_DYNAMIC_OVERLAY_META_KEY = `${EXTENSION_ID}/fog-dynamic-overlay`;
const FOG_WALL_META_KEY = `${EXTENSION_ID}/fog-wall`;
const FOG_DOOR_META_KEY = `${EXTENSION_ID}/fog-door`;
const FOG_WALL_HEIGHT_META_KEY = `${EXTENSION_ID}/fog-wall-height-ft`;
const FOG_WALL_BASE_ELEV_META_KEY = `${EXTENSION_ID}/fog-wall-base-elev-ft`;
const FOG_WALL_PREVIEW_META_KEY = `${EXTENSION_ID}/fog-wall-preview`;

export const FOG_WALL_TOOL_ID = `${EXTENSION_ID}/fog-wall-tool`;
export const FOG_WALL_MODE_ID = `${EXTENSION_ID}/fog-wall-draw-mode`;
export const FOG_DOOR_MODE_ID = `${EXTENSION_ID}/fog-door-draw-mode`;

const FOG_CONFIG_LS_KEY = "pf2e_flow_fog_config_v1";
const EXPLORED_CELLS_LS_PREFIX = "pf2e_flow_fog_explored_v1_";

export function loadSavedFogConfig(): FogGlobalConfig | null {
  try {
    const raw = localStorage.getItem(FOG_CONFIG_LS_KEY);
    if (!raw) return null;
    return JSON.parse(raw) as FogGlobalConfig;
  } catch {
    return null;
  }
}

export function saveFogConfigLocal(config: FogGlobalConfig): void {
  try {
    localStorage.setItem(FOG_CONFIG_LS_KEY, JSON.stringify(config));
  } catch {
    // Ignore storage quota errors
  }
}

export function loadExploredCells(scopeKey: string): Set<string> {
  try {
    const raw = localStorage.getItem(`${EXPLORED_CELLS_LS_PREFIX}${scopeKey}`);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return new Set();
    return new Set(parsed.map(String));
  } catch {
    return new Set();
  }
}

export function saveExploredCells(scopeKey: string, cells: Set<string>): void {
  try {
    const arr = Array.from(cells);
    const trimmed = arr.length > 12000 ? arr.slice(arr.length - 12000) : arr;
    localStorage.setItem(
      `${EXPLORED_CELLS_LS_PREFIX}${scopeKey}`,
      JSON.stringify(trimmed)
    );
  } catch {
    // Ignore storage quota errors
  }
}

export function clearExploredCells(scopeKey: string): void {
  try {
    localStorage.removeItem(`${EXPLORED_CELLS_LS_PREFIX}${scopeKey}`);
  } catch {
    // Ignore
  }
}

/**
 * Reads all OBR `WALL` items in the current scene into world-space segments
 * and extracts toggleable doors created by our tool.
 */
export async function readSceneWallsAndDoors(): Promise<{
  segments: FogWallSegment[];
  doors: FogDoorInfo[];
  wallCount: number;
}> {
  if (!OBR.isAvailable || !OBR.isReady) {
    return { segments: [], doors: [], wallCount: 0 };
  }
  const ready = await OBR.scene.isReady();
  if (!ready) return { segments: [], doors: [], wallCount: 0 };

  const walls = await OBR.scene.items.getItems<Wall>((item): item is Wall =>
    isWall(item)
  );
  const segments: FogWallSegment[] = [];
  const doors: FogDoorInfo[] = [];

  for (const w of walls) {
    const isDoor = Boolean(w.metadata?.[FOG_DOOR_META_KEY]);
    const rawHeight = w.metadata?.[FOG_WALL_HEIGHT_META_KEY];
    const heightFt =
      typeof rawHeight === "number" && Number.isFinite(rawHeight) && rawHeight > 0
        ? rawHeight
        : null;
    const rawBaseElev = w.metadata?.[FOG_WALL_BASE_ELEV_META_KEY];
    const baseElevationFt =
      typeof rawBaseElev === "number" && Number.isFinite(rawBaseElev)
        ? rawBaseElev
        : 0;
    if (isDoor) {
      doors.push({
        id: w.id,
        name: w.name || "Door",
        blocking: w.blocking,
        heightFt,
      });
    }
    segments.push(
      ...wallPointsToWorldSegments({
        wallId: w.id,
        points: w.points,
        position: w.position,
        rotationDeg: w.rotation,
        scale: w.scale,
        blocking: w.blocking,
        isDoor,
        heightFt,
        baseElevationFt,
      })
    );
  }

  return { segments, doors, wallCount: walls.length };
}

export async function toggleDoorBlocking(
  doorId: string,
  blocking: boolean
): Promise<void> {
  if (!OBR.isAvailable || !OBR.isReady) return;
  await OBR.scene.items.updateItems([doorId], (items) => {
    for (const item of items) {
      if (isWall(item)) {
        item.blocking = blocking;
      }
    }
  });
}

export async function deleteAllManagedWalls(): Promise<number> {
  if (!OBR.isAvailable || !OBR.isReady) return 0;
  const ready = await OBR.scene.isReady();
  if (!ready) return 0;
  const walls = await OBR.scene.items.getItems(
    (item) =>
      isWall(item) &&
      Boolean(
        item.metadata?.[FOG_WALL_META_KEY] || item.metadata?.[FOG_DOOR_META_KEY]
      )
  );
  if (walls.length > 0) {
    await OBR.scene.items.deleteItems(walls.map((w) => w.id));
  }
  return walls.length;
}

/**
 * Ensures OBR's shared scene fog fill stays OFF so the GM/Admin NEVER sees
 * a darkened/fogged map. All dynamic fog renders strictly in each player's
 * local `OBR.scene.local`!
 */
export async function ensureSharedSceneFogClearForGm(): Promise<void> {
  if (!OBR.isAvailable || !OBR.isReady) return;
  const ready = await OBR.scene.isReady();
  if (!ready) return;
  try {
    await OBR.scene.fog.setFilled(false);
  } catch (err) {
    console.warn("[PF2e Flow] Unable to clear shared OBR scene fog fill:", err);
  }
}

/**
 * GM helper: hides or reveals all non-party CHARACTER tokens on the shared scene
 * for 3-state LOS hiding (GM still sees hidden tokens translucent and can drag them).
 */
export async function applyGmEnemyTokenVisibilityForFog(params: {
  partyTokenIds: Set<string>;
  stealthedTokenIds: Set<string>;
  hideUnseen: boolean;
}): Promise<number> {
  if (!OBR.isAvailable || !OBR.isReady) return 0;
  const ready = await OBR.scene.isReady();
  if (!ready) return 0;

  const chars = await OBR.scene.items.getItems(
    (item) => item.layer === "CHARACTER" && isImage(item) && !item.attachedTo
  );
  const targets = chars.filter((c) => !params.partyTokenIds.has(c.id));
  if (targets.length === 0) return 0;

  let changed = 0;
  await OBR.scene.items.updateItems(
    targets.map((t) => t.id),
    (items) => {
      for (const item of items) {
        const desiredVisible = params.hideUnseen
          ? false
          : !params.stealthedTokenIds.has(item.id);
        if (item.visible !== desiredVisible) {
          item.visible = desiredVisible;
          changed++;
        }
      }
    }
  );
  return changed;
}

/**
 * Reads GM's hidden non-party CHARACTER tokens to broadcast lightweight live
 * positions for player local line-of-sight token mirroring & weak-sense pings.
 */
export async function collectGmHiddenTokensForBroadcast(params: {
  partyTokenIds: Set<string>;
  stealthedTokenIds: Set<string>;
  tokenAltitudes?: Record<string, TokenAltitudeState>;
  terrainZones?: TerrainZone[];
}): Promise<FogHiddenTokenInfo[]> {
  if (!OBR.isAvailable || !OBR.isReady) return [];
  const ready = await OBR.scene.isReady();
  if (!ready) return [];

  const [dpi, chars] = await Promise.all([
    OBR.scene.grid.getDpi().catch(() => 150),
    OBR.scene.items.getItems(
      (item) => item.layer === "CHARACTER" && isImage(item) && !item.attachedTo
    ),
  ]);
  const out: FogHiddenTokenInfo[] = [];

  for (const item of chars) {
    if (!isImage(item)) continue;
    if (params.partyTokenIds.has(item.id)) continue;
    if (item.visible) continue;

    const url = item.image?.url;
    const safeUrl = url && url.length < 32_000 ? url : undefined;
    const widthSquares = Math.max(
      1,
      Math.round(
        ((item.image?.width ?? 150) / (item.grid?.dpi || 150)) *
          Math.abs(item.scale?.x ?? 1)
      )
    );
    const heightSquares = Math.max(
      1,
      Math.round(
        ((item.image?.height ?? 150) / (item.grid?.dpi || 150)) *
          Math.abs(item.scale?.y ?? 1)
      )
    );
    const explicitElev = params.tokenAltitudes?.[item.id]?.elevationFt;
    const elevationFt =
      typeof explicitElev === "number" && Number.isFinite(explicitElev)
        ? explicitElev
        : getVisibleGroundElevationAtCell(
            Math.floor(item.position.x / dpi),
            Math.floor(item.position.y / dpi),
            params.terrainZones
          );

    out.push({
      tokenId: item.id,
      name: item.name || "Creature",
      position: { x: item.position.x, y: item.position.y },
      rotation: item.rotation,
      scale: { x: item.scale.x, y: item.scale.y },
      elevationFt,
      tokenSnapshot: {
        imageUrl: safeUrl,
        imageWidth: item.image?.width ?? 150,
        imageHeight: item.image?.height ?? 150,
        gridDpi: item.grid?.dpi ?? 150,
        scaleX: item.scale.x,
        scaleY: item.scale.y,
        gridSize: { width: widthSquares, height: heightSquares },
      },
      isStealthed: params.stealthedTokenIds.has(item.id),
    });
  }

  return out;
}

/**
 * Rotates a token by `deltaDeg` or sets an absolute angle so players can easily
 * steer their directional facing cone.
 */
export async function rotateTokenFacing(
  tokenId: string,
  opts: { deltaDeg?: number; absoluteDeg?: number }
): Promise<void> {
  if (!OBR.isAvailable || !OBR.isReady) return;
  const ready = await OBR.scene.isReady();
  if (!ready) return;

  await OBR.scene.items.updateItems([tokenId], (items) => {
    for (const item of items) {
      if (opts.absoluteDeg !== undefined) {
        item.rotation = opts.absoluteDeg;
      } else if (opts.deltaDeg !== undefined) {
        item.rotation = (item.rotation + opts.deltaDeg) % 360;
      }
    }
  });
}

function buildRunsPathCommands(
  runs: HorizontalCellRun[],
  dpi: number,
  pad = 1
): PathCommand[] {
  const commands: PathCommand[] = [];
  for (const run of runs) {
    const x0 = run.gx * dpi - pad;
    const y0 = run.gy * dpi - pad;
    const x1 = (run.gx + run.widthCells) * dpi + pad;
    const y1 = (run.gy + 1) * dpi + pad;
    commands.push(
      [Command.MOVE, x0, y0],
      [Command.LINE, x1, y0],
      [Command.LINE, x1, y1],
      [Command.LINE, x0, y1],
      [Command.CLOSE]
    );
  }
  return commands;
}

function appendRectCommand(
  commands: PathCommand[],
  x0: number,
  y0: number,
  x1: number,
  y1: number
): void {
  commands.push(
    [Command.MOVE, x0, y0],
    [Command.LINE, x1, y0],
    [Command.LINE, x1, y1],
    [Command.LINE, x0, y1],
    [Command.CLOSE]
  );
}

async function resolveSceneMapGridBounds(
  dpi: number,
  viewers: FogViewer[]
): Promise<{ minGx: number; maxGx: number; minGy: number; maxGy: number }> {
  // Always ensure active viewers are covered even on massive maps
  let vMinGx = Infinity;
  let vMaxGx = -Infinity;
  let vMinGy = Infinity;
  let vMaxGy = -Infinity;
  for (const v of viewers) {
    const gx = Math.floor(v.position.x / dpi);
    const gy = Math.floor(v.position.y / dpi);
    const rCells = Math.ceil(v.rangePx / dpi) + 2;
    vMinGx = Math.min(vMinGx, gx - rCells);
    vMaxGx = Math.max(vMaxGx, gx + rCells);
    vMinGy = Math.min(vMinGy, gy - rCells);
    vMaxGy = Math.max(vMaxGy, gy + rCells);
  }

  try {
    const mapItems = await OBR.scene.items.getItems(
      (item) => item.layer === "MAP"
    );
    if (mapItems.length > 0) {
      const box = await OBR.scene.items.getItemBounds(mapItems.map((m) => m.id));
      let minGx = Math.floor(box.min.x / dpi) - 2;
      let maxGx = Math.ceil(box.max.x / dpi) + 2;
      let minGy = Math.floor(box.min.y / dpi) - 2;
      let maxGy = Math.ceil(box.max.y / dpi) + 2;

      if (Number.isFinite(vMinGx)) {
        minGx = Math.min(minGx, vMinGx);
        maxGx = Math.max(maxGx, vMaxGx);
        minGy = Math.min(minGy, vMinGy);
        maxGy = Math.max(maxGy, vMaxGy);
      }

      // Clamp to a sane maximum window (120x120 cells) centered on viewers when available
      const centerGx = Number.isFinite(vMinGx)
        ? Math.round((vMinGx + vMaxGx) / 2)
        : Math.round((minGx + maxGx) / 2);
      const centerGy = Number.isFinite(vMinGy)
        ? Math.round((vMinGy + vMaxGy) / 2)
        : Math.round((minGy + maxGy) / 2);

      if (maxGx - minGx > 120) {
        minGx = centerGx - 60;
        maxGx = centerGx + 60;
      }
      if (maxGy - minGy > 120) {
        minGy = centerGy - 60;
        maxGy = centerGy + 60;
      }
      return { minGx, maxGx, minGy, maxGy };
    }
  } catch {
    // Fallback below
  }

  const anchor = viewers[0]?.position ?? { x: 0, y: 0 };
  const cx = Math.floor(anchor.x / dpi);
  const cy = Math.floor(anchor.y / dpi);
  return {
    minGx: cx - 35,
    maxGx: cx + 35,
    minGy: cy - 35,
    maxGy: cy + 35,
  };
}

function buildFallbackTokenSvg(name: string): string {
  const initials = (name.trim().slice(0, 2) || "?").toUpperCase();
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="150" height="150" viewBox="0 0 150 150"><circle cx="75" cy="75" r="66" fill="#23192b" stroke="#f59e0b" stroke-width="6"/><text x="75" y="88" text-anchor="middle" font-family="Inter,Arial,sans-serif" font-size="48" font-weight="800" fill="#fde68a">${initials}</text></svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

// Serialized local fog rendering queue so fast token drags never leave stale remnants
interface FogRenderJob {
  isGm: boolean;
  config: FogGlobalConfig;
  viewers: FogViewer[];
  walls: FogWallSegment[];
  hiddenTokens: FogHiddenTokenInfo[];
  terrainZones?: TerrainZone[];
  exploredScopeKey: string;
}

let fogDraining = false;
let pendingFogJob: FogRenderJob | null = null;
let lastFogSignature = "";

async function deleteAllLocalFogItems(): Promise<void> {
  const existing = await OBR.scene.local.getItems(
    (item) => Boolean(item.metadata?.[FOG_LOCAL_META_KEY])
  );
  if (existing.length > 0) {
    await OBR.scene.local.deleteItems(existing.map((i) => i.id));
  }
}

export async function clearLocalFogAndVision(): Promise<void> {
  pendingFogJob = null;
  lastFogSignature = "";
  if (!OBR.isAvailable || !OBR.isReady) return;
  try {
    const ready = await OBR.scene.isReady();
    if (!ready) return;
    await deleteAllLocalFogItems();
  } catch {
    // Ignore cleanup errors
  }
}

async function drainFogRenderQueue(): Promise<void> {
  if (fogDraining) return;
  fogDraining = true;

  try {
    while (pendingFogJob) {
      const job = pendingFogJob;
      pendingFogJob = null;

      if (!OBR.isAvailable || !OBR.isReady) continue;
      const ready = await OBR.scene.isReady();
      if (!ready) continue;

      const {
        isGm,
        config,
        viewers,
        walls,
        hiddenTokens,
        terrainZones,
        exploredScopeKey,
      } = job;
      const elevationAware = config.elevationAwareVision !== false;

      // Double-check live OBR role directly from SDK so a GM client can NEVER render local fog
      const liveRole = await OBR.player.getRole().catch(() => (isGm ? "GM" : "PLAYER"));
      const actuallyGm = isGm || liveRole === "GM";

      // GM / Admin ALWAYS has a 100% clear, unobstructed map — NEVER render fog on GM!
      if (actuallyGm || config.mode === "off" || config.mode === "reveal_all") {
        if (lastFogSignature !== "CLEAR") {
          await deleteAllLocalFogItems();
          lastFogSignature = "CLEAR";
        }
        continue;
      }

      const dpi = await OBR.scene.grid.getDpi();
      const mapBounds = await resolveSceneMapGridBounds(dpi, viewers);

      // 1. Compute active visible grid cells & update persistent explored memory
      const visibleCells = computeVisibleGridCells({
        viewers,
        walls,
        dpi,
        terrainZones,
        elevationAware,
      });
      const exploredCells = config.rememberExplored
        ? loadExploredCells(exploredScopeKey)
        : new Set<string>();

      let exploredGrew = false;
      if (config.rememberExplored) {
        for (const k of visibleCells) {
          if (!exploredCells.has(k)) {
            exploredCells.add(k);
            exploredGrew = true;
          }
        }
        if (exploredGrew) {
          saveExploredCells(exploredScopeKey, exploredCells);
        }
      }

      const exploredOnlyCells = config.rememberExplored
        ? computeExploredOnlyCells(exploredCells, visibleCells)
        : new Set<string>();

      // 2. Compute live hidden tokens currently inside active sight
      const visibleEnemyTokens = config.hideOutOfSightTokens
        ? filterVisibleHiddenTokens({
            mode: config.mode,
            hiddenTokens,
            viewers,
            walls,
            dpi,
            terrainZones,
            elevationAware,
          })
        : [];
      const visibleEnemyIds = new Set(visibleEnemyTokens.map((t) => t.tokenId));

      // 3. Compute weak/imprecise sense pings (Hearing, Scent, Tremorsense, Lifesense)
      const weakPings = config.hideOutOfSightTokens
        ? detectWeakSensePings({
            mode: config.mode,
            hiddenTokens,
            visibleTokenIds: visibleEnemyIds,
            viewers,
            walls,
            dpi,
            terrainZones,
            elevationAware,
          })
        : [];

      const terrainSig = elevationAware
        ? (terrainZones ?? [])
            .filter(
              (z) =>
                (z.kind === "platform" && z.elevationFt > 0) ||
                (z.kind === "pit" && !z.hidden && z.elevationFt < 0)
            )
            .map((z) => `${z.id}:${z.elevationFt}:${z.minGx},${z.maxGx},${z.minGy},${z.maxGy}`)
            .join("|")
        : "2D";

      const sig = [
        config.mode,
        config.rememberExplored ? 1 : 0,
        elevationAware ? 1 : 0,
        terrainSig,
        config.exploredShroudOpacity.toFixed(2),
        `${mapBounds.minGx},${mapBounds.maxGx},${mapBounds.minGy},${mapBounds.maxGy}`,
        viewers
          .map(
            (v) =>
              `${v.tokenId}:${Math.round(v.position.x)},${Math.round(
                v.position.y
              )}:${Math.round(v.elevationFt ?? 0)}:${Math.round(
                v.facingDeg
              )}:${Math.round(v.coneAngleDeg)}:${Math.round(v.rangePx)}`
          )
          .join("|"),
        `V:${visibleCells.size}`,
        `E:${exploredCells.size}`,
        `EO:${exploredOnlyCells.size}`,
        visibleEnemyTokens
          .map(
            (t) =>
              `${t.tokenId}:${Math.round(t.position.x)},${Math.round(
                t.position.y
              )}:${Math.round(t.rotation)}`
          )
          .join("|"),
        weakPings
          .map(
            (p) =>
              `${p.tokenId}:${p.senseKind}:${Math.round(p.position.x)},${Math.round(
                p.position.y
              )}`
          )
          .join("|"),
      ].join("#");

      if (sig === lastFogSignature) continue;

      const meta = { [FOG_LOCAL_META_KEY]: true };
      const dynamicMeta = {
        [FOG_LOCAL_META_KEY]: true,
        [FOG_DYNAMIC_OVERLAY_META_KEY]: true,
      };

      // A. Purely Local Pitch-Black Unexplored Fog (on TEXT layer — NEVER inverts!)
      const unexploredRuns = computeUnexploredCellRuns({
        bounds: mapBounds,
        visibleCells,
        exploredCells,
      });
      const fogCmds = buildRunsPathCommands(unexploredRuns, dpi, 1);

      // Add 4 outer void black borders around the map bounds so players cannot peek outside
      const minX = mapBounds.minGx * dpi;
      const maxX = (mapBounds.maxGx + 1) * dpi;
      const minY = mapBounds.minGy * dpi;
      const maxY = (mapBounds.maxGy + 1) * dpi;
      const padOuter = dpi * 120;
      appendRectCommand(fogCmds, minX - padOuter, minY - padOuter, maxX + padOuter, minY);
      appendRectCommand(fogCmds, minX - padOuter, maxY, maxX + padOuter, maxY + padOuter);
      appendRectCommand(fogCmds, minX - padOuter, minY, minX, maxY);
      appendRectCommand(fogCmds, maxX, minY, maxX + padOuter, maxY);

      // B. Explored-Only Dim Static Map Shroud (shows MAP structures dimly, hides live monsters!)
      const shroudCmds: PathCommand[] =
        config.rememberExplored && exploredOnlyCells.size > 0
          ? buildRunsPathCommands(
              mergeGridCellsToHorizontalRuns(exploredOnlyCells),
              dpi,
              1
            )
          : [];
      const shroudOpacity = Math.max(
        0.25,
        Math.min(0.88, config.exploredShroudOpacity)
      );

      // ZERO-FLICKER FAST PATH: Update persistent fog/shroud paths IN-PLACE (`fastUpdate: true`)
      // instead of deleting & re-adding them (completely eliminates white-flash blink!).
      const existingLocal = await OBR.scene.local.getItems(
        (item) => Boolean(item.metadata?.[FOG_LOCAL_META_KEY])
      );
      const existingIds = new Set(existingLocal.map((i) => i.id));
      const dynamicIdsToDelete = existingLocal
        .filter((i) => Boolean(i.metadata?.[FOG_DYNAMIC_OVERLAY_META_KEY]))
        .map((i) => i.id);

      const newBasePaths: Item[] = [];
      const updatePathIds: string[] = [];

      if (existingIds.has(FOG_UNEXPLORED_PATH_ID)) {
        updatePathIds.push(FOG_UNEXPLORED_PATH_ID);
      } else {
        newBasePaths.push(
          buildPath()
            .id(FOG_UNEXPLORED_PATH_ID)
            .commands(fogCmds)
            .fillColor("#040509")
            .fillOpacity(1)
            .strokeOpacity(0)
            .layer("TEXT")
            .disableHit(true)
            .locked(true)
            .metadata(meta)
            .build()
        );
      }

      if (existingIds.has(FOG_EXPLORED_SHROUD_ID)) {
        updatePathIds.push(FOG_EXPLORED_SHROUD_ID);
      } else {
        newBasePaths.push(
          buildPath()
            .id(FOG_EXPLORED_SHROUD_ID)
            .commands(shroudCmds)
            .fillColor("#060810")
            .fillOpacity(shroudOpacity)
            .strokeOpacity(0)
            .visible(shroudCmds.length > 0)
            .layer("DRAWING")
            .disableHit(true)
            .locked(true)
            .metadata(meta)
            .build()
        );
      }

      if (newBasePaths.length > 0) {
        await OBR.scene.local.addItems(newBasePaths);
      }
      if (updatePathIds.length > 0) {
        await OBR.scene.local.updateItems(
          updatePathIds,
          (drafts) => {
            for (const item of drafts) {
              if (item.id === FOG_UNEXPLORED_PATH_ID) {
                (item as unknown as { commands: PathCommand[] }).commands = fogCmds;
                item.visible = fogCmds.length > 0;
              } else if (item.id === FOG_EXPLORED_SHROUD_ID) {
                (item as unknown as { commands: PathCommand[]; style: { fillOpacity: number } }).commands =
                  shroudCmds;
                (item as unknown as { style: { fillOpacity: number } }).style.fillOpacity =
                  shroudOpacity;
                item.visible = shroudCmds.length > 0;
              }
            }
          },
          true
        );
      }

      // C. Local Live Enemy Token Mirrors + Weak-Sense Pings
      const dynamicItemsToAdd: Item[] = [];
      for (const tok of visibleEnemyTokens) {
        const imgUrl =
          tok.tokenSnapshot?.imageUrl || buildFallbackTokenSvg(tok.name);
        const imgW = tok.tokenSnapshot?.imageWidth ?? 150;
        const imgH = tok.tokenSnapshot?.imageHeight ?? 150;
        const imgDpi = tok.tokenSnapshot?.gridDpi ?? 150;
        const mirror = buildImage(
          {
            width: imgW,
            height: imgH,
            url: imgUrl,
            mime: imgUrl.startsWith("data:image/svg+xml")
              ? "image/svg+xml"
              : "image/png",
          },
          {
            dpi: imgDpi,
            offset: { x: imgW / 2, y: imgH / 2 },
          }
        )
          .name(tok.name)
          .position({ x: tok.position.x, y: tok.position.y })
          .rotation(tok.rotation)
          .scale({ x: tok.scale.x, y: tok.scale.y })
          .layer("CHARACTER")
          .disableHit(true)
          .locked(true)
          .metadata(dynamicMeta)
          .build();
        dynamicItemsToAdd.push(mirror);
      }

      // D. Weak / Imprecise Sense Mystery Pings (Hearing, Scent, Tremorsense, Lifesense)
      for (const ping of weakPings) {
        const senseMeta = WEAK_SENSE_META[ping.senseKind];
        const outerRing = buildShape()
          .shapeType("CIRCLE")
          .width(dpi * 0.88)
          .height(dpi * 0.88)
          .position({ x: ping.position.x, y: ping.position.y })
          .fillColor(senseMeta.color)
          .fillOpacity(ping.muffled ? 0.1 : 0.18)
          .strokeColor(senseMeta.color)
          .strokeWidth(3.5)
          .strokeOpacity(ping.muffled ? 0.6 : 0.92)
          .strokeDash([8, 6])
          .layer("POINTER")
          .disableHit(true)
          .locked(true)
          .metadata(dynamicMeta)
          .build();

        const innerCore = buildShape()
          .shapeType("CIRCLE")
          .width(dpi * 0.36)
          .height(dpi * 0.36)
          .position({ x: ping.position.x, y: ping.position.y })
          .fillColor(senseMeta.color)
          .fillOpacity(ping.muffled ? 0.32 : 0.5)
          .strokeOpacity(0)
          .layer("POINTER")
          .disableHit(true)
          .locked(true)
          .metadata(dynamicMeta)
          .build();

        const label = buildText()
          .plainText(ping.label)
          .fontSize(12)
          .fontWeight(800)
          .fillColor(senseMeta.color)
          .strokeColor("#08090e")
          .strokeWidth(3)
          .position({
            x: ping.position.x - dpi * 0.42,
            y: ping.position.y + dpi * 0.46,
          })
          .layer("POINTER")
          .disableHit(true)
          .locked(true)
          .metadata(dynamicMeta)
          .build();

        dynamicItemsToAdd.push(outerRing, innerCore, label);
      }

      if (dynamicIdsToDelete.length > 0) {
        await OBR.scene.local.deleteItems(dynamicIdsToDelete);
      }
      if (dynamicItemsToAdd.length > 0) {
        await OBR.scene.local.addItems(dynamicItemsToAdd);
      }
      lastFogSignature = sig;
    }
  } catch (err) {
    lastFogSignature = "";
    console.warn("[PF2e Flow] Local fog render error:", err);
  } finally {
    fogDraining = false;
  }
}

export function scheduleLocalFogRender(job: FogRenderJob): void {
  pendingFogJob = job;
  void drainFogRenderQueue();
}

// ---------- GM Wall & Door Drawing Tools (OBR `buildWall`) ----------

async function clearWallPreview(): Promise<void> {
  try {
    const items = await OBR.scene.local.getItems(
      (i) => Boolean(i.metadata?.[FOG_WALL_PREVIEW_META_KEY])
    );
    if (items.length > 0) {
      await OBR.scene.local.deleteItems(items.map((i) => i.id));
    }
  } catch {
    // Ignore
  }
}

export async function startWallDrawTool(params: {
  isDoor: boolean;
  doorIndex?: number;
  heightFt?: number | null;
  baseElevationFt?: number;
  onCommitted: (wallId: string) => void;
  onDeactivated?: () => void;
}): Promise<() => void> {
  if (!OBR.isAvailable || !OBR.isReady) return () => {};

  const modeId = params.isDoor ? FOG_DOOR_MODE_ID : FOG_WALL_MODE_ID;
  const wallHeightFt =
    typeof params.heightFt === "number" &&
    Number.isFinite(params.heightFt) &&
    params.heightFt > 0
      ? Math.round(params.heightFt)
      : null;
  const wallBaseElevFt =
    typeof params.baseElevationFt === "number" &&
    Number.isFinite(params.baseElevationFt)
      ? Math.round(params.baseElevationFt)
      : 0;
  let points: FogPoint[] = [];

  const commitWall = async () => {
    await clearWallPreview();
    if (points.length < 2) {
      points = [];
      return;
    }
    const heightSuffix = wallHeightFt ? ` (${wallHeightFt} ft)` : "";
    const label = params.isDoor
      ? `Door #${params.doorIndex ?? 1}${heightSuffix}`
      : `Vision Wall${heightSuffix}`;
    const wallMeta: Record<string, unknown> = {
      [FOG_WALL_META_KEY]: true,
      ...(params.isDoor ? { [FOG_DOOR_META_KEY]: true } : {}),
      ...(wallHeightFt ? { [FOG_WALL_HEIGHT_META_KEY]: wallHeightFt } : {}),
      ...(wallBaseElevFt !== 0
        ? { [FOG_WALL_BASE_ELEV_META_KEY]: wallBaseElevFt }
        : {}),
    };
    const wall = buildWall()
      .name(label)
      .points(points.map((p) => ({ x: p.x, y: p.y })))
      .blocking(true)
      .doubleSided(true)
      .metadata(wallMeta)
      .build();
    await OBR.scene.items.addItems([wall]);
    points = [];
    params.onCommitted(wall.id);
  };

  const renderPreview = async (cursor?: FogPoint) => {
    await clearWallPreview();
    const previewPts = cursor ? [...points, cursor] : [...points];
    if (previewPts.length < 2) return;
    const cmds: PathCommand[] = [
      [Command.MOVE, previewPts[0].x, previewPts[0].y],
      ...previewPts
        .slice(1)
        .map((p): PathCommand => [Command.LINE, p.x, p.y]),
    ];
    const line = buildPath()
      .commands(cmds)
      .fillOpacity(0)
      .strokeColor(params.isDoor ? "#38bdf8" : "#f59e0b")
      .strokeWidth(6)
      .strokeOpacity(0.9)
      .layer("CONTROL")
      .disableHit(true)
      .locked(true)
      .metadata({ [FOG_WALL_PREVIEW_META_KEY]: true })
      .build();
    await OBR.scene.local.addItems([line]);
  };

  const cleanup = () => {
    void clearWallPreview();
    void OBR.tool.removeMode(modeId);
    params.onDeactivated?.();
  };

  await OBR.tool.createMode({
    id: modeId,
    icons: [
      {
        icon: ICON_URL,
        label: params.isDoor ? "Draw Sight Door" : "Draw Vision Wall",
        filter: { activeTools: ["rodeo.owlbear.tool/move"] },
      },
    ],
    cursors: [{ cursor: "crosshair" }],
    onToolClick: async (_ctx, event) => {
      const pt = event.pointerPosition;
      if (points.length >= 2) {
        const last = points[points.length - 1];
        const d = Math.hypot(pt.x - last.x, pt.y - last.y);
        if (d < 24) {
          await commitWall();
          return;
        }
      }
      points.push({ x: pt.x, y: pt.y });
      if (params.isDoor && points.length >= 2) {
        await commitWall();
        cleanup();
        return;
      }
      await renderPreview();
    },
    onToolDoubleClick: async () => {
      await commitWall();
    },
    onToolMove: async (_ctx, event) => {
      if (points.length > 0) {
        await renderPreview(event.pointerPosition);
      }
    },
    onKeyDown: async (_ctx, event) => {
      if (event.key === "Enter") {
        await commitWall();
      } else if (event.key === "Escape") {
        if (points.length >= 2) {
          await commitWall();
        } else {
          points = [];
          await clearWallPreview();
        }
        cleanup();
      }
    },
    onDeactivate: async () => {
      if (points.length >= 2) {
        await commitWall();
      }
      await clearWallPreview();
      params.onDeactivated?.();
    },
  });

  await OBR.tool.activateMode("rodeo.owlbear.tool/move", modeId);
  return cleanup;
}

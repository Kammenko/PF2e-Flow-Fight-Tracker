import OBR, {
  buildImage,
  buildLight,
  buildPath,
  buildWall,
  Command,
  isImage,
  isWall,
  type Item,
  type PathCommand,
  type Wall,
} from "@owlbear-rodeo/sdk";
import { EXTENSION_ID, ICON_URL } from "../../core/constants";
import type {
  FogDoorInfo,
  FogGlobalConfig,
  FogHiddenTokenInfo,
  FogPoint,
  FogViewer,
  FogWallSegment,
} from "./types";
import {
  computeExploredOnlyCells,
  computeVisibleGridCells,
  filterVisibleHiddenTokens,
  parseGridCellKey,
  wallPointsToWorldSegments,
} from "./visibilityMath";

const FOG_LOCAL_META_KEY = `${EXTENSION_ID}/fog-local-item`;
const FOG_WALL_META_KEY = `${EXTENSION_ID}/fog-wall`;
const FOG_DOOR_META_KEY = `${EXTENSION_ID}/fog-door`;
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
    // Cap at 12,000 cells to stay fast & lightweight in localStorage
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
    if (isDoor) {
      doors.push({
        id: w.id,
        name: w.name || "Door",
        blocking: w.blocking,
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
      Boolean(item.metadata?.[FOG_WALL_META_KEY] || item.metadata?.[FOG_DOOR_META_KEY])
  );
  if (walls.length > 0) {
    await OBR.scene.items.deleteItems(walls.map((w) => w.id));
  }
  return walls.length;
}

/**
 * Sets OBR's native scene Fog fill cleanly (GM only).
 * - `reveal_all` or `off` -> `setFilled(false)` so everyone sees the map freely.
 * - `directional_*` -> `setFilled(true)` with deep black fog so unexplored tiles are pitch black.
 */
export async function syncObrSceneFogFill(
  mode: FogGlobalConfig["mode"]
): Promise<void> {
  if (!OBR.isAvailable || !OBR.isReady) return;
  const ready = await OBR.scene.isReady();
  if (!ready) return;
  try {
    if (mode === "directional_individual" || mode === "directional_shared") {
      await OBR.scene.fog.setColor("#05060a");
      await OBR.scene.fog.setFilled(true);
    } else {
      await OBR.scene.fog.setFilled(false);
    }
  } catch (err) {
    console.warn("[PF2e Flow] Unable to update OBR scene fog fill:", err);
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
 * positions for player local line-of-sight token mirroring.
 */
export async function collectGmHiddenTokensForBroadcast(params: {
  partyTokenIds: Set<string>;
  stealthedTokenIds: Set<string>;
}): Promise<FogHiddenTokenInfo[]> {
  if (!OBR.isAvailable || !OBR.isReady) return [];
  const ready = await OBR.scene.isReady();
  if (!ready) return [];

  const chars = await OBR.scene.items.getItems(
    (item) => item.layer === "CHARACTER" && isImage(item) && !item.attachedTo
  );
  const out: FogHiddenTokenInfo[] = [];

  for (const item of chars) {
    if (!isImage(item)) continue;
    if (params.partyTokenIds.has(item.id)) continue;
    // Only broadcast tokens that are currently hidden on the shared scene
    if (item.visible) continue;

    const url = item.image?.url;
    // Skip huge inline data URIs to stay super lightweight over OBR.broadcast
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

    out.push({
      tokenId: item.id,
      name: item.name || "Creature",
      position: { x: item.position.x, y: item.position.y },
      rotation: item.rotation,
      scale: { x: item.scale.x, y: item.scale.y },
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
 * Rotates a player's token by `deltaDeg` (or sets an absolute angle) so they
 * can easily steer their directional facing cone!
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

function buildGridCellsPathCommands(cells: Set<string>, dpi: number): PathCommand[] {
  const commands: PathCommand[] = [];
  // Tiny 1px overlap avoids hairline seams between adjacent squares on zoomed canvas
  const pad = 1;
  for (const key of cells) {
    const parsed = parseGridCellKey(key);
    if (!parsed) continue;
    const x0 = parsed.gx * dpi - pad;
    const y0 = parsed.gy * dpi - pad;
    const x1 = (parsed.gx + 1) * dpi + pad;
    const y1 = (parsed.gy + 1) * dpi + pad;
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

      const { isGm, config, viewers, walls, hiddenTokens, exploredScopeKey } = job;

      // GM always sees the whole map unobstructed; Players see full map on off / reveal_all
      if (isGm || config.mode === "off" || config.mode === "reveal_all") {
        if (lastFogSignature !== "CLEAR") {
          await deleteAllLocalFogItems();
          lastFogSignature = "CLEAR";
        }
        continue;
      }

      const dpi = await OBR.scene.grid.getDpi();

      // 1. Compute active visible grid cells & update persistent explored memory
      const visibleCells = computeVisibleGridCells({ viewers, walls, dpi });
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

      // 2. Compute live hidden tokens currently inside active directional sight
      const visibleEnemyTokens = config.hideOutOfSightTokens
        ? filterVisibleHiddenTokens({
            mode: config.mode,
            hiddenTokens,
            viewers,
            walls,
            dpi,
          })
        : [];

      const sig = [
        config.mode,
        config.rememberExplored ? 1 : 0,
        config.exploredShroudOpacity.toFixed(2),
        config.softEdgeDeg,
        viewers
          .map(
            (v) =>
              `${v.tokenId}:${Math.round(v.position.x)},${Math.round(
                v.position.y
              )}:${Math.round(v.facingDeg)}:${Math.round(v.coneAngleDeg)}:${Math.round(
                v.rangePx
              )}`
          )
          .join("|"),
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
      ].join("#");

      if (sig === lastFogSignature) continue;

      const meta = { [FOG_LOCAL_META_KEY]: true };
      const itemsToAdd: Item[] = [];

      // A. Native GPU Directional Vision Cones (`buildLight` on `FOG` layer)
      for (const viewer of viewers) {
        const inner = Math.max(10, Math.min(360, viewer.coneAngleDeg));
        const outer =
          inner >= 359
            ? 360
            : Math.min(360, inner + Math.max(0, config.softEdgeDeg));
        // OBR Light rotation: 0 deg points right (+X), matching our screen facingDeg!
        const light = buildLight()
          .position({ x: viewer.position.x, y: viewer.position.y })
          .rotation(viewer.facingDeg)
          .attenuationRadius(viewer.rangePx)
          .sourceRadius(Math.max(16, Math.round(dpi * 0.25)))
          .innerAngle(inner)
          .outerAngle(outer)
          .falloff(0.85)
          .lightType("PRIMARY")
          .layer("FOG")
          .disableHit(true)
          .locked(true)
          .metadata(meta)
          .build();
        itemsToAdd.push(light);
      }

      // B. Explored Static Map Cutout (reveals MAP structures from pitch-black FOG)
      if (config.rememberExplored && exploredOnlyCells.size > 0) {
        const cutoutCmds = buildGridCellsPathCommands(exploredOnlyCells, dpi);
        if (cutoutCmds.length > 0) {
          const exploredCutout = buildPath()
            .commands(cutoutCmds)
            .fillColor("#000000")
            .fillOpacity(1)
            .strokeOpacity(0)
            .layer("FOG")
            .disableHit(true)
            .locked(true)
            .metadata(meta)
            .build();
          itemsToAdd.push(exploredCutout);

          // C. Dim Shroud over explored-but-not-currently-seen areas (MAP visible dimly!)
          const dimShroud = buildPath()
            .commands(cutoutCmds)
            .fillColor("#06080f")
            .fillOpacity(
              Math.max(0.25, Math.min(0.88, config.exploredShroudOpacity))
            )
            .strokeOpacity(0)
            .layer("DRAWING")
            .disableHit(true)
            .locked(true)
            .metadata(meta)
            .build();
          itemsToAdd.push(dimShroud);
        }
      }

      // D. Local Live Enemy Token Mirrors (ONLY for enemies currently inside active sight!)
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
          .metadata(meta)
          .build();
        itemsToAdd.push(mirror);
      }

      await deleteAllLocalFogItems();
      if (itemsToAdd.length > 0) {
        await OBR.scene.local.addItems(itemsToAdd);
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

/**
 * Activates a 1-click multi-point wall or door drawing tool in Owlbear Rodeo.
 * Click points on the map; click near the last point (or click "Finish" / press Esc)
 * to commit a real OBR `WALL` item that blocks GPU lights AND 2D raycasts!
 */
export async function startWallDrawTool(params: {
  isDoor: boolean;
  doorIndex?: number;
  onCommitted: (wallId: string) => void;
  onDeactivated?: () => void;
}): Promise<() => void> {
  if (!OBR.isAvailable || !OBR.isReady) return () => {};

  const modeId = params.isDoor ? FOG_DOOR_MODE_ID : FOG_WALL_MODE_ID;
  let points: FogPoint[] = [];

  const commitWall = async () => {
    await clearWallPreview();
    if (points.length < 2) {
      points = [];
      return;
    }
    const label = params.isDoor
      ? `Door #${params.doorIndex ?? 1}`
      : "Vision Wall";
    const wall = buildWall()
      .name(label)
      .points(points.map((p) => ({ x: p.x, y: p.y })))
      .blocking(true)
      .doubleSided(true)
      .metadata(
        params.isDoor
          ? { [FOG_WALL_META_KEY]: true, [FOG_DOOR_META_KEY]: true }
          : { [FOG_WALL_META_KEY]: true }
      )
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
      // Clicking close to the previous point finishes the polyline cleanly
      if (points.length >= 2) {
        const last = points[points.length - 1];
        const d = Math.hypot(pt.x - last.x, pt.y - last.y);
        if (d < 24) {
          await commitWall();
          return;
        }
      }
      points.push({ x: pt.x, y: pt.y });
      // Doors are single 2-point segments so they commit immediately on 2nd click!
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

import OBR, { buildShape, type Item } from "@owlbear-rodeo/sdk";
import { AOE_TOOL_ID, AOE_TOOL_MODE_ID, EXTENSION_ID, ICON_URL } from "../../core/constants";
import type {
  ActiveAoeConfig,
  AoeShape,
  AoeSpatialSummary,
  CastFlashPayload,
  SaveRequestPayload,
  TokenRef,
} from "../../core/types";
import { broadcastCastFlash, broadcastSaveRequested } from "../obr/broadcast";
import { getCharacterTokens } from "../obr/tokens";
import {
  buildSpatialSummary,
  computeAoeArea,
  computeDraggedAoeSizeFt,
  findOverlappingTokens,
  interpolateFreehandCells,
  resolveOwnedCasterToken,
  worldToGridCell,
  type GridCoord,
} from "./pf2eGrid";

const PREVIEW_META_KEY = `${EXTENSION_ID}/aoe-preview`;
export const FLASH_META_KEY = "pf2e-aoe-flash";
const DEFAULT_FLASH_DURATION_MS = 1800;

export interface AoeLivePreviewState {
  squaresCount: number;
  caughtTargets: TokenRef[];
  missingCasterToken?: boolean;
}

export interface AoeAreaCapturedEvent {
  shape: AoeShape;
  sizeFt: number;
  caughtTargets: TokenRef[];
  squares: Array<{ x: number; y: number }>;
  spatialSummary: AoeSpatialSummary;
  damageType?: string;
  spellName: string;
}

interface AoeToolRuntime {
  config: ActiveAoeConfig | null;
  playerId: string;
  isGm: boolean;
  isToolActive: boolean;
  previewItemIds: string[];
  lastRenderKey: string | null;
  lastCursor: { x: number; y: number } | null;
  /** Drag-to-draw state (supports drawing Burst/Cone/Line/Emanation/Freehand cleanly in OBR!) */
  dragOriginWorld: { x: number; y: number } | null;
  draggedSizeFt: number | null;
  freehandCells: Map<string, GridCoord>;
  lastFreehandCell: GridCoord | null;
  /** Fallback token pinned by clicking your own token when no sheet/owner link existed yet. */
  pinnedCasterTokenId: string | null;
  rafId: number | null;
  pendingCursor: { x: number; y: number } | null;
  isRendering: boolean;
  renderPromise: Promise<void> | null;
  renderVersion: number;
  cachedDpi: number;
  cachedTokens: TokenRef[];
  selectedTokenId: string | null;
  onPreviewUpdate?: (preview: AoeLivePreviewState) => void;
  onToolActiveChange?: (active: boolean) => void;
  onCastCommitted?: (payload: SaveRequestPayload, actionCost: 1 | 2 | 3) => void;
  onAreaCaptured?: (captured: AoeAreaCapturedEvent) => void;
}

const runtime: AoeToolRuntime = {
  config: null,
  playerId: "local-player",
  isGm: false,
  isToolActive: false,
  previewItemIds: [],
  lastRenderKey: null,
  lastCursor: null,
  dragOriginWorld: null,
  draggedSizeFt: null,
  freehandCells: new Map(),
  lastFreehandCell: null,
  pinnedCasterTokenId: null,
  rafId: null,
  pendingCursor: null,
  isRendering: false,
  renderPromise: null,
  renderVersion: 0,
  cachedDpi: 150,
  cachedTokens: [],
  selectedTokenId: null,
};

const SHAPE_COLORS: Record<string, string> = {
  fire: "#f97316",
  cold: "#06b6d4",
  force: "#8b5cf6",
  electricity: "#facc15",
  vitality: "#10b981",
  acid: "#84cc16",
  mental: "#d946ef",
  void: "#6366f1",
  sonic: "#38bdf8",
  poison: "#22c55e",
  spirit: "#fbbf24",
  status: "#60a5fa",
  default: "#f59e0b",
};

export function getAoeColor(damageType?: string): string {
  if (!damageType) return SHAPE_COLORS.default;
  return SHAPE_COLORS[damageType.toLowerCase()] ?? SHAPE_COLORS.default;
}

const activeFlashTimers = new Map<string, ReturnType<typeof setTimeout>>();
const seenFlashIds = new Set<string>();

/**
 * Renders a temporary local AoE blast flash in OBR.scene.local tagged with
 * `pf2e-aoe-flash` and cleans it up cleanly after durationMs (without touching
 * OBR's shared scene undo stack).
 */
export async function renderCastFlash(payload: CastFlashPayload): Promise<void> {
  if (!OBR.isAvailable || !OBR.isReady) return;
  if (!payload.squares || payload.squares.length === 0) return;
  if (seenFlashIds.has(payload.id)) return;
  seenFlashIds.add(payload.id);

  // Keep seen set bounded
  if (seenFlashIds.size > 60) {
    const oldest = seenFlashIds.values().next().value;
    if (oldest) seenFlashIds.delete(oldest);
  }

  let dpi = runtime.cachedDpi;
  try {
    const ready = await OBR.scene.isReady();
    if (!ready) return;
    dpi = await OBR.scene.grid.getDpi();
  } catch {
    return;
  }

  const items: Item[] = payload.squares.map((cell) =>
    buildShape()
      .shapeType("RECTANGLE")
      .width(dpi)
      .height(dpi)
      .position({ x: cell.x * dpi, y: cell.y * dpi })
      .fillColor(payload.color)
      .fillOpacity(0.45)
      .strokeColor(payload.color)
      .strokeOpacity(0.95)
      .strokeWidth(4)
      .layer("DRAWING")
      .locked(true)
      .disableHit(true)
      .metadata({ [FLASH_META_KEY]: payload.id })
      .build()
  );

  const itemIds = items.map((i) => i.id);
  try {
    await OBR.scene.local.addItems(items);
  } catch (err) {
    console.warn("[PF2e Flow] Cast flash render failed:", err);
    return;
  }

  const duration = Math.max(300, payload.durationMs || DEFAULT_FLASH_DURATION_MS);
  const timer = setTimeout(() => {
    activeFlashTimers.delete(payload.id);
    if (!OBR.isAvailable || !OBR.isReady) return;
    OBR.scene.local.deleteItems(itemIds).catch(() => {});
  }, duration);
  activeFlashTimers.set(payload.id, timer);
}

export async function clearAllCastFlashes(): Promise<void> {
  for (const timer of activeFlashTimers.values()) {
    clearTimeout(timer);
  }
  activeFlashTimers.clear();
  if (!OBR.isAvailable || !OBR.isReady) return;

  try {
    const flashItems = await OBR.scene.local.getItems((item) =>
      Boolean(item.metadata[FLASH_META_KEY])
    );
    if (flashItems.length > 0) {
      await OBR.scene.local.deleteItems(flashItems.map((i) => i.id));
    }
  } catch {
    // Ignore if scene is unavailable
  }
}

async function clearLocalPreview(): Promise<void> {
  runtime.renderVersion += 1;
  runtime.pendingCursor = null;
  runtime.lastRenderKey = null;

  if (runtime.rafId !== null) {
    cancelAnimationFrame(runtime.rafId);
    runtime.rafId = null;
  }

  if (runtime.renderPromise) {
    try {
      await runtime.renderPromise;
    } catch {
      // Ignore render failure during cleanup
    }
  }

  if (!OBR.isAvailable || !OBR.isReady) {
    runtime.previewItemIds = [];
    return;
  }

  const idsToDelete = new Set<string>(runtime.previewItemIds);
  runtime.previewItemIds = [];

  try {
    const taggedItems = await OBR.scene.local.getItems((item) =>
      Boolean(item.metadata[PREVIEW_META_KEY])
    );
    for (const item of taggedItems) {
      idsToDelete.add(item.id);
    }
    if (idsToDelete.size > 0) {
      await OBR.scene.local.deleteItems(Array.from(idsToDelete));
    }
  } catch {
    // Ignore if scene changed or is not ready
  }
}

async function refreshSceneCache(): Promise<void> {
  if (!OBR.isAvailable || !OBR.isReady) return;
  const ready = await OBR.scene.isReady();
  if (!ready) return;
  const [dpi, tokens, selection] = await Promise.all([
    OBR.scene.grid.getDpi(),
    getCharacterTokens(),
    OBR.player.getSelection().catch(() => undefined),
  ]);
  runtime.cachedDpi = dpi;
  runtime.cachedTokens = tokens;

  const selectedChar =
    selection && selection.length === 1
      ? tokens.find((t) => t.id === selection[0])
      : undefined;
  runtime.selectedTokenId = selectedChar?.id ?? null;
}

function resolveCasterToken(): TokenRef | undefined {
  return resolveOwnedCasterToken({
    tokens: runtime.cachedTokens,
    casterTokenId: runtime.config?.casterTokenId,
    pinnedCasterTokenId: runtime.pinnedCasterTokenId,
    selectedTokenId: runtime.selectedTokenId,
    playerId: runtime.playerId,
    casterName: runtime.config?.casterName,
    isGm: runtime.isGm,
  });
}

function resetDragState(): void {
  runtime.dragOriginWorld = null;
  runtime.draggedSizeFt = null;
  runtime.freehandCells.clear();
  runtime.lastFreehandCell = null;
}

function computeCurrentCellsAndOrigin(cursorWorld: { x: number; y: number }) {
  const cfg = runtime.config!;
  const dpi = runtime.cachedDpi;
  const casterToken = resolveCasterToken();

  if (cfg.shape === "freehand" && runtime.freehandCells.size > 0) {
    const cells = Array.from(runtime.freehandCells.values());
    return {
      cells,
      originGrid: cells[0],
      direction: undefined,
      missingCasterToken: false,
      effectiveSizeFt: cfg.sizeFt,
      casterToken,
    };
  }

  const effectiveSizeFt = runtime.draggedSizeFt ?? cfg.sizeFt;
  const result = computeAoeArea({
    shape: cfg.shape,
    sizeFt: effectiveSizeFt,
    cursorWorld,
    burstCenterWorld:
      cfg.shape === "burst" && runtime.dragOriginWorld
        ? runtime.dragOriginWorld
        : undefined,
    casterToken,
    dpi,
    includeCaster: cfg.includeCaster,
  });

  return {
    ...result,
    effectiveSizeFt,
    casterToken,
  };
}

async function renderSinglePreview(
  cursorWorld: { x: number; y: number },
  version: number
): Promise<void> {
  const cfg = runtime.config;
  if (!cfg || !OBR.isAvailable || !OBR.isReady) return;
  if (runtime.renderVersion !== version) return;

  const dpi = runtime.cachedDpi;
  const result = computeCurrentCellsAndOrigin(cursorWorld);
  const casterToken = result.casterToken;

  if (result.missingCasterToken) {
    runtime.onPreviewUpdate?.({
      squaresCount: 0,
      caughtTargets: [],
      missingCasterToken: true,
    });
    if (runtime.previewItemIds.length > 0) {
      const ids = runtime.previewItemIds;
      runtime.previewItemIds = [];
      runtime.lastRenderKey = null;
      try {
        await OBR.scene.local.deleteItems(ids);
      } catch {
        // Ignore
      }
    }
    return;
  }

  const caughtTargets = findOverlappingTokens(result.cells, runtime.cachedTokens, dpi);
  const caughtKey = caughtTargets.map((t) => t.id).join(",");
  const freehandKey =
    cfg.shape === "freehand" ? String(runtime.freehandCells.size) : "";
  const renderKey = [
    cfg.shape,
    result.effectiveSizeFt,
    cfg.includeCaster ? "1" : "0",
    cfg.damageType ?? "",
    casterToken?.id ?? "",
    result.originGrid.x,
    result.originGrid.y,
    result.direction ?? "",
    result.cells.length,
    freehandKey,
    caughtKey,
  ].join("|");

  // Skip IPC completely when cursor movement stays in the same grid snap state
  if (renderKey === runtime.lastRenderKey && runtime.previewItemIds.length > 0) {
    return;
  }

  runtime.onPreviewUpdate?.({
    squaresCount: result.cells.length,
    caughtTargets,
    missingCasterToken: false,
  });

  const fillColor = getAoeColor(cfg.damageType);
  const items: Item[] = [];

  // Show a crisp gold anchor ring around the caster token for Cone / Line / Emanation
  if (
    casterToken &&
    (cfg.shape === "cone" || cfg.shape === "line" || cfg.shape === "emanation")
  ) {
    items.push(
      buildShape()
        .shapeType("CIRCLE")
        .width(dpi * 1.04)
        .height(dpi * 1.04)
        .position({ x: casterToken.position.x, y: casterToken.position.y })
        .fillOpacity(0)
        .strokeColor("#fbbf24")
        .strokeOpacity(0.95)
        .strokeWidth(5)
        .layer("POINTER")
        .locked(true)
        .disableHit(true)
        .metadata({ [PREVIEW_META_KEY]: true })
        .build()
    );
  }

  // Draw affected grid squares
  for (const cell of result.cells) {
    items.push(
      buildShape()
        .shapeType("RECTANGLE")
        .width(dpi)
        .height(dpi)
        .position({ x: cell.x * dpi, y: cell.y * dpi })
        .fillColor(fillColor)
        .fillOpacity(0.28)
        .strokeColor(fillColor)
        .strokeOpacity(0.75)
        .strokeWidth(3)
        .layer("DRAWING")
        .locked(true)
        .disableHit(true)
        .metadata({ [PREVIEW_META_KEY]: true })
        .build()
    );
  }

  // Highlight caught CHARACTER tokens with a crisp target ring
  for (const token of caughtTargets) {
    items.push(
      buildShape()
        .shapeType("CIRCLE")
        .width(dpi * 0.96)
        .height(dpi * 0.96)
        .position({ x: token.position.x, y: token.position.y })
        .fillColor("#ef4444")
        .fillOpacity(0.18)
        .strokeColor("#ef4444")
        .strokeOpacity(0.95)
        .strokeWidth(6)
        .layer("POINTER")
        .locked(true)
        .disableHit(true)
        .metadata({ [PREVIEW_META_KEY]: true })
        .build()
    );
  }

  const prevIds = runtime.previewItemIds;
  const nextIds = items.map((item) => item.id);

  try {
    if (prevIds.length > 0) {
      await OBR.scene.local.deleteItems(prevIds);
      runtime.previewItemIds = [];
    }

    // Abort if clearLocalPreview() was called while deleting
    if (runtime.renderVersion !== version) {
      runtime.lastRenderKey = null;
      return;
    }

    if (items.length > 0) {
      await OBR.scene.local.addItems(items);

      // Roll back immediately if cleared while addItems was in flight
      if (runtime.renderVersion !== version) {
        await OBR.scene.local.deleteItems(nextIds);
        runtime.previewItemIds = [];
        runtime.lastRenderKey = null;
        return;
      }

      runtime.previewItemIds = nextIds;
      runtime.lastRenderKey = renderKey;
    } else {
      runtime.lastRenderKey = renderKey;
    }
  } catch (err) {
    console.warn("[PF2e Flow] Local preview draw failed:", err);
  }
}

async function drainPreviewQueue(): Promise<void> {
  if (runtime.isRendering) return;
  runtime.isRendering = true;

  try {
    while (runtime.pendingCursor && runtime.config) {
      const cursor = runtime.pendingCursor;
      runtime.pendingCursor = null;
      const version = runtime.renderVersion;
      await renderSinglePreview(cursor, version);
    }
  } finally {
    runtime.isRendering = false;
    runtime.renderPromise = null;
  }
}

function schedulePreviewRender(cursorWorld: { x: number; y: number }): void {
  runtime.lastCursor = cursorWorld;
  runtime.pendingCursor = cursorWorld;
  if (runtime.isRendering || runtime.rafId !== null) return;

  runtime.rafId = requestAnimationFrame(() => {
    runtime.rafId = null;
    if (!runtime.isRendering && runtime.pendingCursor && runtime.config) {
      runtime.renderPromise = drainPreviewQueue();
    }
  });
}

function triggerDynamicPreviewRefresh(): void {
  if (!runtime.isToolActive || !runtime.config) return;

  void refreshSceneCache().then(() => {
    if (!runtime.isToolActive || !runtime.config) return;
    const casterToken = resolveCasterToken();

    // Use last known cursor, or default slightly East of the caster token so
    // switching to Cone / Line / Emanation updates the map immediately.
    const cursor =
      runtime.lastCursor ??
      (casterToken
        ? {
            x: casterToken.position.x + runtime.cachedDpi,
            y: casterToken.position.y,
          }
        : null);

    if (cursor) {
      schedulePreviewRender(cursor);
    } else if (
      runtime.config.shape !== "burst" &&
      runtime.config.shape !== "freehand"
    ) {
      void clearLocalPreview();
      runtime.onPreviewUpdate?.({
        squaresCount: 0,
        caughtTargets: [],
        missingCasterToken: true,
      });
    }
  });
}

export function setActiveAoeConfig(config: ActiveAoeConfig | null): void {
  runtime.config = config;
  runtime.lastRenderKey = null;

  if (!config) {
    void clearLocalPreview();
    runtime.onPreviewUpdate?.({ squaresCount: 0, caughtTargets: [] });
    return;
  }

  if (runtime.isToolActive) {
    triggerDynamicPreviewRefresh();
  } else {
    void refreshSceneCache();
  }
}

export async function activateObrAoeTool(config: ActiveAoeConfig): Promise<void> {
  runtime.config = config;
  runtime.lastRenderKey = null;
  resetDragState();
  if (!OBR.isAvailable || !OBR.isReady) return;
  await clearLocalPreview();
  await refreshSceneCache();
  await OBR.tool.activateTool(AOE_TOOL_ID);
  await OBR.tool.activateMode(AOE_TOOL_ID, AOE_TOOL_MODE_ID);
  runtime.isToolActive = true;
  runtime.onToolActiveChange?.(true);
  triggerDynamicPreviewRefresh();

  const needsCaster =
    config.shape === "cone" ||
    config.shape === "line" ||
    config.shape === "emanation";
  if (needsCaster && !resolveCasterToken()) {
    await OBR.notification.show(
      `Click your character token first to anchor the ${config.shape}, then aim & click/drag!`,
      "INFO"
    );
  }
}

export async function deactivateObrAoeTool(): Promise<void> {
  runtime.isToolActive = false;
  resetDragState();
  runtime.onToolActiveChange?.(false);
  await clearLocalPreview();
  if (!OBR.isAvailable || !OBR.isReady) return;
  try {
    await OBR.tool.activateTool("rodeo.owlbear.tool/move");
  } catch {
    // Fallback if default move tool ID differs
  }
}

async function commitAoeAtPointer(pointerPosition: {
  x: number;
  y: number;
}): Promise<void> {
  const cfg = runtime.config;
  if (!cfg) {
    await OBR.notification.show(
      "Choose an Area action before placing an AoE.",
      "WARNING"
    );
    return;
  }

  await refreshSceneCache();
  const dpi = runtime.cachedDpi;

  // Interactive fallback: if Cone/Line/Emanation has no caster token yet,
  // clicking directly on a token anchors it as the caster token immediately!
  const needsCaster =
    cfg.shape === "cone" ||
    cfg.shape === "line" ||
    cfg.shape === "emanation";
  if (needsCaster && !resolveCasterToken()) {
    const clickedCell = worldToGridCell(pointerPosition.x, pointerPosition.y, dpi);
    const clickedTokens = findOverlappingTokens(
      [clickedCell],
      runtime.cachedTokens,
      dpi
    );
    if (clickedTokens.length > 0) {
      runtime.pinnedCasterTokenId = clickedTokens[0].id;
      runtime.lastRenderKey = null;
      await OBR.notification.show(
        `Anchored ${cfg.shape} to ${clickedTokens[0].name}. Now aim & click or drag to place!`,
        "INFO"
      );
      triggerDynamicPreviewRefresh();
      return;
    }
    await OBR.notification.show(
      `Click your character token on the map to anchor the ${cfg.shape} first.`,
      "WARNING"
    );
    return;
  }

  const result = computeCurrentCellsAndOrigin(pointerPosition);
  if (result.missingCasterToken || result.cells.length === 0) {
    await OBR.notification.show(
      `Click your character token first to anchor the ${cfg.shape}.`,
      "WARNING"
    );
    return;
  }

  const caughtTargets = findOverlappingTokens(
    result.cells,
    runtime.cachedTokens,
    dpi
  );

  const spatialSummary = buildSpatialSummary({
    shape: cfg.shape,
    sizeFt: result.effectiveSizeFt,
    originGrid: result.originGrid,
    direction: result.direction,
    includeCaster: cfg.includeCaster,
    affectedSquaresCount: result.cells.length,
    caughtTargets,
  });

  if (cfg.captureOnly) {
    const capturedCells = result.cells;
    const capturedSizeFt = result.effectiveSizeFt;
    await deactivateObrAoeTool();
    runtime.onAreaCaptured?.({
      shape: cfg.shape,
      sizeFt: capturedSizeFt,
      caughtTargets,
      squares: capturedCells,
      spatialSummary,
      damageType: cfg.damageType,
      spellName: cfg.spellName,
    });
    await OBR.notification.show(
      `Area drawn: caught ${caughtTargets.length} token${caughtTargets.length === 1 ? "" : "s"}. Review & send!`,
      "INFO"
    );
    return;
  }

  const payload: SaveRequestPayload = {
    id: crypto.randomUUID(),
    timestamp: Date.now(),
    casterPlayerId: runtime.playerId,
    casterCharacterKey: cfg.casterCharacterKey,
    casterName: cfg.casterName,
    spellName: cfg.spellName,
    spellRank: cfg.spellRank,
    saveType: cfg.saveType,
    saveDc: cfg.saveDc,
    damageType: cfg.damageType,
    rolledDamage: cfg.rolledDamage,
    spatialSummary,
    targets: caughtTargets.map((t) => ({ tokenId: t.id, tokenName: t.name })),
  };

  resetDragState();
  await clearLocalPreview();
  await Promise.all([
    broadcastCastFlash({
      id: crypto.randomUUID(),
      squares: result.cells,
      color: getAoeColor(cfg.damageType),
      durationMs: DEFAULT_FLASH_DURATION_MS,
      spellName: cfg.spellName,
    }),
    broadcastSaveRequested(payload),
  ]);
  runtime.onCastCommitted?.(payload, cfg.actionCost ?? 2);

  await OBR.notification.show(
    `${cfg.spellName}: sent ${caughtTargets.length} save request${caughtTargets.length === 1 ? "" : "s"} to GM.`,
    "SUCCESS"
  );
}

export async function registerAoeTool(options: {
  playerId: string;
  isGm?: boolean;
  onPreviewUpdate: (preview: AoeLivePreviewState) => void;
  onToolActiveChange?: (active: boolean) => void;
  onCastCommitted: (payload: SaveRequestPayload, actionCost: 1 | 2 | 3) => void;
  onAreaCaptured?: (captured: AoeAreaCapturedEvent) => void;
}): Promise<() => void> {
  runtime.playerId = options.playerId;
  runtime.isGm = Boolean(options.isGm);
  runtime.onPreviewUpdate = options.onPreviewUpdate;
  runtime.onToolActiveChange = options.onToolActiveChange;
  runtime.onCastCommitted = options.onCastCommitted;
  runtime.onAreaCaptured = options.onAreaCaptured;

  if (!OBR.isAvailable || !OBR.isReady) {
    return () => {
      runtime.onPreviewUpdate = undefined;
      runtime.onToolActiveChange = undefined;
      runtime.onCastCommitted = undefined;
      runtime.onAreaCaptured = undefined;
    };
  }

  await OBR.tool.create({
    id: AOE_TOOL_ID,
    icons: [
      {
        icon: ICON_URL,
        label: "PF2e AoE Targeter",
      },
    ],
    defaultMode: AOE_TOOL_MODE_ID,
  });

  await OBR.tool.createMode({
    id: AOE_TOOL_MODE_ID,
    icons: [
      {
        icon: ICON_URL,
        label: "Draw / Place PF2e AoE",
        filter: {
          activeTools: [AOE_TOOL_ID],
        },
      },
    ],
    cursors: [{ cursor: "crosshair" }],
    async onActivate() {
      runtime.isToolActive = true;
      resetDragState();
      runtime.onToolActiveChange?.(true);
      await clearLocalPreview();
      await refreshSceneCache();
      triggerDynamicPreviewRefresh();
    },
    async onDeactivate() {
      runtime.isToolActive = false;
      resetDragState();
      runtime.onToolActiveChange?.(false);
      await clearLocalPreview();
    },
    onToolMove(_context, event) {
      if (!runtime.config) return;
      schedulePreviewRender(event.pointerPosition);
    },
    async onToolDragStart(_context, event) {
      const cfg = runtime.config;
      if (!cfg) return;
      resetDragState();
      runtime.dragOriginWorld = event.pointerPosition;
      if (cfg.shape === "freehand") {
        const cell = worldToGridCell(
          event.pointerPosition.x,
          event.pointerPosition.y,
          runtime.cachedDpi
        );
        runtime.freehandCells.set(`${cell.x},${cell.y}`, cell);
        runtime.lastFreehandCell = cell;
      }
      schedulePreviewRender(event.pointerPosition);
    },
    onToolDragMove(_context, event) {
      const cfg = runtime.config;
      if (!cfg) return;
      const ptr = event.pointerPosition;
      if (cfg.shape === "freehand") {
        const cell = worldToGridCell(ptr.x, ptr.y, runtime.cachedDpi);
        const seg = runtime.lastFreehandCell
          ? interpolateFreehandCells(runtime.lastFreehandCell, cell)
          : [cell];
        for (const c of seg) {
          runtime.freehandCells.set(`${c.x},${c.y}`, c);
        }
        runtime.lastFreehandCell = cell;
        schedulePreviewRender(ptr);
        return;
      }
      if (cfg.shape === "burst" && runtime.dragOriginWorld) {
        runtime.draggedSizeFt = computeDraggedAoeSizeFt({
          originWorld: runtime.dragOriginWorld,
          cursorWorld: ptr,
          dpi: runtime.cachedDpi,
          minFt: 5,
          maxFt: 120,
        });
      } else if (cfg.shape === "emanation") {
        const caster = resolveCasterToken();
        if (caster) {
          runtime.draggedSizeFt = computeDraggedAoeSizeFt({
            originWorld: caster.position,
            cursorWorld: ptr,
            dpi: runtime.cachedDpi,
            minFt: 5,
            maxFt: 120,
          });
        }
      }
      // Cone & Line: keep PF2e caster origin and configured size (aiming smoothly as you drag!)
      schedulePreviewRender(ptr);
    },
    async onToolDragEnd(_context, event) {
      if (!runtime.config) return;
      if (runtime.config.shape === "freehand") {
        const cell = worldToGridCell(
          event.pointerPosition.x,
          event.pointerPosition.y,
          runtime.cachedDpi
        );
        const seg = runtime.lastFreehandCell
          ? interpolateFreehandCells(runtime.lastFreehandCell, cell)
          : [cell];
        for (const c of seg) {
          runtime.freehandCells.set(`${c.x},${c.y}`, c);
        }
      }
      await commitAoeAtPointer(event.pointerPosition);
    },
    onToolDragCancel() {
      resetDragState();
      void clearLocalPreview();
    },
    async onToolClick(_context, event) {
      await commitAoeAtPointer(event.pointerPosition);
    },
    async onKeyDown(_context, event) {
      if (event.key === "Escape") {
        await deactivateObrAoeTool();
      }
    },
  });

  // Keep caster token position fresh if a token moves while the AoE tool is active
  const unsubItems = OBR.scene.items.onChange(() => {
    if (runtime.isToolActive && runtime.config) {
      triggerDynamicPreviewRefresh();
    }
  });

  return () => {
    unsubItems();
    runtime.isToolActive = false;
    void clearLocalPreview();
    OBR.tool.removeMode(AOE_TOOL_MODE_ID).catch(() => {});
    OBR.tool.remove(AOE_TOOL_ID).catch(() => {});
  };
}

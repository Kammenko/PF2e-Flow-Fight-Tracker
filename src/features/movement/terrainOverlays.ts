import OBR, {
  buildShape,
  buildText,
  type Item,
} from "@owlbear-rodeo/sdk";
import { EXTENSION_ID, ICON_URL } from "../../core/constants";
import type { TokenRef } from "../../core/types";
import {
  TERRAIN_ZONE_META,
  type TerrainZone,
  type TerrainZoneKind,
  type TokenAltitudeState,
} from "./types";
import { getGroundElevationAtCell } from "./pf2eMovementEngine";

const TERRAIN_OVERLAY_META_KEY = `${EXTENSION_ID}/terrain-overlay`;
const TERRAIN_PREVIEW_META_KEY = `${EXTENSION_ID}/terrain-paint-preview`;
export const TERRAIN_PAINT_MODE_ID = `${EXTENSION_ID}/terrain-paint-mode`;

const TERRAIN_ZONES_LS_PREFIX = "pf2e_flow_terrain_zones_v1_";
const TOKEN_ALTITUDES_LS_PREFIX = "pf2e_flow_token_altitudes_v1_";

export function loadTerrainZones(roomId: string): TerrainZone[] {
  try {
    const raw = localStorage.getItem(
      `${TERRAIN_ZONES_LS_PREFIX}${roomId || "standalone"}`
    );
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as TerrainZone[]) : [];
  } catch {
    return [];
  }
}

export function saveTerrainZones(roomId: string, zones: TerrainZone[]): void {
  try {
    localStorage.setItem(
      `${TERRAIN_ZONES_LS_PREFIX}${roomId || "standalone"}`,
      JSON.stringify(zones)
    );
  } catch {
    // Ignore storage quota errors
  }
}

export function loadTokenAltitudes(
  roomId: string
): Record<string, TokenAltitudeState> {
  try {
    const raw = localStorage.getItem(
      `${TOKEN_ALTITUDES_LS_PREFIX}${roomId || "standalone"}`
    );
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object"
      ? (parsed as Record<string, TokenAltitudeState>)
      : {};
  } catch {
    return {};
  }
}

export function saveTokenAltitudes(
  roomId: string,
  altitudes: Record<string, TokenAltitudeState>
): void {
  try {
    localStorage.setItem(
      `${TOKEN_ALTITUDES_LS_PREFIX}${roomId || "standalone"}`,
      JSON.stringify(altitudes)
    );
  } catch {
    // Ignore storage quota errors
  }
}

function buildZoneBadgeText(z: TerrainZone, isGm: boolean): string {
  const meta = TERRAIN_ZONE_META[z.kind];
  if (z.kind === "platform") {
    return `+${z.elevationFt} ft ${z.name || meta.shortTag}${
      z.dc ? ` (Climb DC ${z.dc})` : ""
    }`;
  }
  if (z.kind === "pit") {
    return `${z.elevationFt} ft ${z.name || meta.shortTag}${
      z.hidden && isGm ? " [HIDDEN]" : ""
    }`;
  }
  if (z.kind === "water") {
    return `${z.name || "Water"} (Swim DC ${z.dc ?? 15})`;
  }
  if (z.kind === "balance") {
    return `${z.name || "Ledge"} (Balance DC ${z.dc ?? 15})`;
  }
  if (z.kind === "trigger") {
    return `Trigger: ${z.name}${z.triggered ? " (Fired)" : ""}`;
  }
  if (z.kind === "boundary") {
    return `Boundary: ${z.name}`;
  }
  return z.name || meta.shortTag;
}

let lastTerrainSig = "";
let terrainDraining = false;
let pendingTerrainJob: {
  isGm: boolean;
  zones: TerrainZone[];
  altitudes: Record<string, TokenAltitudeState>;
  tokens: TokenRef[];
} | null = null;

async function deleteExistingTerrainOverlays(): Promise<void> {
  const existing = await OBR.scene.local.getItems(
    (item) => Boolean(item.metadata?.[TERRAIN_OVERLAY_META_KEY])
  );
  if (existing.length > 0) {
    await OBR.scene.local.deleteItems(existing.map((i) => i.id));
  }
}

export async function clearTerrainOverlays(): Promise<void> {
  pendingTerrainJob = null;
  lastTerrainSig = "";
  if (!OBR.isAvailable || !OBR.isReady) return;
  try {
    const ready = await OBR.scene.isReady();
    if (!ready) return;
    await deleteExistingTerrainOverlays();
  } catch {
    // Ignore
  }
}

async function drainTerrainQueue(): Promise<void> {
  if (terrainDraining) return;
  terrainDraining = true;

  try {
    while (pendingTerrainJob) {
      const job = pendingTerrainJob;
      pendingTerrainJob = null;

      if (!OBR.isAvailable || !OBR.isReady) continue;
      const ready = await OBR.scene.isReady();
      if (!ready) continue;

      const visibleZones = job.zones.filter((z) => {
        if (job.isGm) return true;
        if (z.kind === "trigger") return false;
        if (z.hidden && !z.triggered) return false;
        return true;
      });

      const sig = [
        job.isGm ? "GM" : "PL",
        visibleZones
          .map(
            (z) =>
              `${z.id}:${z.kind}:${z.minGx},${z.maxGx},${z.minGy},${z.maxGy}:${z.elevationFt}:${
                z.hidden ? 1 : 0
              }:${z.triggered ? 1 : 0}`
          )
          .join("|"),
        job.tokens
          .map((t) => {
            const alt = job.altitudes[t.id]?.elevationFt ?? 0;
            return `${t.id}:${Math.round(t.position.x)},${Math.round(
              t.position.y
            )}:${alt}`;
          })
          .join("|"),
      ].join("#");

      if (sig === lastTerrainSig) continue;

      const dpi = await OBR.scene.grid.getDpi();
      const meta = { [TERRAIN_OVERLAY_META_KEY]: true };
      const itemsToAdd: Item[] = [];

      // 1. Render Terrain & Elevation Zones on DRAWING layer
      for (const z of visibleZones) {
        const zMeta = TERRAIN_ZONE_META[z.kind];
        const x = z.minGx * dpi;
        const y = z.minGy * dpi;
        const w = (z.maxGx - z.minGx + 1) * dpi;
        const h = (z.maxGy - z.minGy + 1) * dpi;
        const isDashed =
          z.kind === "boundary" ||
          z.kind === "trigger" ||
          Boolean(z.hidden && !z.triggered);

        const rect = buildShape()
          .shapeType("RECTANGLE")
          .width(w)
          .height(h)
          .position({ x, y })
          .fillColor(zMeta.color)
          .fillOpacity(z.kind === "boundary" ? 0.12 : z.hidden ? 0.16 : 0.22)
          .strokeColor(zMeta.color)
          .strokeWidth(isDashed ? 4 : 3)
          .strokeOpacity(0.88)
          .strokeDash(isDashed ? [12, 8] : [])
          .layer("DRAWING")
          .disableHit(true)
          .locked(true)
          .metadata(meta)
          .build();

        const badge = buildText()
          .plainText(buildZoneBadgeText(z, job.isGm))
          .fontSize(12)
          .fontWeight(700)
          .fillColor("#f8fafc")
          .strokeColor("#08090e")
          .strokeWidth(3)
          .position({ x: x + 6, y: y + 6 })
          .layer("DRAWING")
          .disableHit(true)
          .locked(true)
          .metadata(meta)
          .build();

        itemsToAdd.push(rect, badge);
      }

      // 2. Render Live 3D Token Altitude Badges (▲ +15 ft / ▼ -20 ft)
      for (const tok of job.tokens) {
        const alt = job.altitudes[tok.id]?.elevationFt ?? 0;
        if (alt === 0) continue;

        const gx = Math.floor(tok.position.x / dpi);
        const gy = Math.floor(tok.position.y / dpi);
        const ground = getGroundElevationAtCell(gx, gy, job.zones, {
          includeHiddenPits: true,
        });
        const isFlying = alt > ground;
        const color =
          alt < 0 ? "#f87171" : isFlying ? "#38bdf8" : "#fbbf24";
        const label =
          alt > 0
            ? `${isFlying ? "✈ " : "▲ "}+${alt} ft`
            : `▼ ${alt} ft`;

        const wSq = Math.max(1, tok.gridSize?.width ?? 1);
        const hSq = Math.max(1, tok.gridSize?.height ?? 1);

        const badge = buildText()
          .plainText(label)
          .fontSize(12)
          .fontWeight(800)
          .fillColor(color)
          .strokeColor("#08090e")
          .strokeWidth(3)
          .position({
            x: tok.position.x + (wSq * dpi) / 2 - 46,
            y: tok.position.y - (hSq * dpi) / 2 - 18,
          })
          .attachedTo(tok.id)
          .layer("ATTACHMENT")
          .disableHit(true)
          .locked(true)
          .metadata(meta)
          .build();
        itemsToAdd.push(badge);
      }

      await deleteExistingTerrainOverlays();
      if (itemsToAdd.length > 0) {
        await OBR.scene.local.addItems(itemsToAdd);
      }
      lastTerrainSig = sig;
    }
  } catch (err) {
    lastTerrainSig = "";
    console.warn("[PF2e Flow] Terrain overlay render error:", err);
  } finally {
    terrainDraining = false;
  }
}

export function syncTerrainOverlays(job: {
  isGm: boolean;
  zones: TerrainZone[];
  altitudes: Record<string, TokenAltitudeState>;
  tokens: TokenRef[];
}): void {
  pendingTerrainJob = job;
  void drainTerrainQueue();
}

// ---------- GM 2-Click Grid-Snapped Zone Painter Tool ----------

async function clearPaintPreview(): Promise<void> {
  try {
    const items = await OBR.scene.local.getItems(
      (i) => Boolean(i.metadata?.[TERRAIN_PREVIEW_META_KEY])
    );
    if (items.length > 0) {
      await OBR.scene.local.deleteItems(items.map((i) => i.id));
    }
  } catch {
    // Ignore
  }
}

export async function startTerrainPaintTool(params: {
  draft: {
    kind: TerrainZoneKind;
    name: string;
    elevationFt: number;
    dc?: number;
    hidden?: boolean;
    linkedEncounterId?: string;
    triggerNote?: string;
    pauseAndAskGm?: boolean;
  };
  onCreated: (zone: TerrainZone) => void;
  onDeactivated?: () => void;
}): Promise<() => void> {
  if (!OBR.isAvailable || !OBR.isReady) return () => {};

  let corner1: { gx: number; gy: number } | null = null;
  const metaColor = TERRAIN_ZONE_META[params.draft.kind].color;

  const renderPreview = async (corner2: { gx: number; gy: number }) => {
    if (!corner1) return;
    const dpi = await OBR.scene.grid.getDpi();
    const minGx = Math.min(corner1.gx, corner2.gx);
    const maxGx = Math.max(corner1.gx, corner2.gx);
    const minGy = Math.min(corner1.gy, corner2.gy);
    const maxGy = Math.max(corner1.gy, corner2.gy);

    await clearPaintPreview();
    const rect = buildShape()
      .shapeType("RECTANGLE")
      .width((maxGx - minGx + 1) * dpi)
      .height((maxGy - minGy + 1) * dpi)
      .position({ x: minGx * dpi, y: minGy * dpi })
      .fillColor(metaColor)
      .fillOpacity(0.28)
      .strokeColor(metaColor)
      .strokeWidth(4)
      .strokeDash([10, 6])
      .layer("CONTROL")
      .disableHit(true)
      .locked(true)
      .metadata({ [TERRAIN_PREVIEW_META_KEY]: true })
      .build();
    await OBR.scene.local.addItems([rect]);
  };

  const cleanup = () => {
    corner1 = null;
    void clearPaintPreview();
    void OBR.tool.removeMode(TERRAIN_PAINT_MODE_ID);
    params.onDeactivated?.();
  };

  await OBR.tool.createMode({
    id: TERRAIN_PAINT_MODE_ID,
    icons: [
      {
        icon: ICON_URL,
        label: `Paint ${TERRAIN_ZONE_META[params.draft.kind].shortTag}`,
        filter: { activeTools: ["rodeo.owlbear.tool/move"] },
      },
    ],
    cursors: [{ cursor: "crosshair" }],
    onToolClick: async (_ctx, event) => {
      const dpi = await OBR.scene.grid.getDpi();
      const cell = {
        gx: Math.floor(event.pointerPosition.x / dpi),
        gy: Math.floor(event.pointerPosition.y / dpi),
      };
      if (!corner1) {
        corner1 = cell;
        await renderPreview(cell);
        return;
      }

      const zone: TerrainZone = {
        id: `tz-${crypto.randomUUID().slice(0, 8)}`,
        kind: params.draft.kind,
        name:
          params.draft.name.trim() ||
          TERRAIN_ZONE_META[params.draft.kind].shortTag,
        minGx: Math.min(corner1.gx, cell.gx),
        maxGx: Math.max(corner1.gx, cell.gx),
        minGy: Math.min(corner1.gy, cell.gy),
        maxGy: Math.max(corner1.gy, cell.gy),
        elevationFt: params.draft.elevationFt,
        dc: params.draft.dc,
        hidden: params.draft.hidden,
        linkedEncounterId: params.draft.linkedEncounterId,
        triggerNote: params.draft.triggerNote,
        pauseAndAskGm: params.draft.pauseAndAskGm,
        triggered: false,
        createdAt: Date.now(),
      };
      params.onCreated(zone);
      cleanup();
    },
    onToolMove: async (_ctx, event) => {
      if (!corner1) return;
      const dpi = await OBR.scene.grid.getDpi();
      const cell = {
        gx: Math.floor(event.pointerPosition.x / dpi),
        gy: Math.floor(event.pointerPosition.y / dpi),
      };
      await renderPreview(cell);
    },
    onKeyDown: async (_ctx, event) => {
      if (event.key === "Escape") {
        cleanup();
      }
    },
    onDeactivate: () => {
      void clearPaintPreview();
      params.onDeactivated?.();
    },
  });

  await OBR.tool.activateMode("rodeo.owlbear.tool/move", TERRAIN_PAINT_MODE_ID);
  return cleanup;
}

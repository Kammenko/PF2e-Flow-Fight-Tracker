import OBR, { buildImage } from "@owlbear-rodeo/sdk";
import type {
  ActiveBattleState,
  BattleCombatant,
  CreatureSize,
  MonsterTemplate,
} from "../../core/types";
import { EXTENSION_ID, ICON_URL } from "../../core/constants";
import { sizeToGridDimensions } from "./monsterCatalog";

const PIN_TOOL_MODE_ID = `${EXTENSION_ID}/pin-spot-mode`;

function escapeSvgText(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/**
 * Generates a crisp obsidian-and-amber circular SVG monogram token data URI
 * when spawning a monster that has no saved image URL.
 */
export function buildMonogramTokenDataUri(
  name: string,
  size: CreatureSize
): string {
  const words = name
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  const initials =
    words.length >= 2
      ? `${words[0][0]}${words[1][0]}`.toUpperCase()
      : name.slice(0, 2).toUpperCase() || "M";
  const shortLabel = escapeSvgText(name.slice(0, 14));
  const dims = sizeToGridDimensions(size);
  const px = 150 * dims.width;

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${px}" height="${px}" viewBox="0 0 150 150">
    <defs>
      <radialGradient id="g" cx="40%" cy="35%" r="70%">
        <stop offset="0%" stop-color="#2a2433"/>
        <stop offset="100%" stop-color="#111116"/>
      </radialGradient>
    </defs>
    <circle cx="75" cy="75" r="68" fill="url(#g)" stroke="#f59e0b" stroke-width="5"/>
    <circle cx="75" cy="75" r="59" fill="none" stroke="rgba(245,158,11,0.3)" stroke-width="1.5"/>
    <text x="75" y="82" text-anchor="middle" font-family="Inter,Arial,sans-serif" font-size="44" font-weight="800" fill="#fde68a">${escapeSvgText(initials)}</text>
    <text x="75" y="116" text-anchor="middle" font-family="Inter,Arial,sans-serif" font-size="13" font-weight="600" fill="#d4d4d8">${shortLabel}</text>
  </svg>`;

  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

async function resolveDefaultSpawnPosition(): Promise<{ x: number; y: number }> {
  try {
    const dpi = await OBR.scene.grid.getDpi();
    const width = await OBR.viewport.getWidth();
    const height = await OBR.viewport.getHeight();
    const center = await OBR.viewport.inverseTransformPoint({
      x: width / 2,
      y: height / 2,
    });
    const snapped = await OBR.scene.grid.snapPosition(center, 1);
    return snapped ?? { x: Math.round(center.x / dpi) * dpi, y: Math.round(center.y / dpi) * dpi };
  } catch {
    return { x: 300, y: 300 };
  }
}

export async function spawnSingleCombatantToken(
  combatant: BattleCombatant,
  template?: MonsterTemplate,
  positionOverride?: { x: number; y: number }
): Promise<string | null> {
  if (!OBR.isAvailable || !OBR.isReady) return null;
  const ready = await OBR.scene.isReady();
  if (!ready) return null;

  const dpi = await OBR.scene.grid.getDpi();
  const size: CreatureSize = template?.size ?? "medium";
  const dims =
    combatant.tokenSnapshot?.gridSize ?? sizeToGridDimensions(size);
  const pos =
    positionOverride ??
    combatant.plannedPosition ??
    (await resolveDefaultSpawnPosition());

  const imgUrl =
    combatant.tokenSnapshot?.imageUrl ||
    buildMonogramTokenDataUri(combatant.name, size);
  const imgW = combatant.tokenSnapshot?.imageWidth ?? 150 * dims.width;
  const imgH = combatant.tokenSnapshot?.imageHeight ?? 150 * dims.height;
  const imgDpi = combatant.tokenSnapshot?.gridDpi ?? 150;

  const item = buildImage(
    {
      width: imgW,
      height: imgH,
      url: imgUrl,
      mime: imgUrl.startsWith("data:image/svg+xml") ? "image/svg+xml" : "image/png",
    },
    {
      dpi: imgDpi,
      offset: { x: imgW / 2, y: imgH / 2 },
    }
  )
    .layer("CHARACTER")
    .name(combatant.name)
    .plainText(combatant.name)
    .position({
      x: pos.x ?? dpi * 2,
      y: pos.y ?? dpi * 2,
    })
    .scale({
      x: combatant.tokenSnapshot?.scaleX ?? 1,
      y: combatant.tokenSnapshot?.scaleY ?? 1,
    })
    .visible(!combatant.isHiddenFromPlayers)
    .build();

  await OBR.scene.items.addItems([item]);
  return item.id;
}

export async function setTokenVisibility(
  tokenId: string,
  visible: boolean
): Promise<void> {
  if (!OBR.isAvailable || !OBR.isReady) return;
  const ready = await OBR.scene.isReady();
  if (!ready) return;
  try {
    await OBR.scene.items.updateItems([tokenId], (items) => {
      for (const item of items) {
        item.visible = visible;
      }
    });
  } catch (err) {
    console.warn("[PF2e Flow] Unable to toggle token visibility:", err);
  }
}

/**
 * Called on 1-click Start Fight:
 * - Reveals already-linked hidden tokens (unless combatant.isHiddenFromPlayers).
 * - Optionally snaps linked tokens to plannedPosition if snapLinkedToPlanned is true.
 * - Spawns unplaced combatants that have a plannedPosition (when spawnPlannedUnplaced is true).
 */
export async function spawnOrRevealEncounterTokens(
  battle: ActiveBattleState,
  templates: MonsterTemplate[],
  opts: { spawnPlannedUnplaced: boolean; snapLinkedToPlanned?: boolean }
): Promise<ActiveBattleState> {
  if (!OBR.isAvailable || !OBR.isReady) return battle;
  const ready = await OBR.scene.isReady();
  if (!ready) return battle;

  const existingItems = await OBR.scene.items.getItems(
    (item) => item.layer === "CHARACTER"
  );
  const existingIds = new Set(existingItems.map((i) => i.id));
  const tplById = new Map(templates.map((t) => [t.id, t]));

  const toUpdate: Array<{
    id: string;
    visible: boolean;
    position?: { x: number; y: number };
  }> = [];
  const nextCombatants: BattleCombatant[] = [];

  for (const c of battle.combatants) {
    if (c.side !== "npc") {
      nextCombatants.push(c);
      continue;
    }

    if (c.linkedTokenId && existingIds.has(c.linkedTokenId)) {
      toUpdate.push({
        id: c.linkedTokenId,
        visible: !c.isHiddenFromPlayers,
        position:
          opts.snapLinkedToPlanned && c.plannedPosition
            ? c.plannedPosition
            : undefined,
      });
      nextCombatants.push(c);
    } else if (opts.spawnPlannedUnplaced && c.plannedPosition) {
      const tpl = c.monsterTemplateId ? tplById.get(c.monsterTemplateId) : undefined;
      const newId = await spawnSingleCombatantToken(c, tpl, c.plannedPosition);
      nextCombatants.push(newId ? { ...c, linkedTokenId: newId } : c);
    } else {
      nextCombatants.push(c);
    }
  }

  if (toUpdate.length > 0) {
    const updateMap = new Map(toUpdate.map((u) => [u.id, u]));
    await OBR.scene.items.updateItems(
      toUpdate.map((u) => u.id),
      (items) => {
        for (const item of items) {
          const patch = updateMap.get(item.id);
          if (!patch) continue;
          item.visible = patch.visible;
          if (patch.position) {
            item.position = patch.position;
          }
        }
      }
    );
  }

  return {
    ...battle,
    combatants: nextCombatants,
    updatedAt: Date.now(),
  };
}

/**
 * Temporarily activates a 1-click OBR map mode to record a planned monster spot (x, y)
 * without adding a visible token to the map yet.
 */
export async function startPinSpotMode(
  onPicked: (pos: { x: number; y: number }, gridCell: { x: number; y: number }) => void
): Promise<() => void> {
  if (!OBR.isAvailable || !OBR.isReady) return () => {};

  const cleanup = () => {
    void OBR.tool.removeMode(PIN_TOOL_MODE_ID);
  };

  await OBR.tool.createMode({
    id: PIN_TOOL_MODE_ID,
    icons: [
      {
        icon: ICON_URL,
        label: "Pin Monster Spot",
        filter: { activeTools: ["rodeo.owlbear.tool/move"] },
      },
    ],
    cursors: [{ cursor: "crosshair" }],
    onToolClick: async (_ctx, event) => {
      try {
        const dpi = await OBR.scene.grid.getDpi();
        const snapped =
          (await OBR.scene.grid.snapPosition(event.pointerPosition, 1)) ??
          event.pointerPosition;
        const gridCell = {
          x: Math.floor(snapped.x / dpi),
          y: Math.floor(snapped.y / dpi),
        };
        onPicked(snapped, gridCell);
      } finally {
        cleanup();
      }
    },
  });

  await OBR.tool.activateMode("rodeo.owlbear.tool/move", PIN_TOOL_MODE_ID);
  return cleanup;
}

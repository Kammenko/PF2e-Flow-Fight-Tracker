import OBR, { type Item } from "@owlbear-rodeo/sdk";
import type { PendingMovement, TokenRef } from "../../core/types";
import {
  getTokenFootprint,
  pf2eDistanceFt,
  type GridCoord,
} from "../aoe/pf2eGrid";
import { itemToTokenRef } from "./tokens";

const MOVE_DEBOUNCE_MS = 600;

export function isTrackableCharacterToken(item: Item): boolean {
  return (
    item.layer === "CHARACTER" &&
    item.type === "IMAGE" &&
    !item.attachedTo &&
    item.visible
  );
}

/**
 * Pure helper computing PF2e 5-10-5 movement distance and melee adjacency (5 ft)
 * against other CHARACTER tokens on the scene.
 */
export function computeMovementStaging(params: {
  movedToken: TokenRef;
  fromCell: GridCoord;
  toCell: GridCoord;
  otherTokens: TokenRef[];
  dpi: number;
}): PendingMovement | null {
  const { movedToken, fromCell, toCell, otherTokens, dpi } = params;
  const distanceFt = pf2eDistanceFt(toCell.x - fromCell.x, toCell.y - fromCell.y);
  if (distanceFt <= 0) return null;

  const movedFootprint = getTokenFootprint(movedToken, dpi);
  let adjacentTargetName: string | undefined;

  for (const other of otherTokens) {
    if (other.id === movedToken.id) continue;
    const otherFp = getTokenFootprint(other, dpi);

    // Closest grid distance between footprints
    const dx =
      movedFootprint.maxX < otherFp.minX
        ? otherFp.minX - movedFootprint.maxX
        : otherFp.maxX < movedFootprint.minX
        ? movedFootprint.minX - otherFp.maxX
        : 0;
    const dy =
      movedFootprint.maxY < otherFp.minY
        ? otherFp.minY - movedFootprint.maxY
        : otherFp.maxY < movedFootprint.minY
        ? movedFootprint.minY - otherFp.maxY
        : 0;

    const distToOtherFt = pf2eDistanceFt(dx, dy);
    if (distToOtherFt === 5) {
      adjacentTargetName = other.name;
      break;
    }
  }

  const summary = adjacentTargetName
    ? `Moved ${distanceFt} ft into melee with ${adjacentTargetName}`
    : `Repositioned ${distanceFt} ft`;

  const shortLabel = adjacentTargetName
    ? `${distanceFt} ft → ${adjacentTargetName}`
    : `${distanceFt} ft`;

  return {
    tokenId: movedToken.id,
    tokenName: movedToken.name,
    distanceFt,
    fromCell,
    toCell,
    adjacentTargetName,
    summary,
    shortLabel,
    timestamp: Date.now(),
  };
}

/**
 * Watches OBR.scene.items.onChange for CHARACTER image tokens (!item.attachedTo),
 * debounces drag completion (~600ms), and emits PF2e 5-10-5 movement summaries.
 */
export async function registerMovementTracker(
  onTokenMoved: (movement: PendingMovement) => void
): Promise<() => void> {
  if (!OBR.isAvailable || !OBR.isReady) {
    return () => {};
  }

  let disposed = false;
  let cachedDpi = 150;
  const settledCells = new Map<string, GridCoord>();
  const latestTokens = new Map<string, TokenRef>();
  const debounceTimers = new Map<string, ReturnType<typeof setTimeout>>();

  const clearAllTimers = () => {
    for (const timer of debounceTimers.values()) {
      clearTimeout(timer);
    }
    debounceTimers.clear();
  };

  const snapshotInitialScene = async () => {
    clearAllTimers();
    settledCells.clear();
    latestTokens.clear();

    const sceneReady = await OBR.scene.isReady();
    if (!sceneReady || disposed) return;

    const [dpi, items] = await Promise.all([
      OBR.scene.grid.getDpi(),
      OBR.scene.items.getItems(isTrackableCharacterToken),
    ]);
    if (disposed) return;

    cachedDpi = dpi;
    for (const item of items) {
      const ref = itemToTokenRef(item, dpi);
      latestTokens.set(ref.id, ref);
      if (ref.gridCell) {
        settledCells.set(ref.id, ref.gridCell);
      }
    }
  };

  await snapshotInitialScene();

  const unsubItems = OBR.scene.items.onChange((items) => {
    if (disposed) return;

    const trackable = items.filter(isTrackableCharacterToken);
    const activeIds = new Set<string>();

    for (const item of trackable) {
      const ref = itemToTokenRef(item, cachedDpi);
      activeIds.add(ref.id);
      latestTokens.set(ref.id, ref);

      const currentCell = ref.gridCell;
      if (!currentCell) continue;

      const settled = settledCells.get(ref.id);
      if (!settled) {
        // Newly added token on map: record initial cell without firing a move
        settledCells.set(ref.id, currentCell);
        continue;
      }

      if (currentCell.x === settled.x && currentCell.y === settled.y) {
        // Returned to origin square before debounce finished
        const existingTimer = debounceTimers.get(ref.id);
        if (existingTimer) {
          clearTimeout(existingTimer);
          debounceTimers.delete(ref.id);
        }
        continue;
      }

      const existingTimer = debounceTimers.get(ref.id);
      if (existingTimer) {
        clearTimeout(existingTimer);
      }

      const tokenId = ref.id;
      const timer = setTimeout(() => {
        debounceTimers.delete(tokenId);
        if (disposed) return;

        const finalToken = latestTokens.get(tokenId);
        const fromCell = settledCells.get(tokenId);
        const toCell = finalToken?.gridCell;
        if (!finalToken || !fromCell || !toCell) return;

        settledCells.set(tokenId, toCell);

        const movement = computeMovementStaging({
          movedToken: finalToken,
          fromCell,
          toCell,
          otherTokens: Array.from(latestTokens.values()),
          dpi: cachedDpi,
        });

        if (movement) {
          onTokenMoved(movement);
        }
      }, MOVE_DEBOUNCE_MS);

      debounceTimers.set(tokenId, timer);
    }

    // Prune deleted tokens
    for (const knownId of Array.from(latestTokens.keys())) {
      if (!activeIds.has(knownId)) {
        latestTokens.delete(knownId);
        settledCells.delete(knownId);
        const t = debounceTimers.get(knownId);
        if (t) {
          clearTimeout(t);
          debounceTimers.delete(knownId);
        }
      }
    }
  });

  const unsubScene = OBR.scene.onReadyChange((ready) => {
    if (ready) {
      void snapshotInitialScene();
    } else {
      clearAllTimers();
      settledCells.clear();
      latestTokens.clear();
    }
  });

  return () => {
    disposed = true;
    clearAllTimers();
    unsubItems();
    unsubScene();
  };
}

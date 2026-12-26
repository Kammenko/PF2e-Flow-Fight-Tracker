import OBR from "@owlbear-rodeo/sdk";
import type {
  ActiveBattleState,
  MonsterTemplate,
  TokenRef,
} from "../../core/types";
import {
  setTokenVisibility,
  spawnSingleCombatantToken,
} from "../battle/tokenSpawner";
import type {
  ConnectorFightState,
  ConnectorMapPlacement,
} from "./types";

const PLACEMENTS_LS_KEY = "pf2e_flow_connector_map_placements_v1";

export function placementKey(fightId: string, combatantId: string): string {
  return `${fightId}:${combatantId}`;
}

export function loadConnectorPlacements(): Record<string, ConnectorMapPlacement> {
  try {
    const raw = localStorage.getItem(PLACEMENTS_LS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return {};
    return parsed as Record<string, ConnectorMapPlacement>;
  } catch {
    return {};
  }
}

export function saveConnectorPlacements(
  placements: Record<string, ConnectorMapPlacement>
): void {
  try {
    localStorage.setItem(PLACEMENTS_LS_KEY, JSON.stringify(placements));
  } catch (err) {
    console.warn("[PF2e Flow] Unable to persist connector map placements:", err);
  }
}

export function upsertConnectorPlacement(
  placements: Record<string, ConnectorMapPlacement>,
  patch: Omit<ConnectorMapPlacement, "key" | "updatedAt">
): Record<string, ConnectorMapPlacement> {
  const key = placementKey(patch.fightId, patch.combatantId);
  const existing = placements[key];
  const next: Record<string, ConnectorMapPlacement> = {
    ...placements,
    [key]: {
      ...existing,
      ...patch,
      key,
      updatedAt: Date.now(),
    },
  };
  saveConnectorPlacements(next);
  return next;
}

/**
 * Captures current OBR map positions & token snapshots for every combatant in a
 * connected fight that has a linked OBR token on the current scene.
 */
export async function captureFightTokenPlacements(
  fightId: string,
  battle: ActiveBattleState,
  sceneTokens: TokenRef[],
  existingPlacements: Record<string, ConnectorMapPlacement>
): Promise<{
  placements: Record<string, ConnectorMapPlacement>;
  capturedCount: number;
}> {
  const tokenById = new Map(sceneTokens.map((t) => [t.id, t]));
  const next = { ...existingPlacements };
  let capturedCount = 0;

  let rotationById = new Map<string, number>();
  let scaleById = new Map<string, { x: number; y: number }>();
  if (OBR.isAvailable && OBR.isReady) {
    try {
      const ready = await OBR.scene.isReady();
      if (ready) {
        const items = await OBR.scene.items.getItems(
          (item) => item.layer === "CHARACTER"
        );
        rotationById = new Map(items.map((i) => [i.id, i.rotation]));
        scaleById = new Map(items.map((i) => [i.id, i.scale]));
      }
    } catch {
      // Fallback to TokenRef positions only
    }
  }

  for (const c of battle.combatants) {
    const cid = c.externalId ?? c.id;
    if (!c.linkedTokenId) continue;
    const tok = tokenById.get(c.linkedTokenId);
    if (!tok) continue;
    const key = placementKey(fightId, cid);
    next[key] = {
      key,
      fightId,
      combatantId: cid,
      linkedTokenId: tok.id,
      position: { x: tok.position.x, y: tok.position.y },
      gridCell: tok.gridCell ? { ...tok.gridCell } : undefined,
      scale: scaleById.get(tok.id),
      rotation: rotationById.get(tok.id),
      tokenSnapshot: tok.tokenSnapshot ?? c.tokenSnapshot,
      updatedAt: Date.now(),
    };
    capturedCount++;
  }

  saveConnectorPlacements(next);
  return { placements: next, capturedCount };
}

/**
 * Spawns or repositions saved monster/hazard tokens for a connected Hub fight
 * onto the current OBR scene and records any newly created token IDs.
 */
export async function spawnSavedPlacementsForFight(
  fightId: string,
  battle: ActiveBattleState,
  templates: MonsterTemplate[],
  existingPlacements: Record<string, ConnectorMapPlacement>
): Promise<{
  placements: Record<string, ConnectorMapPlacement>;
  spawnedCount: number;
  movedCount: number;
}> {
  if (!OBR.isAvailable || !OBR.isReady) {
    return { placements: existingPlacements, spawnedCount: 0, movedCount: 0 };
  }
  const ready = await OBR.scene.isReady();
  if (!ready) {
    return { placements: existingPlacements, spawnedCount: 0, movedCount: 0 };
  }

  const existingItems = await OBR.scene.items.getItems(
    (item) => item.layer === "CHARACTER"
  );
  const existingIds = new Set(existingItems.map((i) => i.id));
  const tplById = new Map(templates.map((t) => [t.id, t]));

  const next = { ...existingPlacements };
  let spawnedCount = 0;
  let movedCount = 0;
  const moves: Array<{
    id: string;
    position: { x: number; y: number };
    visible: boolean;
    rotation?: number;
  }> = [];

  for (const c of battle.combatants) {
    if (c.side !== "npc") continue;
    const cid = c.externalId ?? c.id;
    const key = placementKey(fightId, cid);
    const saved = next[key];

    if (c.linkedTokenId && existingIds.has(c.linkedTokenId)) {
      if (saved?.position) {
        moves.push({
          id: c.linkedTokenId,
          position: saved.position,
          visible: !c.isHiddenFromPlayers,
          rotation: saved.rotation,
        });
        movedCount++;
      }
      continue;
    }

    if (saved?.position) {
      const tpl = c.monsterTemplateId ? tplById.get(c.monsterTemplateId) : undefined;
      const newTokenId = await spawnSingleCombatantToken(
        {
          ...c,
          plannedPosition: saved.position,
          tokenSnapshot: saved.tokenSnapshot ?? c.tokenSnapshot,
        },
        tpl,
        saved.position
      );
      if (newTokenId) {
        next[key] = {
          ...saved,
          linkedTokenId: newTokenId,
          updatedAt: Date.now(),
        };
        spawnedCount++;
      }
    }
  }

  if (moves.length > 0) {
    const map = new Map(moves.map((m) => [m.id, m]));
    await OBR.scene.items.updateItems(
      moves.map((m) => m.id),
      (items) => {
        for (const item of items) {
          const patch = map.get(item.id);
          if (!patch) continue;
          item.position = patch.position;
          item.visible = patch.visible;
          if (patch.rotation !== undefined) {
            item.rotation = patch.rotation;
          }
        }
      }
    );
  }

  saveConnectorPlacements(next);
  return { placements: next, spawnedCount, movedCount };
}

/**
 * Automatically mirrors Hub "sent means shown" presence changes onto linked OBR
 * tokens whenever the GM shows or hides a creature from Hub's web UI.
 */
export async function syncHubVisibilityToObrTokens(
  prevState: ConnectorFightState | null,
  nextState: ConnectorFightState,
  placements: Record<string, ConnectorMapPlacement>
): Promise<void> {
  if (!OBR.isAvailable || !OBR.isReady) return;
  if (!prevState || prevState.fightId !== nextState.fightId) return;
  if (nextState.phase === "free_roam") return;

  const prevIds = new Set(
    prevState.combatants.filter((c) => c.kind !== "pc").map((c) => c.id)
  );
  const nextIds = new Set(
    nextState.combatants.filter((c) => c.kind !== "pc").map((c) => c.id)
  );

  for (const id of prevIds) {
    if (nextIds.has(id)) continue;
    const placement = placements[placementKey(nextState.fightId, id)];
    if (placement?.linkedTokenId) {
      await setTokenVisibility(placement.linkedTokenId, false);
    }
  }

  for (const id of nextIds) {
    if (prevIds.has(id)) continue;
    const placement = placements[placementKey(nextState.fightId, id)];
    if (placement?.linkedTokenId) {
      await setTokenVisibility(placement.linkedTokenId, true);
    }
  }
}

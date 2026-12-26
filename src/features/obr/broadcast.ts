import OBR from "@owlbear-rodeo/sdk";
import { BROADCAST_CHANNELS } from "../../core/constants";
import type {
  CastFlashPayload,
  CombatEvent,
  PcVitalsPatchPayload,
  PlayerBattleSnapshot,
  PlayerInitiativeSubmitPayload,
  PlayerSheetAssignedPayload,
  SaveRequestPayload,
  SaveResolvedPayload,
  SheetSyncRequestPayload,
} from "../../core/types";
import type { ConnectorNudgePayload } from "../connector/types";
import type {
  FogGlobalConfig,
  FogHiddenTokensPayload,
  TokenMoveRequestPayload,
} from "../fog/types";
import type {
  TerrainSyncPayload,
  TriggerCrossedPayload,
} from "../movement/types";

export interface PlayerEndTurnPayload {
  characterKey: string;
  characterName: string;
  senderPlayerId: string;
  endedAt: number;
}

type Listener<T> = (payload: T) => void;

// Local in-memory bus so standalone mode and same-tab GM self-casts work seamlessly
const localListeners = {
  saveRequested: new Set<Listener<SaveRequestPayload>>(),
  saveResolved: new Set<Listener<SaveResolvedPayload>>(),
  combatEvent: new Set<Listener<CombatEvent>>(),
  castFlash: new Set<Listener<CastFlashPayload>>(),
  playerSheetAssigned: new Set<Listener<PlayerSheetAssignedPayload>>(),
  sheetSyncRequest: new Set<Listener<SheetSyncRequestPayload>>(),
  pcVitalsPatch: new Set<Listener<PcVitalsPatchPayload>>(),
  battleSync: new Set<Listener<PlayerBattleSnapshot>>(),
  battleSyncRequest: new Set<Listener<{ playerId: string }>>(),
  playerInitiativeSubmit: new Set<Listener<PlayerInitiativeSubmitPayload>>(),
  playerEndTurn: new Set<Listener<PlayerEndTurnPayload>>(),
  connectorNudge: new Set<Listener<ConnectorNudgePayload>>(),
  fogConfig: new Set<Listener<FogGlobalConfig>>(),
  fogHiddenTokens: new Set<Listener<FogHiddenTokensPayload>>(),
  fogSyncRequest: new Set<Listener<{ playerId: string }>>(),
  tokenMoveRequest: new Set<Listener<TokenMoveRequestPayload>>(),
  terrainSync: new Set<Listener<TerrainSyncPayload>>(),
  terrainSyncRequest: new Set<Listener<{ playerId: string }>>(),
  triggerCrossed: new Set<Listener<TriggerCrossedPayload>>(),
};

export async function broadcastSaveRequested(
  payload: SaveRequestPayload
): Promise<void> {
  if (OBR.isAvailable && OBR.isReady) {
    await OBR.broadcast.sendMessage(
      BROADCAST_CHANNELS.SAVE_REQUESTED,
      payload,
      { destination: "ALL" }
    );
  } else {
    localListeners.saveRequested.forEach((fn) => fn(payload));
  }
}

export async function broadcastSaveResolved(
  payload: SaveResolvedPayload
): Promise<void> {
  if (OBR.isAvailable && OBR.isReady) {
    await OBR.broadcast.sendMessage(
      BROADCAST_CHANNELS.SAVE_RESOLVED,
      payload,
      { destination: "ALL" }
    );
  } else {
    localListeners.saveResolved.forEach((fn) => fn(payload));
  }
}

export async function broadcastCombatEvent(
  payload: CombatEvent
): Promise<void> {
  if (OBR.isAvailable && OBR.isReady) {
    await OBR.broadcast.sendMessage(
      BROADCAST_CHANNELS.COMBAT_EVENT,
      payload,
      { destination: "ALL" }
    );
  } else {
    localListeners.combatEvent.forEach((fn) => fn(payload));
  }
}

export async function broadcastCastFlash(
  payload: CastFlashPayload
): Promise<void> {
  if (OBR.isAvailable && OBR.isReady) {
    await OBR.broadcast.sendMessage(
      BROADCAST_CHANNELS.CAST_FLASH,
      payload,
      { destination: "ALL" }
    );
  } else {
    localListeners.castFlash.forEach((fn) => fn(payload));
  }
}

export async function broadcastPlayerSheetAssigned(
  payload: PlayerSheetAssignedPayload
): Promise<void> {
  if (OBR.isAvailable && OBR.isReady) {
    await OBR.broadcast.sendMessage(
      BROADCAST_CHANNELS.PLAYER_SHEET_ASSIGNED,
      payload,
      { destination: "ALL" }
    );
  } else {
    localListeners.playerSheetAssigned.forEach((fn) => fn(payload));
  }
}

export async function broadcastSheetSyncRequest(
  payload: SheetSyncRequestPayload
): Promise<void> {
  if (OBR.isAvailable && OBR.isReady) {
    await OBR.broadcast.sendMessage(
      BROADCAST_CHANNELS.SHEET_SYNC_REQUEST,
      payload,
      { destination: "ALL" }
    );
  } else {
    localListeners.sheetSyncRequest.forEach((fn) => fn(payload));
  }
}

export async function broadcastPcVitalsPatch(
  payload: PcVitalsPatchPayload
): Promise<void> {
  if (OBR.isAvailable && OBR.isReady) {
    await OBR.broadcast.sendMessage(
      BROADCAST_CHANNELS.PC_VITALS_PATCH,
      payload,
      { destination: "ALL" }
    );
  } else {
    localListeners.pcVitalsPatch.forEach((fn) => fn(payload));
  }
}

export async function broadcastBattleSync(
  payload: PlayerBattleSnapshot
): Promise<void> {
  if (OBR.isAvailable && OBR.isReady) {
    await OBR.broadcast.sendMessage(
      BROADCAST_CHANNELS.BATTLE_SYNC,
      payload,
      { destination: "ALL" }
    );
  } else {
    localListeners.battleSync.forEach((fn) => fn(payload));
  }
}

export async function broadcastBattleSyncRequest(
  payload: { playerId: string }
): Promise<void> {
  if (OBR.isAvailable && OBR.isReady) {
    await OBR.broadcast.sendMessage(
      BROADCAST_CHANNELS.BATTLE_SYNC_REQUEST,
      payload,
      { destination: "ALL" }
    );
  } else {
    localListeners.battleSyncRequest.forEach((fn) => fn(payload));
  }
}

export async function broadcastPlayerInitiativeSubmit(
  payload: PlayerInitiativeSubmitPayload
): Promise<void> {
  if (OBR.isAvailable && OBR.isReady) {
    await OBR.broadcast.sendMessage(
      BROADCAST_CHANNELS.PLAYER_INITIATIVE_SUBMIT,
      payload,
      { destination: "ALL" }
    );
  } else {
    localListeners.playerInitiativeSubmit.forEach((fn) => fn(payload));
  }
}

export async function broadcastPlayerEndTurn(
  payload: PlayerEndTurnPayload
): Promise<void> {
  if (OBR.isAvailable && OBR.isReady) {
    await OBR.broadcast.sendMessage(
      BROADCAST_CHANNELS.PLAYER_END_TURN,
      payload,
      { destination: "ALL" }
    );
  } else {
    localListeners.playerEndTurn.forEach((fn) => fn(payload));
  }
}

export async function broadcastConnectorNudge(
  payload: ConnectorNudgePayload
): Promise<void> {
  if (OBR.isAvailable && OBR.isReady) {
    await OBR.broadcast.sendMessage(
      BROADCAST_CHANNELS.CONNECTOR_NUDGE,
      payload,
      { destination: "ALL" }
    );
  } else {
    localListeners.connectorNudge.forEach((fn) => fn(payload));
  }
}

export async function broadcastFogConfig(
  payload: FogGlobalConfig
): Promise<void> {
  if (OBR.isAvailable && OBR.isReady) {
    await OBR.broadcast.sendMessage(
      BROADCAST_CHANNELS.FOG_CONFIG_SYNC,
      payload,
      { destination: "ALL" }
    );
  } else {
    localListeners.fogConfig.forEach((fn) => fn(payload));
  }
}

export async function broadcastFogHiddenTokens(
  payload: FogHiddenTokensPayload
): Promise<void> {
  if (OBR.isAvailable && OBR.isReady) {
    await OBR.broadcast.sendMessage(
      BROADCAST_CHANNELS.FOG_HIDDEN_TOKENS_SYNC,
      payload,
      { destination: "ALL" }
    );
  } else {
    localListeners.fogHiddenTokens.forEach((fn) => fn(payload));
  }
}

export async function broadcastFogSyncRequest(
  payload: { playerId: string }
): Promise<void> {
  if (OBR.isAvailable && OBR.isReady) {
    await OBR.broadcast.sendMessage(
      BROADCAST_CHANNELS.FOG_SYNC_REQUEST,
      payload,
      { destination: "ALL" }
    );
  } else {
    localListeners.fogSyncRequest.forEach((fn) => fn(payload));
  }
}

export async function broadcastTokenMoveRequest(
  payload: TokenMoveRequestPayload
): Promise<void> {
  if (OBR.isAvailable && OBR.isReady) {
    await OBR.broadcast.sendMessage(
      BROADCAST_CHANNELS.TOKEN_MOVE_REQUEST,
      payload,
      { destination: "ALL" }
    );
  } else {
    localListeners.tokenMoveRequest.forEach((fn) => fn(payload));
  }
}

export async function broadcastTerrainSync(
  payload: TerrainSyncPayload
): Promise<void> {
  if (OBR.isAvailable && OBR.isReady) {
    await OBR.broadcast.sendMessage(
      BROADCAST_CHANNELS.TERRAIN_SYNC,
      payload,
      { destination: "ALL" }
    );
  } else {
    localListeners.terrainSync.forEach((fn) => fn(payload));
  }
}

export async function broadcastTerrainSyncRequest(
  payload: { playerId: string }
): Promise<void> {
  if (OBR.isAvailable && OBR.isReady) {
    await OBR.broadcast.sendMessage(
      BROADCAST_CHANNELS.TERRAIN_SYNC_REQUEST,
      payload,
      { destination: "ALL" }
    );
  } else {
    localListeners.terrainSyncRequest.forEach((fn) => fn(payload));
  }
}

export async function broadcastTriggerCrossed(
  payload: TriggerCrossedPayload
): Promise<void> {
  if (OBR.isAvailable && OBR.isReady) {
    await OBR.broadcast.sendMessage(
      BROADCAST_CHANNELS.TRIGGER_CROSSED,
      payload,
      { destination: "ALL" }
    );
  } else {
    localListeners.triggerCrossed.forEach((fn) => fn(payload));
  }
}

export function subscribeSaveRequested(
  handler: Listener<SaveRequestPayload>
): () => void {
  localListeners.saveRequested.add(handler);
  let unsubObr: (() => void) | undefined;

  if (OBR.isAvailable && OBR.isReady) {
    unsubObr = OBR.broadcast.onMessage(
      BROADCAST_CHANNELS.SAVE_REQUESTED,
      (event) => {
        handler(event.data as SaveRequestPayload);
      }
    );
  }

  return () => {
    localListeners.saveRequested.delete(handler);
    unsubObr?.();
  };
}

export function subscribeSaveResolved(
  handler: Listener<SaveResolvedPayload>
): () => void {
  localListeners.saveResolved.add(handler);
  let unsubObr: (() => void) | undefined;

  if (OBR.isAvailable && OBR.isReady) {
    unsubObr = OBR.broadcast.onMessage(
      BROADCAST_CHANNELS.SAVE_RESOLVED,
      (event) => {
        handler(event.data as SaveResolvedPayload);
      }
    );
  }

  return () => {
    localListeners.saveResolved.delete(handler);
    unsubObr?.();
  };
}

export function subscribeCombatEvent(
  handler: Listener<CombatEvent>
): () => void {
  localListeners.combatEvent.add(handler);
  let unsubObr: (() => void) | undefined;

  if (OBR.isAvailable && OBR.isReady) {
    unsubObr = OBR.broadcast.onMessage(
      BROADCAST_CHANNELS.COMBAT_EVENT,
      (event) => {
        handler(event.data as CombatEvent);
      }
    );
  }

  return () => {
    localListeners.combatEvent.delete(handler);
    unsubObr?.();
  };
}

export function subscribeCastFlash(
  handler: Listener<CastFlashPayload>
): () => void {
  localListeners.castFlash.add(handler);
  let unsubObr: (() => void) | undefined;

  if (OBR.isAvailable && OBR.isReady) {
    unsubObr = OBR.broadcast.onMessage(
      BROADCAST_CHANNELS.CAST_FLASH,
      (event) => {
        handler(event.data as CastFlashPayload);
      }
    );
  }

  return () => {
    localListeners.castFlash.delete(handler);
    unsubObr?.();
  };
}

export function subscribePlayerSheetAssigned(
  handler: Listener<PlayerSheetAssignedPayload>
): () => void {
  localListeners.playerSheetAssigned.add(handler);
  let unsubObr: (() => void) | undefined;

  if (OBR.isAvailable && OBR.isReady) {
    unsubObr = OBR.broadcast.onMessage(
      BROADCAST_CHANNELS.PLAYER_SHEET_ASSIGNED,
      (event) => {
        handler(event.data as PlayerSheetAssignedPayload);
      }
    );
  }

  return () => {
    localListeners.playerSheetAssigned.delete(handler);
    unsubObr?.();
  };
}

export function subscribeSheetSyncRequest(
  handler: Listener<SheetSyncRequestPayload>
): () => void {
  localListeners.sheetSyncRequest.add(handler);
  let unsubObr: (() => void) | undefined;

  if (OBR.isAvailable && OBR.isReady) {
    unsubObr = OBR.broadcast.onMessage(
      BROADCAST_CHANNELS.SHEET_SYNC_REQUEST,
      (event) => {
        handler(event.data as SheetSyncRequestPayload);
      }
    );
  }

  return () => {
    localListeners.sheetSyncRequest.delete(handler);
    unsubObr?.();
  };
}

export function subscribePcVitalsPatch(
  handler: Listener<PcVitalsPatchPayload>
): () => void {
  localListeners.pcVitalsPatch.add(handler);
  let unsubObr: (() => void) | undefined;

  if (OBR.isAvailable && OBR.isReady) {
    unsubObr = OBR.broadcast.onMessage(
      BROADCAST_CHANNELS.PC_VITALS_PATCH,
      (event) => {
        handler(event.data as PcVitalsPatchPayload);
      }
    );
  }

  return () => {
    localListeners.pcVitalsPatch.delete(handler);
    unsubObr?.();
  };
}

export function subscribeBattleSync(
  handler: Listener<PlayerBattleSnapshot>
): () => void {
  localListeners.battleSync.add(handler);
  let unsubObr: (() => void) | undefined;

  if (OBR.isAvailable && OBR.isReady) {
    unsubObr = OBR.broadcast.onMessage(
      BROADCAST_CHANNELS.BATTLE_SYNC,
      (event) => {
        handler(event.data as PlayerBattleSnapshot);
      }
    );
  }

  return () => {
    localListeners.battleSync.delete(handler);
    unsubObr?.();
  };
}

export function subscribeBattleSyncRequest(
  handler: Listener<{ playerId: string }>
): () => void {
  localListeners.battleSyncRequest.add(handler);
  let unsubObr: (() => void) | undefined;

  if (OBR.isAvailable && OBR.isReady) {
    unsubObr = OBR.broadcast.onMessage(
      BROADCAST_CHANNELS.BATTLE_SYNC_REQUEST,
      (event) => {
        handler(event.data as { playerId: string });
      }
    );
  }

  return () => {
    localListeners.battleSyncRequest.delete(handler);
    unsubObr?.();
  };
}

export function subscribePlayerInitiativeSubmit(
  handler: Listener<PlayerInitiativeSubmitPayload>
): () => void {
  localListeners.playerInitiativeSubmit.add(handler);
  let unsubObr: (() => void) | undefined;

  if (OBR.isAvailable && OBR.isReady) {
    unsubObr = OBR.broadcast.onMessage(
      BROADCAST_CHANNELS.PLAYER_INITIATIVE_SUBMIT,
      (event) => {
        handler(event.data as PlayerInitiativeSubmitPayload);
      }
    );
  }

  return () => {
    localListeners.playerInitiativeSubmit.delete(handler);
    unsubObr?.();
  };
}

export function subscribePlayerEndTurn(
  handler: Listener<PlayerEndTurnPayload>
): () => void {
  localListeners.playerEndTurn.add(handler);
  let unsubObr: (() => void) | undefined;

  if (OBR.isAvailable && OBR.isReady) {
    unsubObr = OBR.broadcast.onMessage(
      BROADCAST_CHANNELS.PLAYER_END_TURN,
      (event) => {
        handler(event.data as PlayerEndTurnPayload);
      }
    );
  }

  return () => {
    localListeners.playerEndTurn.delete(handler);
    unsubObr?.();
  };
}

export function subscribeConnectorNudge(
  handler: Listener<ConnectorNudgePayload>
): () => void {
  localListeners.connectorNudge.add(handler);
  let unsubObr: (() => void) | undefined;

  if (OBR.isAvailable && OBR.isReady) {
    unsubObr = OBR.broadcast.onMessage(
      BROADCAST_CHANNELS.CONNECTOR_NUDGE,
      (event) => {
        handler(event.data as ConnectorNudgePayload);
      }
    );
  }

  return () => {
    localListeners.connectorNudge.delete(handler);
    unsubObr?.();
  };
}

export function subscribeFogConfig(
  handler: Listener<FogGlobalConfig>
): () => void {
  localListeners.fogConfig.add(handler);
  let unsubObr: (() => void) | undefined;

  if (OBR.isAvailable && OBR.isReady) {
    unsubObr = OBR.broadcast.onMessage(
      BROADCAST_CHANNELS.FOG_CONFIG_SYNC,
      (event) => {
        handler(event.data as FogGlobalConfig);
      }
    );
  }

  return () => {
    localListeners.fogConfig.delete(handler);
    unsubObr?.();
  };
}

export function subscribeFogHiddenTokens(
  handler: Listener<FogHiddenTokensPayload>
): () => void {
  localListeners.fogHiddenTokens.add(handler);
  let unsubObr: (() => void) | undefined;

  if (OBR.isAvailable && OBR.isReady) {
    unsubObr = OBR.broadcast.onMessage(
      BROADCAST_CHANNELS.FOG_HIDDEN_TOKENS_SYNC,
      (event) => {
        handler(event.data as FogHiddenTokensPayload);
      }
    );
  }

  return () => {
    localListeners.fogHiddenTokens.delete(handler);
    unsubObr?.();
  };
}

export function subscribeFogSyncRequest(
  handler: Listener<{ playerId: string }>
): () => void {
  localListeners.fogSyncRequest.add(handler);
  let unsubObr: (() => void) | undefined;

  if (OBR.isAvailable && OBR.isReady) {
    unsubObr = OBR.broadcast.onMessage(
      BROADCAST_CHANNELS.FOG_SYNC_REQUEST,
      (event) => {
        handler(event.data as { playerId: string });
      }
    );
  }

  return () => {
    localListeners.fogSyncRequest.delete(handler);
    unsubObr?.();
  };
}

export function subscribeTokenMoveRequest(
  handler: Listener<TokenMoveRequestPayload>
): () => void {
  localListeners.tokenMoveRequest.add(handler);
  let unsubObr: (() => void) | undefined;

  if (OBR.isAvailable && OBR.isReady) {
    unsubObr = OBR.broadcast.onMessage(
      BROADCAST_CHANNELS.TOKEN_MOVE_REQUEST,
      (event) => {
        handler(event.data as TokenMoveRequestPayload);
      }
    );
  }

  return () => {
    localListeners.tokenMoveRequest.delete(handler);
    unsubObr?.();
  };
}

export function subscribeTerrainSync(
  handler: Listener<TerrainSyncPayload>
): () => void {
  localListeners.terrainSync.add(handler);
  let unsubObr: (() => void) | undefined;

  if (OBR.isAvailable && OBR.isReady) {
    unsubObr = OBR.broadcast.onMessage(
      BROADCAST_CHANNELS.TERRAIN_SYNC,
      (event) => {
        handler(event.data as TerrainSyncPayload);
      }
    );
  }

  return () => {
    localListeners.terrainSync.delete(handler);
    unsubObr?.();
  };
}

export function subscribeTerrainSyncRequest(
  handler: Listener<{ playerId: string }>
): () => void {
  localListeners.terrainSyncRequest.add(handler);
  let unsubObr: (() => void) | undefined;

  if (OBR.isAvailable && OBR.isReady) {
    unsubObr = OBR.broadcast.onMessage(
      BROADCAST_CHANNELS.TERRAIN_SYNC_REQUEST,
      (event) => {
        handler(event.data as { playerId: string });
      }
    );
  }

  return () => {
    localListeners.terrainSyncRequest.delete(handler);
    unsubObr?.();
  };
}

export function subscribeTriggerCrossed(
  handler: Listener<TriggerCrossedPayload>
): () => void {
  localListeners.triggerCrossed.add(handler);
  let unsubObr: (() => void) | undefined;

  if (OBR.isAvailable && OBR.isReady) {
    unsubObr = OBR.broadcast.onMessage(
      BROADCAST_CHANNELS.TRIGGER_CROSSED,
      (event) => {
        handler(event.data as TriggerCrossedPayload);
      }
    );
  }

  return () => {
    localListeners.triggerCrossed.delete(handler);
    unsubObr?.();
  };
}

import { useCallback, useEffect, useRef, useState } from "react";
import type { BattlePhase, TokenRef } from "../../core/types";
import {
  broadcastTerrainSync,
  broadcastTerrainSyncRequest,
  subscribeTerrainSync,
  subscribeTerrainSyncRequest,
  subscribeTriggerCrossed,
} from "../obr/broadcast";
import {
  loadTerrainZones,
  loadTokenAltitudes,
  saveTerrainZones,
  saveTokenAltitudes,
  startTerrainPaintTool,
  syncTerrainOverlays,
} from "./terrainOverlays";
import type {
  TerrainZone,
  TerrainZoneKind,
  TokenAltitudeState,
  TriggerCrossedPayload,
} from "./types";

const TERRAIN_LOCAL_CHANNEL = "pf2e-flow-terrain-local";

function postTerrainLocalSync(payload: {
  type: "TERRAIN_UPDATED";
  zones: TerrainZone[];
  altitudes: Record<string, TokenAltitudeState>;
  battlePhase: BattlePhase;
}): void {
  try {
    if (typeof BroadcastChannel !== "undefined") {
      const bc = new BroadcastChannel(TERRAIN_LOCAL_CHANNEL);
      bc.postMessage(payload);
      bc.close();
    }
  } catch {
    // Ignore restricted BroadcastChannel environments
  }
}

export interface UseTerrainMovementReturn {
  zones: TerrainZone[];
  altitudes: Record<string, TokenAltitudeState>;
  pendingTriggers: TriggerCrossedPayload[];
  isPainting: boolean;
  startPaintZone: (draft: {
    kind: TerrainZoneKind;
    name: string;
    elevationFt: number;
    dc?: number;
    hidden?: boolean;
    linkedEncounterId?: string;
    triggerNote?: string;
    pauseAndAskGm?: boolean;
  }) => Promise<void>;
  stopPainting: () => void;
  addZone: (zone: TerrainZone) => void;
  updateZone: (zoneId: string, patch: Partial<TerrainZone>) => void;
  deleteZone: (zoneId: string) => void;
  clearAllZones: () => void;
  setTokenElevation: (
    tokenId: string,
    elevationFt: number,
    opts?: { usedFlyAction?: boolean }
  ) => void;
  markFlyActionUsed: (tokenId: string, used: boolean) => void;
  dismissTriggerAlert: (triggerId: string) => void;
}

export function useTerrainMovement(params: {
  isGm: boolean;
  isObrReady: boolean;
  playerId: string;
  roomId: string;
  battlePhase: BattlePhase;
  tokens: TokenRef[];
}): UseTerrainMovementReturn {
  const { isGm, isObrReady, playerId, roomId, battlePhase, tokens } = params;

  const [zones, setZones] = useState<TerrainZone[]>(() =>
    loadTerrainZones(roomId)
  );
  const [altitudes, setAltitudes] = useState<Record<string, TokenAltitudeState>>(
    () => loadTokenAltitudes(roomId)
  );
  const [pendingTriggers, setPendingTriggers] = useState<
    TriggerCrossedPayload[]
  >([]);
  const [isPainting, setIsPainting] = useState(false);

  const zonesRef = useRef(zones);
  zonesRef.current = zones;
  const altitudesRef = useRef(altitudes);
  altitudesRef.current = altitudes;
  const battlePhaseRef = useRef(battlePhase);
  battlePhaseRef.current = battlePhase;
  const paintCleanupRef = useRef<(() => void) | null>(null);

  // Reload per-room zones & altitudes if roomId resolves asynchronously
  useEffect(() => {
    setZones(loadTerrainZones(roomId));
    setAltitudes(loadTokenAltitudes(roomId));
  }, [roomId]);

  const persistAndBroadcast = useCallback(
    (
      nextZones: TerrainZone[],
      nextAltitudes: Record<string, TokenAltitudeState>,
      nextPhase: BattlePhase = battlePhaseRef.current
    ) => {
      saveTerrainZones(roomId, nextZones);
      saveTokenAltitudes(roomId, nextAltitudes);
      postTerrainLocalSync({
        type: "TERRAIN_UPDATED",
        zones: nextZones,
        altitudes: nextAltitudes,
        battlePhase: nextPhase,
      });
      if (isGm) {
        void broadcastTerrainSync({
          zones: nextZones,
          altitudes: nextAltitudes,
          battlePhase: nextPhase,
          updatedAt: Date.now(),
        });
      }
    },
    [roomId, isGm]
  );

  // Sync battlePhase changes to background runtime & players automatically
  useEffect(() => {
    if (!isObrReady) return;
    postTerrainLocalSync({
      type: "TERRAIN_UPDATED",
      zones: zonesRef.current,
      altitudes: altitudesRef.current,
      battlePhase,
    });
    if (isGm) {
      void broadcastTerrainSync({
        zones: zonesRef.current,
        altitudes: altitudesRef.current,
        battlePhase,
        updatedAt: Date.now(),
      });
    }
  }, [isObrReady, isGm, battlePhase]);

  // Render local map overlays (zones + live 3D token altitude badges)
  useEffect(() => {
    if (!isObrReady) return;
    syncTerrainOverlays({
      isGm,
      zones,
      altitudes,
      tokens,
    });
  }, [isObrReady, isGm, zones, altitudes, tokens]);

  // Subscribe to OBR terrain sync & trigger alerts
  useEffect(() => {
    if (!isObrReady) return;

    const unsubSync = subscribeTerrainSync((payload) => {
      if (isGm) return;
      const nextZones = payload.zones ?? [];
      const nextAlt = payload.altitudes ?? {};
      setZones(nextZones);
      setAltitudes(nextAlt);
      saveTerrainZones(roomId, nextZones);
      saveTokenAltitudes(roomId, nextAlt);
      postTerrainLocalSync({
        type: "TERRAIN_UPDATED",
        zones: nextZones,
        altitudes: nextAlt,
        battlePhase: payload.battlePhase ?? "free_roam",
      });
    });

    const unsubReq = subscribeTerrainSyncRequest(() => {
      if (!isGm) return;
      void broadcastTerrainSync({
        zones: zonesRef.current,
        altitudes: altitudesRef.current,
        battlePhase: battlePhaseRef.current,
        updatedAt: Date.now(),
      });
    });

    const unsubTrig = subscribeTriggerCrossed((alert) => {
      if (!isGm) return;
      setPendingTriggers((prev) =>
        prev.some((p) => p.id === alert.id) ? prev : [alert, ...prev]
      );
    });

    if (!isGm) {
      void broadcastTerrainSyncRequest({ playerId });
    }

    return () => {
      unsubSync();
      unsubReq();
      unsubTrig();
    };
  }, [isObrReady, isGm, playerId, roomId]);

  const addZone = useCallback(
    (zone: TerrainZone) => {
      const next = [...zonesRef.current, zone];
      setZones(next);
      persistAndBroadcast(next, altitudesRef.current);
    },
    [persistAndBroadcast]
  );

  const updateZone = useCallback(
    (zoneId: string, patch: Partial<TerrainZone>) => {
      const next = zonesRef.current.map((z) =>
        z.id === zoneId ? { ...z, ...patch } : z
      );
      setZones(next);
      persistAndBroadcast(next, altitudesRef.current);
    },
    [persistAndBroadcast]
  );

  const deleteZone = useCallback(
    (zoneId: string) => {
      const next = zonesRef.current.filter((z) => z.id !== zoneId);
      setZones(next);
      persistAndBroadcast(next, altitudesRef.current);
    },
    [persistAndBroadcast]
  );

  const clearAllZones = useCallback(() => {
    setZones([]);
    persistAndBroadcast([], altitudesRef.current);
  }, [persistAndBroadcast]);

  const setTokenElevation = useCallback(
    (
      tokenId: string,
      elevationFt: number,
      opts?: { usedFlyAction?: boolean }
    ) => {
      const rounded = Math.round(elevationFt / 5) * 5;
      const prev = altitudesRef.current[tokenId];
      const nextAlt: Record<string, TokenAltitudeState> = {
        ...altitudesRef.current,
        [tokenId]: {
          tokenId,
          elevationFt: rounded,
          usedFlyActionThisTurn:
            opts?.usedFlyAction !== undefined
              ? opts.usedFlyAction
              : prev?.usedFlyActionThisTurn,
          updatedAt: Date.now(),
        },
      };
      setAltitudes(nextAlt);
      persistAndBroadcast(zonesRef.current, nextAlt);
    },
    [persistAndBroadcast]
  );

  const markFlyActionUsed = useCallback(
    (tokenId: string, used: boolean) => {
      const prev = altitudesRef.current[tokenId];
      const nextAlt: Record<string, TokenAltitudeState> = {
        ...altitudesRef.current,
        [tokenId]: {
          tokenId,
          elevationFt: prev?.elevationFt ?? 0,
          usedFlyActionThisTurn: used,
          updatedAt: Date.now(),
        },
      };
      setAltitudes(nextAlt);
      persistAndBroadcast(zonesRef.current, nextAlt);
    },
    [persistAndBroadcast]
  );

  const stopPainting = useCallback(() => {
    paintCleanupRef.current?.();
    paintCleanupRef.current = null;
    setIsPainting(false);
  }, []);

  const startPaintZone = useCallback(
    async (draft: {
      kind: TerrainZoneKind;
      name: string;
      elevationFt: number;
      dc?: number;
      hidden?: boolean;
      linkedEncounterId?: string;
      triggerNote?: string;
      pauseAndAskGm?: boolean;
    }) => {
      stopPainting();
      setIsPainting(true);
      paintCleanupRef.current = await startTerrainPaintTool({
        draft,
        onCreated: (zone) => {
          addZone(zone);
        },
        onDeactivated: () => setIsPainting(false),
      });
    },
    [stopPainting, addZone]
  );

  const dismissTriggerAlert = useCallback((triggerId: string) => {
    setPendingTriggers((prev) => prev.filter((t) => t.id !== triggerId));
  }, []);

  return {
    zones,
    altitudes,
    pendingTriggers,
    isPainting,
    startPaintZone,
    stopPainting,
    addZone,
    updateZone,
    deleteZone,
    clearAllZones,
    setTokenElevation,
    markFlyActionUsed,
    dismissTriggerAlert,
  };
}

import { useCallback, useEffect, useRef, useState } from "react";
import OBR, { isImage } from "@owlbear-rodeo/sdk";
import type {
  ActiveBattleState,
  CharacterSheet,
} from "../../core/types";
import {
  broadcastFogConfig,
  broadcastFogHiddenTokens,
  broadcastFogSyncRequest,
  subscribeFogConfig,
  subscribeFogHiddenTokens,
  subscribeFogSyncRequest,
} from "../obr/broadcast";
import {
  applyGmEnemyTokenVisibilityForFog,
  clearExploredCells,
  clearLocalFogAndVision,
  collectGmHiddenTokensForBroadcast,
  deleteAllManagedWalls,
  loadSavedFogConfig,
  readSceneWallsAndDoors,
  rotateTokenFacing,
  saveFogConfigLocal,
  scheduleLocalFogRender,
  startWallDrawTool,
  syncObrSceneFogFill,
  toggleDoorBlocking,
} from "./fogEngine";
import {
  DEFAULT_FOG_CONFIG,
  type FogDoorInfo,
  type FogGlobalConfig,
  type FogHiddenTokenInfo,
  type FogViewer,
  type FogVisionMode,
  type TokenVisionOverride,
} from "./types";
import { inferPf2eVisionRangeFt } from "./visibilityMath";

export interface UseFogOfWarReturn {
  config: FogGlobalConfig;
  doors: FogDoorInfo[];
  wallCount: number;
  drawingMode: "none" | "wall" | "door";
  updateConfig: (patch: Partial<FogGlobalConfig>) => void;
  setMode: (mode: FogVisionMode) => void;
  setTokenOverride: (tokenId: string, patch: Partial<TokenVisionOverride>) => void;
  resetExploredForAll: () => void;
  enforceHiddenEnemiesNow: () => Promise<number>;
  startDrawWall: () => Promise<void>;
  startDrawDoor: () => Promise<void>;
  stopDrawing: () => void;
  toggleDoor: (doorId: string, blocking: boolean) => Promise<void>;
  clearManagedWalls: () => Promise<number>;
  rotateMyFacing: (opts: { deltaDeg?: number; absoluteDeg?: number }) => Promise<void>;
}

export function useFogOfWar(params: {
  isGm: boolean;
  isObrReady: boolean;
  playerId: string;
  roomId: string;
  characters: CharacterSheet[];
  playerOwnedSheets: CharacterSheet[];
  activeBattle: ActiveBattleState | null;
}): UseFogOfWarReturn {
  const {
    isGm,
    isObrReady,
    playerId,
    roomId,
    characters,
    playerOwnedSheets,
    activeBattle,
  } = params;

  const [config, setConfig] = useState<FogGlobalConfig>(() => {
    const saved = loadSavedFogConfig();
    return saved ? { ...DEFAULT_FOG_CONFIG, ...saved } : { ...DEFAULT_FOG_CONFIG };
  });
  const [hiddenTokens, setHiddenTokens] = useState<FogHiddenTokenInfo[]>([]);
  const [doors, setDoors] = useState<FogDoorInfo[]>([]);
  const [wallCount, setWallCount] = useState<number>(0);
  const [drawingMode, setDrawingMode] = useState<"none" | "wall" | "door">("none");

  const configRef = useRef(config);
  configRef.current = config;
  const hiddenTokensRef = useRef(hiddenTokens);
  hiddenTokensRef.current = hiddenTokens;
  const drawCleanupRef = useRef<(() => void) | null>(null);
  const lastResetNonceRef = useRef<number>(config.exploredResetNonce);

  const exploredScopeKey = `${roomId || "standalone"}_${playerId || "player"}`;

  // Keep partyTokenIds updated on GM side automatically from linked PC sheets
  const partyTokenIds = characters
    .map((c) => c.linkedTokenId)
    .filter((id): id is string => Boolean(id));
  const partyTokenSig = partyTokenIds.join(",");

  const stealthedTokenIds = (activeBattle?.combatants ?? [])
    .filter((c) => c.side === "npc" && c.isHiddenFromPlayers && c.linkedTokenId)
    .map((c) => c.linkedTokenId as string);
  const stealthedSig = stealthedTokenIds.join(",");

  // Helper to broadcast current hidden enemy positions from GM -> Players
  const pushGmHiddenTokensSnapshot = useCallback(async () => {
    if (!isGm || !isObrReady) return;
    const cfg = configRef.current;
    if (cfg.mode === "off") return;
    const partySet = new Set([
      ...cfg.partyTokenIds,
      ...partyTokenSig.split(",").filter(Boolean),
    ]);
    const stealthSet = new Set(stealthedSig.split(",").filter(Boolean));
    const list = await collectGmHiddenTokensForBroadcast({
      partyTokenIds: partySet,
      stealthedTokenIds: stealthSet,
    });
    setHiddenTokens(list);
    await broadcastFogHiddenTokens({ tokens: list, updatedAt: Date.now() });
  }, [isGm, isObrReady, partyTokenSig, stealthedSig]);

  // Core refresh: reads current scene items + walls and updates local fog/vision render
  const recomputeVisionNow = useCallback(async () => {
    if (!isObrReady || !OBR.isAvailable || !OBR.isReady) return;
    const ready = await OBR.scene.isReady();
    if (!ready) return;

    const { segments, doors: nextDoors, wallCount: nextWallCount } =
      await readSceneWallsAndDoors();
    setDoors(nextDoors);
    setWallCount(nextWallCount);

    const cfg = configRef.current;
    if (isGm) {
      // GM sees unobstructed scene + broadcasts hidden enemy snapshots when active
      await clearLocalFogAndVision();
      if (cfg.mode !== "off" && cfg.hideOutOfSightTokens) {
        await pushGmHiddenTokensSnapshot();
      }
      return;
    }

    if (cfg.mode === "off" || cfg.mode === "reveal_all") {
      await clearLocalFogAndVision();
      return;
    }

    const dpi = await OBR.scene.grid.getDpi();
    const sceneChars = await OBR.scene.items.getItems(
      (item) => item.layer === "CHARACTER" && isImage(item) && !item.attachedTo
    );

    const ownedTokenIds = new Set(
      playerOwnedSheets
        .map((s) => s.linkedTokenId)
        .filter((id): id is string => Boolean(id))
    );
    const sharedTokenIds = new Set([
      ...cfg.partyTokenIds,
      ...ownedTokenIds,
    ]);

    const viewerTokenIds =
      cfg.mode === "directional_shared" ? sharedTokenIds : ownedTokenIds;

    const sheetByToken = new Map<string, CharacterSheet>();
    for (const s of [...characters, ...playerOwnedSheets]) {
      if (s.linkedTokenId) sheetByToken.set(s.linkedTokenId, s);
    }

    const viewers: FogViewer[] = [];
    for (const item of sceneChars) {
      if (!viewerTokenIds.has(item.id)) continue;
      const override = cfg.tokenOverrides[item.id];
      if (override?.enabled === false) continue;

      const sheet = sheetByToken.get(item.id);
      const rangeFt =
        override?.rangeFt ??
        inferPf2eVisionRangeFt(sheet, cfg.defaultRangeFt);
      const coneAngleDeg =
        override?.coneAngleDeg ?? cfg.defaultConeAngleDeg;
      const facingOffsetDeg =
        override?.facingOffsetDeg ?? cfg.defaultFacingOffsetDeg;

      viewers.push({
        tokenId: item.id,
        position: { x: item.position.x, y: item.position.y },
        facingDeg: item.rotation + facingOffsetDeg,
        coneAngleDeg,
        rangePx: Math.max(dpi, (rangeFt / 5) * dpi),
      });
    }

    scheduleLocalFogRender({
      isGm: false,
      config: cfg,
      viewers,
      walls: segments,
      hiddenTokens: hiddenTokensRef.current,
      exploredScopeKey,
    });
  }, [
    isObrReady,
    isGm,
    characters,
    playerOwnedSheets,
    exploredScopeKey,
    pushGmHiddenTokensSnapshot,
  ]);

  const recomputeRef = useRef(recomputeVisionNow);
  recomputeRef.current = recomputeVisionNow;

  // Subscribe to OBR scene item changes (debounced ~60ms for silky 60fps updates)
  useEffect(() => {
    if (!isObrReady || !OBR.isAvailable || !OBR.isReady) return;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const trigger = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        void recomputeRef.current();
      }, 65);
    };

    trigger();
    const unsubItems = OBR.scene.items.onChange(trigger);
    const unsubSceneReady = OBR.scene.onReadyChange((ready) => {
      if (ready) trigger();
    });

    return () => {
      if (timer) clearTimeout(timer);
      unsubItems();
      unsubSceneReady();
    };
  }, [isObrReady]);

  // Re-render whenever config, hiddenTokens, or owned sheets change
  useEffect(() => {
    if (config.exploredResetNonce !== lastResetNonceRef.current) {
      lastResetNonceRef.current = config.exploredResetNonce;
      clearExploredCells(exploredScopeKey);
    }
    void recomputeRef.current();
  }, [config, hiddenTokens, playerOwnedSheets, exploredScopeKey]);

  // Broadcast subscriptions (GM <-> Players)
  useEffect(() => {
    if (!isObrReady) return;

    const unsubCfg = subscribeFogConfig((incoming) => {
      if (isGm) return;
      setConfig(incoming);
    });

    const unsubHidden = subscribeFogHiddenTokens((payload) => {
      if (isGm) return;
      setHiddenTokens(payload.tokens ?? []);
    });

    const unsubReq = subscribeFogSyncRequest(() => {
      if (!isGm) return;
      const latest: FogGlobalConfig = {
        ...configRef.current,
        partyTokenIds: partyTokenSig.split(",").filter(Boolean),
      };
      void broadcastFogConfig(latest);
      void pushGmHiddenTokensSnapshot();
    });

    if (!isGm) {
      void broadcastFogSyncRequest({ playerId });
    }

    return () => {
      unsubCfg();
      unsubHidden();
      unsubReq();
    };
  }, [isObrReady, isGm, playerId, partyTokenSig, pushGmHiddenTokensSnapshot]);

  const updateConfig = useCallback(
    (patch: Partial<FogGlobalConfig>) => {
      if (!isGm) return;
      setConfig((prev) => {
        const next: FogGlobalConfig = {
          ...prev,
          ...patch,
          partyTokenIds: partyTokenSig.split(",").filter(Boolean),
          updatedAt: Date.now(),
        };
        saveFogConfigLocal(next);
        void broadcastFogConfig(next);
        if (patch.mode !== undefined) {
          void syncObrSceneFogFill(patch.mode);
        }
        return next;
      });
    },
    [isGm, partyTokenSig]
  );

  const setMode = useCallback(
    (mode: FogVisionMode) => {
      if (!isGm) return;
      updateConfig({ mode });
      const partySet = new Set(partyTokenSig.split(",").filter(Boolean));
      const stealthSet = new Set(stealthedSig.split(",").filter(Boolean));
      if (mode === "reveal_all" || mode === "off") {
        void applyGmEnemyTokenVisibilityForFog({
          partyTokenIds: partySet,
          stealthedTokenIds: stealthSet,
          hideUnseen: false,
        });
      } else if (configRef.current.hideOutOfSightTokens) {
        void applyGmEnemyTokenVisibilityForFog({
          partyTokenIds: partySet,
          stealthedTokenIds: stealthSet,
          hideUnseen: true,
        }).then(() => pushGmHiddenTokensSnapshot());
      }
    },
    [isGm, updateConfig, partyTokenSig, stealthedSig, pushGmHiddenTokensSnapshot]
  );

  const setTokenOverride = useCallback(
    (tokenId: string, patch: Partial<TokenVisionOverride>) => {
      if (!isGm) return;
      const existing = configRef.current.tokenOverrides[tokenId] ?? { tokenId };
      updateConfig({
        tokenOverrides: {
          ...configRef.current.tokenOverrides,
          [tokenId]: { ...existing, ...patch, tokenId },
        },
      });
    },
    [isGm, updateConfig]
  );

  const resetExploredForAll = useCallback(() => {
    if (!isGm) return;
    clearExploredCells(exploredScopeKey);
    updateConfig({
      exploredResetNonce: configRef.current.exploredResetNonce + 1,
    });
  }, [isGm, exploredScopeKey, updateConfig]);

  const enforceHiddenEnemiesNow = useCallback(async () => {
    if (!isGm) return 0;
    const partySet = new Set(partyTokenSig.split(",").filter(Boolean));
    const stealthSet = new Set(stealthedSig.split(",").filter(Boolean));
    const changed = await applyGmEnemyTokenVisibilityForFog({
      partyTokenIds: partySet,
      stealthedTokenIds: stealthSet,
      hideUnseen: configRef.current.hideOutOfSightTokens,
    });
    await pushGmHiddenTokensSnapshot();
    return changed;
  }, [isGm, partyTokenSig, stealthedSig, pushGmHiddenTokensSnapshot]);

  const stopDrawing = useCallback(() => {
    drawCleanupRef.current?.();
    drawCleanupRef.current = null;
    setDrawingMode("none");
  }, []);

  const startDrawWall = useCallback(async () => {
    stopDrawing();
    setDrawingMode("wall");
    drawCleanupRef.current = await startWallDrawTool({
      isDoor: false,
      onCommitted: () => {
        void recomputeRef.current();
      },
      onDeactivated: () => setDrawingMode("none"),
    });
  }, [stopDrawing]);

  const startDrawDoor = useCallback(async () => {
    stopDrawing();
    setDrawingMode("door");
    drawCleanupRef.current = await startWallDrawTool({
      isDoor: true,
      doorIndex: doors.length + 1,
      onCommitted: () => {
        void recomputeRef.current();
      },
      onDeactivated: () => setDrawingMode("none"),
    });
  }, [stopDrawing, doors.length]);

  const toggleDoor = useCallback(async (doorId: string, blocking: boolean) => {
    await toggleDoorBlocking(doorId, blocking);
    await recomputeRef.current();
  }, []);

  const clearManagedWalls = useCallback(async () => {
    const count = await deleteAllManagedWalls();
    await recomputeRef.current();
    return count;
  }, []);

  const rotateMyFacing = useCallback(
    async (opts: { deltaDeg?: number; absoluteDeg?: number }) => {
      const targetTokenId = playerOwnedSheets.find((s) => s.linkedTokenId)
        ?.linkedTokenId;
      if (!targetTokenId) return;
      await rotateTokenFacing(targetTokenId, opts);
      await recomputeRef.current();
    },
    [playerOwnedSheets]
  );

  return {
    config,
    doors,
    wallCount,
    drawingMode,
    updateConfig,
    setMode,
    setTokenOverride,
    resetExploredForAll,
    enforceHiddenEnemiesNow,
    startDrawWall,
    startDrawDoor,
    stopDrawing,
    toggleDoor,
    clearManagedWalls,
    rotateMyFacing,
  };
}

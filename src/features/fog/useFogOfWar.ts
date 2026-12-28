import { useCallback, useEffect, useRef, useState } from "react";
import OBR, { isImage } from "@owlbear-rodeo/sdk";
import type { ActiveBattleState, CharacterSheet } from "../../core/types";
import {
  broadcastFogConfig,
  broadcastFogHiddenTokens,
  broadcastFogSyncRequest,
  subscribeFogConfig,
  subscribeFogHiddenTokens,
  subscribeFogSyncRequest,
} from "../obr/broadcast";
import {
  activateClickToMoveMode,
  syncGmTokenMovementLocks,
} from "./clickToMoveTool";
import {
  applyGmEnemyTokenVisibilityForFog,
  clearExploredCells,
  clearLocalFogAndVision,
  collectGmHiddenTokensForBroadcast,
  deleteAllManagedWalls,
  ensureSharedSceneFogClearForGm,
  loadSavedFogConfig,
  readSceneWallsAndDoors,
  rotateTokenFacing,
  saveFogConfigLocal,
  startWallDrawTool,
  toggleDoorBlocking,
} from "./fogEngine";
import {
  DEFAULT_FOG_CONFIG,
  DEFAULT_WEAK_SENSES,
  type FogDoorInfo,
  type FogGlobalConfig,
  type FogHiddenTokenInfo,
  type FogVisionMode,
  type TokenVisionOverride,
  type WeakSenseEntry,
  type WeakSenseKind,
} from "./types";
import { resolvePlayerViewerTokenIds } from "./visibilityMath";

const LOCAL_SYNC_CHANNEL = "pf2e-flow-fog-local";
const PLAYER_FALLBACK_TOKEN_LS_PREFIX = "pf2e_flow_fog_player_token_v1_";

function postLocalFogSync(msg: { type: string; config?: FogGlobalConfig }): void {
  try {
    if (typeof BroadcastChannel !== "undefined") {
      const bc = new BroadcastChannel(LOCAL_SYNC_CHANNEL);
      bc.postMessage(msg);
      bc.close();
    }
  } catch {
    // Ignore restricted BroadcastChannel environments
  }
}

export interface UseFogOfWarReturn {
  config: FogGlobalConfig;
  doors: FogDoorInfo[];
  wallCount: number;
  drawingMode: "none" | "wall" | "door";
  activeViewerTokenIds: string[];
  playerFallbackTokenId: string;
  setPlayerFallbackTokenId: (tokenId: string) => void;
  updateConfig: (patch: Partial<FogGlobalConfig>) => void;
  setMode: (mode: FogVisionMode) => void;
  setLockTokenMovement: (locked: boolean) => Promise<number>;
  activateClickToMove: () => Promise<void>;
  setDefaultWeakSense: (
    kind: WeakSenseKind,
    patch: Partial<WeakSenseEntry>
  ) => void;
  setTokenOverride: (tokenId: string, patch: Partial<TokenVisionOverride>) => void;
  removeTokenOverride: (tokenId: string) => void;
  setTokenWeakSense: (
    tokenId: string,
    kind: WeakSenseKind,
    patch: Partial<WeakSenseEntry>
  ) => void;
  resetExploredForAll: () => void;
  enforceHiddenEnemiesNow: () => Promise<number>;
  startDrawWall: (opts?: { heightFt?: number | null }) => Promise<void>;
  startDrawDoor: (opts?: { heightFt?: number | null }) => Promise<void>;
  stopDrawing: () => void;
  toggleDoor: (doorId: string, blocking: boolean) => Promise<void>;
  clearManagedWalls: () => Promise<number>;
  rotateMyFacing: (opts: {
    tokenId?: string;
    deltaDeg?: number;
    absoluteDeg?: number;
  }) => Promise<void>;
}

function hydrateFogConfig(saved: FogGlobalConfig | null): FogGlobalConfig {
  if (!saved) return { ...DEFAULT_FOG_CONFIG };
  return {
    ...DEFAULT_FOG_CONFIG,
    ...saved,
    defaultWeakSenses:
      Array.isArray(saved.defaultWeakSenses) && saved.defaultWeakSenses.length > 0
        ? saved.defaultWeakSenses
        : DEFAULT_WEAK_SENSES.map((s) => ({ ...s })),
    tokenOverrides: saved.tokenOverrides ?? {},
    partyTokenIds: Array.isArray(saved.partyTokenIds) ? saved.partyTokenIds : [],
  };
}

export function useFogOfWar(params: {
  isGm: boolean;
  isObrReady: boolean;
  playerId: string;
  playerName: string;
  roomId: string;
  characters: CharacterSheet[];
  playerOwnedSheets: CharacterSheet[];
  activeBattle: ActiveBattleState | null;
}): UseFogOfWarReturn {
  const {
    isGm,
    isObrReady,
    playerId,
    playerName,
    roomId,
    characters,
    playerOwnedSheets,
    activeBattle,
  } = params;

  const [config, setConfig] = useState<FogGlobalConfig>(() =>
    hydrateFogConfig(loadSavedFogConfig())
  );
  const [hiddenTokens, setHiddenTokens] = useState<FogHiddenTokenInfo[]>([]);
  const [doors, setDoors] = useState<FogDoorInfo[]>([]);
  const [wallCount, setWallCount] = useState<number>(0);
  const [drawingMode, setDrawingMode] = useState<"none" | "wall" | "door">("none");
  const [activeViewerTokenIds, setActiveViewerTokenIds] = useState<string[]>([]);
  const fallbackLsKey = `${PLAYER_FALLBACK_TOKEN_LS_PREFIX}${roomId || "standalone"}`;
  const [playerFallbackTokenId, setPlayerFallbackTokenIdState] = useState<string>(() => {
    try {
      return localStorage.getItem(fallbackLsKey) ?? "";
    } catch {
      return "";
    }
  });

  const setPlayerFallbackTokenId = useCallback(
    (tokenId: string) => {
      setPlayerFallbackTokenIdState(tokenId);
      try {
        if (tokenId) {
          localStorage.setItem(fallbackLsKey, tokenId);
        } else {
          localStorage.removeItem(fallbackLsKey);
        }
      } catch {
        // Ignore storage errors
      }
      postLocalFogSync({ type: "FALLBACK_UPDATED" });
    },
    [fallbackLsKey]
  );

  const configRef = useRef(config);
  configRef.current = config;
  const hiddenTokensRef = useRef(hiddenTokens);
  hiddenTokensRef.current = hiddenTokens;
  const drawCleanupRef = useRef<(() => void) | null>(null);
  const lastResetNonceRef = useRef<number>(config.exploredResetNonce);

  const exploredScopeKey = `${roomId || "standalone"}_${playerId || "player"}`;

  // Include both linked PC sheets AND any custom viewer tokens configured by the GM
  const linkedPcIds = characters
    .map((c) => c.linkedTokenId)
    .filter((id): id is string => Boolean(id));
  const configuredTokenIds = Object.keys(config.tokenOverrides);
  const partyTokenIds = Array.from(new Set([...linkedPcIds, ...configuredTokenIds]));
  const partyTokenSig = partyTokenIds.join(",");

  const stealthedTokenIds = (activeBattle?.combatants ?? [])
    .filter((c) => c.side === "npc" && c.isHiddenFromPlayers && c.linkedTokenId)
    .map((c) => c.linkedTokenId as string);
  const stealthedSig = stealthedTokenIds.join(",");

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

  const recomputeVisionNow = useCallback(async () => {
    if (!isObrReady || !OBR.isAvailable || !OBR.isReady) return;
    const ready = await OBR.scene.isReady();
    if (!ready) return;

    const { doors: nextDoors, wallCount: nextWallCount } =
      await readSceneWallsAndDoors();
    setDoors(nextDoors);
    setWallCount(nextWallCount);

    const cfg = configRef.current;
    const liveRole = await OBR.player.getRole().catch(() => (isGm ? "GM" : "PLAYER"));
    if (isGm || liveRole === "GM") {
      // GM NEVER has dynamic fog — keep shared OBR scene fog clear & local fog empty!
      await ensureSharedSceneFogClearForGm();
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

    const sceneChars = await OBR.scene.items.getItems(
      (item) => item.layer === "CHARACTER" && isImage(item) && !item.attachedTo
    );

    const linkedSheetTokenIds = playerOwnedSheets
      .map((s) => s.linkedTokenId)
      .filter((id): id is string => Boolean(id));

    const viewerTokenIds = resolvePlayerViewerTokenIds({
      mode: cfg.mode,
      playerId,
      playerName,
      linkedSheetTokenIds,
      playerFallbackTokenId,
      config: cfg,
      sceneTokens: sceneChars.map((item) => ({
        id: item.id,
        createdUserId: item.createdUserId,
        name: item.name,
      })),
    });

    const activeIds: string[] = [];
    for (const item of sceneChars) {
      if (!viewerTokenIds.has(item.id)) continue;
      if (cfg.tokenOverrides[item.id]?.enabled === false) continue;
      activeIds.push(item.id);
    }

    setActiveViewerTokenIds(activeIds);
    // Actual local fog rendering runs continuously in `src/background.ts` (even when popover closes!)
    postLocalFogSync({ type: "CONFIG_UPDATED", config: cfg });
  }, [
    isObrReady,
    isGm,
    playerId,
    playerName,
    playerFallbackTokenId,
    playerOwnedSheets,
    pushGmHiddenTokensSnapshot,
  ]);

  const recomputeRef = useRef(recomputeVisionNow);
  recomputeRef.current = recomputeVisionNow;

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

  useEffect(() => {
    if (config.exploredResetNonce !== lastResetNonceRef.current) {
      lastResetNonceRef.current = config.exploredResetNonce;
      clearExploredCells(exploredScopeKey);
    }
    void recomputeRef.current();
  }, [
    config,
    hiddenTokens,
    playerOwnedSheets,
    playerFallbackTokenId,
    exploredScopeKey,
  ]);

  useEffect(() => {
    if (!isObrReady) return;

    const unsubCfg = subscribeFogConfig((incoming) => {
      if (isGm) return;
      setConfig(hydrateFogConfig(incoming));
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
        const nextOverrides = patch.tokenOverrides ?? prev.tokenOverrides;
        const mergedParty = Array.from(
          new Set([
            ...partyTokenSig.split(",").filter(Boolean),
            ...Object.keys(nextOverrides),
          ])
        );
        const next: FogGlobalConfig = {
          ...prev,
          ...patch,
          partyTokenIds: mergedParty,
          updatedAt: Date.now(),
        };
        saveFogConfigLocal(next);
        postLocalFogSync({ type: "CONFIG_UPDATED", config: next });
        void broadcastFogConfig(next);
        void ensureSharedSceneFogClearForGm();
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

  const setLockTokenMovement = useCallback(
    async (locked: boolean): Promise<number> => {
      if (!isGm) return 0;
      updateConfig({ lockTokenMovement: locked });
      const partySet = new Set(partyTokenSig.split(",").filter(Boolean));
      return syncGmTokenMovementLocks({
        partyTokenIds: partySet,
        lockTokenMovement: locked,
      });
    },
    [isGm, updateConfig, partyTokenSig]
  );

  const activateClickToMove = useCallback(async () => {
    await activateClickToMoveMode();
  }, []);

  const setDefaultWeakSense = useCallback(
    (kind: WeakSenseKind, patch: Partial<WeakSenseEntry>) => {
      if (!isGm) return;
      const list = configRef.current.defaultWeakSenses.map((s) =>
        s.kind === kind ? { ...s, ...patch, kind } : s
      );
      if (!list.some((s) => s.kind === kind)) {
        const base = DEFAULT_WEAK_SENSES.find((s) => s.kind === kind) ?? {
          kind,
          rangeFt: 30,
          throughWalls: kind !== "scent",
          enabled: true,
        };
        list.push({ ...base, ...patch, kind });
      }
      updateConfig({ defaultWeakSenses: list });
    },
    [isGm, updateConfig]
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

  const removeTokenOverride = useCallback(
    (tokenId: string) => {
      if (!isGm) return;
      const copy = { ...configRef.current.tokenOverrides };
      delete copy[tokenId];
      updateConfig({ tokenOverrides: copy });
    },
    [isGm, updateConfig]
  );

  const setTokenWeakSense = useCallback(
    (
      tokenId: string,
      kind: WeakSenseKind,
      patch: Partial<WeakSenseEntry>
    ) => {
      if (!isGm) return;
      const existing = configRef.current.tokenOverrides[tokenId] ?? { tokenId };
      const baseList = (
        existing.weakSenses ?? configRef.current.defaultWeakSenses
      ).map((s) => ({ ...s }));
      const idx = baseList.findIndex((s) => s.kind === kind);
      if (idx >= 0) {
        baseList[idx] = { ...baseList[idx], ...patch, kind };
      } else {
        const def = DEFAULT_WEAK_SENSES.find((s) => s.kind === kind) ?? {
          kind,
          rangeFt: 30,
          throughWalls: kind !== "scent",
          enabled: true,
        };
        baseList.push({ ...def, ...patch, kind });
      }
      setTokenOverride(tokenId, { weakSenses: baseList });
    },
    [isGm, setTokenOverride]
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

  const startDrawWall = useCallback(
    async (opts?: { heightFt?: number | null }) => {
      stopDrawing();
      setDrawingMode("wall");
      drawCleanupRef.current = await startWallDrawTool({
        isDoor: false,
        heightFt: opts?.heightFt ?? null,
        onCommitted: () => {
          void recomputeRef.current();
        },
        onDeactivated: () => setDrawingMode("none"),
      });
    },
    [stopDrawing]
  );

  const startDrawDoor = useCallback(
    async (opts?: { heightFt?: number | null }) => {
      stopDrawing();
      setDrawingMode("door");
      drawCleanupRef.current = await startWallDrawTool({
        isDoor: true,
        doorIndex: doors.length + 1,
        heightFt: opts?.heightFt ?? null,
        onCommitted: () => {
          void recomputeRef.current();
        },
        onDeactivated: () => setDrawingMode("none"),
      });
    },
    [stopDrawing, doors.length]
  );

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
    async (opts: {
      tokenId?: string;
      deltaDeg?: number;
      absoluteDeg?: number;
    }) => {
      const targetTokenId =
        opts.tokenId ??
        activeViewerTokenIds[0] ??
        playerOwnedSheets.find((s) => s.linkedTokenId)?.linkedTokenId ??
        playerFallbackTokenId;
      if (!targetTokenId) return;
      await rotateTokenFacing(targetTokenId, opts);
      await recomputeRef.current();
    },
    [activeViewerTokenIds, playerOwnedSheets, playerFallbackTokenId]
  );

  return {
    config,
    doors,
    wallCount,
    drawingMode,
    activeViewerTokenIds,
    playerFallbackTokenId,
    setPlayerFallbackTokenId,
    updateConfig,
    setMode,
    setLockTokenMovement,
    activateClickToMove,
    setDefaultWeakSense,
    setTokenOverride,
    removeTokenOverride,
    setTokenWeakSense,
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

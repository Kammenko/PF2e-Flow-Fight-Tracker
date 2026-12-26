import OBR, { isImage } from "@owlbear-rodeo/sdk";
import { localStore } from "./core/storage";
import type { CharacterSheet } from "./core/types";
import {
  broadcastFogConfig,
  broadcastFogHiddenTokens,
  broadcastFogSyncRequest,
  subscribeFogConfig,
  subscribeFogHiddenTokens,
  subscribeFogSyncRequest,
  subscribeTokenMoveRequest,
} from "./features/obr/broadcast";
import {
  executeGmTokenMoveRequest,
  registerClickToMoveTool,
  syncGmTokenMovementLocks,
} from "./features/fog/clickToMoveTool";
import {
  clearExploredCells,
  clearLocalFogAndVision,
  collectGmHiddenTokensForBroadcast,
  ensureSharedSceneFogClearForGm,
  loadSavedFogConfig,
  readSceneWallsAndDoors,
  saveFogConfigLocal,
  scheduleLocalFogRender,
} from "./features/fog/fogEngine";
import {
  DEFAULT_FOG_CONFIG,
  DEFAULT_WEAK_SENSES,
  type FogGlobalConfig,
  type FogHiddenTokenInfo,
  type FogViewer,
} from "./features/fog/types";
import {
  inferPf2eVisionRangeFt,
  inferPf2eWeakSenses,
  resolvePlayerViewerTokenIds,
} from "./features/fog/visibilityMath";

const LOCAL_SYNC_CHANNEL = "pf2e-flow-fog-local";
const PLAYER_FALLBACK_TOKEN_LS_PREFIX = "pf2e_flow_fog_player_token_v1_";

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

/**
 * Persistent Owlbear Rodeo background runtime (`manifest.json -> background_url`).
 * Stays alive even when the extension popover is closed so:
 * - Dynamic directional fog updates smoothly as tokens move or rotate,
 * - Click-to-Move tool & GM locked-token move authority work continuously,
 * - Hidden enemy LOS mirrors & weak-sense pings update live as GM moves monsters.
 */
function startBackgroundRuntime() {
  if (!OBR.isAvailable) return;

  OBR.onReady(async () => {
    let role: "GM" | "PLAYER" =
      (await OBR.player.getRole()) === "GM" ? "GM" : "PLAYER";
    const playerId = await OBR.player.getId();
    let playerName = await OBR.player.getName();
    const roomId = OBR.room?.id ?? "standalone";
    const exploredScopeKey = `${roomId}_${playerId}`;
    const fallbackLsKey = `${PLAYER_FALLBACK_TOKEN_LS_PREFIX}${roomId}`;

    let config: FogGlobalConfig = hydrateFogConfig(loadSavedFogConfig());
    let hiddenTokens: FogHiddenTokenInfo[] = [];
    let lastResetNonce = config.exploredResetNonce;
    let cachedCharacters: CharacterSheet[] = [];
    let cachedAssignedByPlayer = new Map<string, Set<string>>();
    let cachedStealthedIds = new Set<string>();

    const reloadLocalDbMetadata = async () => {
      try {
        const [chars, assigns, battle] = await Promise.all([
          localStore.loadCharacters(),
          localStore.loadAssignments(),
          localStore.loadActiveBattle(),
        ]);
        cachedCharacters = chars;
        const charByKey = new Map(chars.map((c) => [c.characterKey, c]));
        const nextMap = new Map<string, Set<string>>();
        for (const a of assigns) {
          const set = new Set<string>();
          for (const k of a.characterKeys) {
            const tid = charByKey.get(k)?.linkedTokenId;
            if (tid) set.add(tid);
          }
          nextMap.set(a.playerId, set);
        }
        cachedAssignedByPlayer = nextMap;

        cachedStealthedIds = new Set(
          (battle?.combatants ?? [])
            .filter(
              (c) => c.side === "npc" && c.isHiddenFromPlayers && c.linkedTokenId
            )
            .map((c) => c.linkedTokenId as string)
        );
      } catch {
        // IndexedDB may be unavailable in restricted contexts
      }
    };

    const getFallbackTokenId = (): string => {
      try {
        return localStorage.getItem(fallbackLsKey) ?? "";
      } catch {
        return "";
      }
    };

    const getPlayerLinkedSheetTokenIds = (): string[] => {
      if (role === "GM") return [];
      return cachedCharacters
        .map((c) => c.linkedTokenId)
        .filter((id): id is string => Boolean(id));
    };

    const getPartyTokenIdsSet = (): Set<string> => {
      const set = new Set<string>(config.partyTokenIds ?? []);
      for (const c of cachedCharacters) {
        if (c.linkedTokenId) set.add(c.linkedTokenId);
      }
      for (const tid of Object.keys(config.tokenOverrides ?? {})) {
        set.add(tid);
      }
      return set;
    };

    const pushGmHiddenTokens = async () => {
      if (role !== "GM" || config.mode === "off") return;
      const list = await collectGmHiddenTokensForBroadcast({
        partyTokenIds: getPartyTokenIdsSet(),
        stealthedTokenIds: cachedStealthedIds,
      });
      hiddenTokens = list;
      await broadcastFogHiddenTokens({ tokens: list, updatedAt: Date.now() });
    };

    let running = false;
    let queued = false;
    let lastRunAt = 0;
    let throttleTimer: ReturnType<typeof setTimeout> | null = null;

    const recomputeNow = async () => {
      if (running) {
        queued = true;
        return;
      }
      running = true;
      try {
        const ready = await OBR.scene.isReady();
        if (!ready) return;

        if (config.exploredResetNonce !== lastResetNonce) {
          lastResetNonce = config.exploredResetNonce;
          clearExploredCells(exploredScopeKey);
        }

        if (role === "GM") {
          await ensureSharedSceneFogClearForGm();
          await clearLocalFogAndVision();
          if (config.mode !== "off" && config.hideOutOfSightTokens) {
            await pushGmHiddenTokens();
          }
          return;
        }

        if (config.mode === "off" || config.mode === "reveal_all") {
          await clearLocalFogAndVision();
          return;
        }

        const [dpi, sceneChars, wallData] = await Promise.all([
          OBR.scene.grid.getDpi(),
          OBR.scene.items.getItems(
            (item) =>
              item.layer === "CHARACTER" && isImage(item) && !item.attachedTo
          ),
          readSceneWallsAndDoors(),
        ]);

        const viewerTokenIds = resolvePlayerViewerTokenIds({
          mode: config.mode,
          playerId,
          playerName,
          linkedSheetTokenIds: getPlayerLinkedSheetTokenIds(),
          playerFallbackTokenId: getFallbackTokenId(),
          config,
          sceneTokens: sceneChars.map((item) => ({
            id: item.id,
            createdUserId: item.createdUserId,
            name: item.name,
          })),
        });

        const sheetByToken = new Map<string, CharacterSheet>();
        for (const s of cachedCharacters) {
          if (s.linkedTokenId) sheetByToken.set(s.linkedTokenId, s);
        }

        const viewers: FogViewer[] = [];
        for (const item of sceneChars) {
          if (!viewerTokenIds.has(item.id)) continue;
          const ov = config.tokenOverrides[item.id];
          if (ov?.enabled === false) continue;

          const sheet = sheetByToken.get(item.id);
          const rangeFt =
            ov?.rangeFt ?? inferPf2eVisionRangeFt(sheet, config.defaultRangeFt);
          const coneAngleDeg = ov?.coneAngleDeg ?? config.defaultConeAngleDeg;
          const facingOffsetDeg =
            ov?.facingOffsetDeg ?? config.defaultFacingOffsetDeg;
          const weakSenses =
            ov?.weakSenses ??
            inferPf2eWeakSenses(sheet, config.defaultWeakSenses);

          viewers.push({
            tokenId: item.id,
            position: { x: item.position.x, y: item.position.y },
            facingDeg: item.rotation + facingOffsetDeg,
            coneAngleDeg,
            rangePx: Math.max(dpi, (rangeFt / 5) * dpi),
            weakSenses,
          });
        }

        scheduleLocalFogRender({
          isGm: false,
          config,
          viewers,
          walls: wallData.segments,
          hiddenTokens,
          exploredScopeKey,
        });
      } catch (err) {
        console.warn("[PF2e Flow Background] Fog recompute error:", err);
      } finally {
        running = false;
        lastRunAt = Date.now();
        if (queued) {
          queued = false;
          scheduleRecompute();
        }
      }
    };

    // Leading-edge 20ms throttle: fires IMMEDIATELY on first change, max ~50fps!
    const scheduleRecompute = () => {
      const elapsed = Date.now() - lastRunAt;
      if (elapsed >= 20 && !running) {
        if (throttleTimer) {
          clearTimeout(throttleTimer);
          throttleTimer = null;
        }
        void recomputeNow();
        return;
      }
      if (!throttleTimer) {
        throttleTimer = setTimeout(() => {
          throttleTimer = null;
          void recomputeNow();
        }, Math.max(8, 20 - elapsed));
      }
    };

    await reloadLocalDbMetadata();

    // Register persistent Click-to-Move tool & token context menu
    await registerClickToMoveTool({
      getRole: () => role,
      getPlayerId: () => playerId,
      getPlayerName: () => playerName,
      getConfig: () => config,
      getLinkedSheetTokenIds: getPlayerLinkedSheetTokenIds,
      getFallbackTokenId,
    });

    // Listen to OBR scene changes continuously (even with popover closed!)
    OBR.scene.items.onChange(() => {
      scheduleRecompute();
    });
    OBR.scene.onReadyChange((ready) => {
      if (ready) {
        void reloadLocalDbMetadata().then(() => scheduleRecompute());
      }
    });
    OBR.player.onChange((p) => {
      role = p.role === "GM" ? "GM" : "PLAYER";
      playerName = p.name;
      scheduleRecompute();
    });

    // Cross-player OBR broadcasts
    subscribeFogConfig((incoming) => {
      if (role === "GM") return;
      config = hydrateFogConfig(incoming);
      saveFogConfigLocal(config);
      scheduleRecompute();
    });

    subscribeFogHiddenTokens((payload) => {
      if (role === "GM") return;
      hiddenTokens = payload.tokens ?? [];
      scheduleRecompute();
    });

    subscribeFogSyncRequest(() => {
      if (role !== "GM") return;
      const latest: FogGlobalConfig = {
        ...config,
        partyTokenIds: Array.from(getPartyTokenIdsSet()),
      };
      void broadcastFogConfig(latest);
      void pushGmHiddenTokens();
    });

    subscribeTokenMoveRequest((req) => {
      if (role !== "GM") return;
      void reloadLocalDbMetadata().then(() =>
        executeGmTokenMoveRequest({
          req,
          config,
          assignedTokenIdsByPlayer: cachedAssignedByPlayer,
        })
      );
    });

    // Same-browser instant sync with the Popover iframe (when GM/Player tweaks FogDrawer)
    if (typeof BroadcastChannel !== "undefined") {
      const bc = new BroadcastChannel(LOCAL_SYNC_CHANNEL);
      bc.onmessage = (ev) => {
        const data = ev.data as { type?: string; config?: FogGlobalConfig };
        if (data?.type === "CONFIG_UPDATED" && data.config) {
          config = hydrateFogConfig(data.config);
          if (role === "GM") {
            void syncGmTokenMovementLocks({
              partyTokenIds: getPartyTokenIdsSet(),
              lockTokenMovement: Boolean(config.lockTokenMovement),
            });
          }
          scheduleRecompute();
        } else if (data?.type === "FALLBACK_UPDATED") {
          scheduleRecompute();
        } else if (data?.type === "DB_UPDATED") {
          void reloadLocalDbMetadata().then(() => scheduleRecompute());
        }
      };
    }

    window.addEventListener("storage", (e) => {
      if (e.key === "pf2e_flow_fog_config_v1") {
        config = hydrateFogConfig(loadSavedFogConfig());
        scheduleRecompute();
      } else if (e.key === fallbackLsKey) {
        scheduleRecompute();
      }
    });

    if (role === "PLAYER") {
      void broadcastFogSyncRequest({ playerId });
    } else if (config.lockTokenMovement) {
      void syncGmTokenMovementLocks({
        partyTokenIds: getPartyTokenIdsSet(),
        lockTokenMovement: true,
      });
    }

    scheduleRecompute();
  });
}

startBackgroundRuntime();

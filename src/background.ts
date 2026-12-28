import OBR, { isImage } from "@owlbear-rodeo/sdk";
import { localStore } from "./core/storage";
import type { BattlePhase, CharacterSheet } from "./core/types";
import {
  broadcastFogConfig,
  broadcastFogHiddenTokens,
  broadcastFogSyncRequest,
  broadcastTriggerCrossed,
  subscribeFogConfig,
  subscribeFogHiddenTokens,
  subscribeFogSyncRequest,
  subscribeTerrainSync,
  subscribeTokenMoveRequest,
} from "./features/obr/broadcast";
import {
  getZonesAtCell,
  traceGridPath,
} from "./features/movement/pf2eMovementEngine";
import {
  loadTerrainZones,
  loadTokenAltitudes,
  saveTerrainZones,
  saveTokenAltitudes,
} from "./features/movement/terrainOverlays";
import type {
  MovementMode,
  TerrainZone,
  TokenAltitudeState,
} from "./features/movement/types";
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
  getEffectiveConeAngleDeg,
  type FogGlobalConfig,
  type FogHiddenTokenInfo,
  type FogViewer,
} from "./features/fog/types";
import {
  getVisibleGroundElevationAtCell,
  inferPf2eVisionRangeFt,
  inferPf2eWeakSenses,
  resolvePlayerViewerTokenIds,
} from "./features/fog/visibilityMath";

const LOCAL_SYNC_CHANNEL = "pf2e-flow-fog-local";
const TERRAIN_LOCAL_CHANNEL = "pf2e-flow-terrain-local";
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
    let terrainZones: TerrainZone[] = loadTerrainZones(roomId);
    let tokenAltitudes: Record<string, TokenAltitudeState> =
      loadTokenAltitudes(roomId);
    let battlePhase: BattlePhase = "free_roam";
    let activeMoveMode: MovementMode = "land";
    const lastLegalPosByToken = new Map<string, { x: number; y: number }>();
    const firedTriggerCooldown = new Map<string, number>();

    const shouldLockPartyTokensNow = (): boolean =>
      Boolean(config.lockTokenMovement && battlePhase === "combat");

    /**
     * GM Watchdog during Exploration & Combat:
     * - Snaps party tokens back if dragged across a GM `boundary` zone,
     * - Detects crossing into a GM `trigger` zone or `hidden` pit and alerts the GM!
     */
    const enforceBoundariesAndTriggers = async () => {
      if (role !== "GM" || terrainZones.length === 0) return;
      const partyIds = getPartyTokenIdsSet();
      if (partyIds.size === 0) return;
      const ready = await OBR.scene.isReady();
      if (!ready) return;

      const [dpi, chars] = await Promise.all([
        OBR.scene.grid.getDpi(),
        OBR.scene.items.getItems(
          (item) =>
            item.layer === "CHARACTER" &&
            isImage(item) &&
            !item.attachedTo &&
            partyIds.has(item.id)
        ),
      ]);

      const snapBacks: Array<{ id: string; position: { x: number; y: number } }> =
        [];

      for (const tok of chars) {
        const prev = lastLegalPosByToken.get(tok.id);
        const curPos = { x: tok.position.x, y: tok.position.y };
        if (!prev) {
          lastLegalPosByToken.set(tok.id, curPos);
          continue;
        }
        if (Math.hypot(curPos.x - prev.x, curPos.y - prev.y) < dpi * 0.25) {
          continue;
        }

        const fromCell = {
          gx: Math.floor(prev.x / dpi),
          gy: Math.floor(prev.y / dpi),
        };
        const toCell = {
          gx: Math.floor(curPos.x / dpi),
          gy: Math.floor(curPos.y / dpi),
        };
        const cells = traceGridPath(fromCell, toCell);

        let hitBoundary: TerrainZone | null = null;
        let hitTrigger: TerrainZone | null = null;

        for (const c of cells) {
          const zs = getZonesAtCell(c.gx, c.gy, terrainZones);
          for (const z of zs) {
            if (z.kind === "boundary") {
              hitBoundary = z;
              break;
            }
            if (
              !hitTrigger &&
              ((z.kind === "trigger" && !z.triggered) ||
                (z.kind === "pit" && z.hidden && !z.triggered))
            ) {
              hitTrigger = z;
            }
          }
          if (hitBoundary) break;
        }

        if (hitBoundary) {
          snapBacks.push({ id: tok.id, position: prev });
          continue;
        }

        if (hitTrigger) {
          const coolKey = `${tok.id}:${hitTrigger.id}`;
          const lastAt = firedTriggerCooldown.get(coolKey) ?? 0;
          if (Date.now() - lastAt > 2500) {
            firedTriggerCooldown.set(coolKey, Date.now());
            if (hitTrigger.pauseAndAskGm || hitTrigger.kind === "pit") {
              snapBacks.push({ id: tok.id, position: prev });
            } else {
              lastLegalPosByToken.set(tok.id, curPos);
            }
            await broadcastTriggerCrossed({
              id: crypto.randomUUID(),
              zoneId: hitTrigger.id,
              zoneName: hitTrigger.name,
              zoneKind: hitTrigger.kind,
              tokenId: tok.id,
              tokenName: tok.name,
              playerId: tok.createdUserId || "player",
              playerName: tok.name,
              entryPosition: curPos,
              previousPosition: prev,
              linkedEncounterId: hitTrigger.linkedEncounterId,
              triggerNote: hitTrigger.triggerNote,
              dc: hitTrigger.dc,
              elevationFt: hitTrigger.elevationFt,
              at: Date.now(),
            });
          }
          continue;
        }

        lastLegalPosByToken.set(tok.id, curPos);
      }

      if (snapBacks.length > 0) {
        const snapMap = new Map(snapBacks.map((s) => [s.id, s.position]));
        await OBR.scene.items.updateItems(
          snapBacks.map((s) => s.id),
          (drafts) => {
            for (const item of drafts) {
              const p = snapMap.get(item.id);
              if (p) item.position = p;
            }
          }
        );
      }
    };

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
        tokenAltitudes,
        terrainZones,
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
          await enforceBoundariesAndTriggers();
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
          const coneAngleDeg = getEffectiveConeAngleDeg(config, ov);
          const facingOffsetDeg =
            ov?.facingOffsetDeg ?? config.defaultFacingOffsetDeg;
          const weakSenses =
            ov?.weakSenses ??
            inferPf2eWeakSenses(sheet, config.defaultWeakSenses);

          const explicitElev = tokenAltitudes[item.id]?.elevationFt;
          const viewerElevationFt =
            typeof explicitElev === "number" && Number.isFinite(explicitElev)
              ? explicitElev
              : getVisibleGroundElevationAtCell(
                  Math.floor(item.position.x / dpi),
                  Math.floor(item.position.y / dpi),
                  terrainZones
                );

          viewers.push({
            tokenId: item.id,
            position: { x: item.position.x, y: item.position.y },
            facingDeg: item.rotation + facingOffsetDeg,
            coneAngleDeg,
            rangePx: Math.max(dpi, (rangeFt / 5) * dpi),
            elevationFt: viewerElevationFt,
            weakSenses,
          });
        }

        scheduleLocalFogRender({
          isGm: false,
          config,
          viewers,
          walls: wallData.segments,
          hiddenTokens,
          terrainZones,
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
      getCharacterForToken: (tokenId) =>
        cachedCharacters.find((c) => c.linkedTokenId === tokenId),
      getZones: () => terrainZones,
      getAltitudes: () => tokenAltitudes,
      getBattlePhase: () => battlePhase,
      getMovementMode: () => activeMoveMode,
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
          config: {
            ...config,
            lockTokenMovement: shouldLockPartyTokensNow(),
          },
          assignedTokenIdsByPlayer: cachedAssignedByPlayer,
        })
      );
    });

    subscribeTerrainSync((payload) => {
      if (role === "GM") return;
      terrainZones = payload.zones ?? [];
      tokenAltitudes = payload.altitudes ?? {};
      battlePhase = payload.battlePhase ?? "free_roam";
      saveTerrainZones(roomId, terrainZones);
      saveTokenAltitudes(roomId, tokenAltitudes);
      scheduleRecompute();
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
              lockTokenMovement: shouldLockPartyTokensNow(),
            });
          }
          scheduleRecompute();
        } else if (data?.type === "FALLBACK_UPDATED") {
          scheduleRecompute();
        } else if (data?.type === "DB_UPDATED") {
          void reloadLocalDbMetadata().then(() => scheduleRecompute());
        }
      };

      const tbc = new BroadcastChannel(TERRAIN_LOCAL_CHANNEL);
      tbc.onmessage = (ev) => {
        const data = ev.data as {
          type?: string;
          zones?: TerrainZone[];
          altitudes?: Record<string, TokenAltitudeState>;
          battlePhase?: BattlePhase;
          movementMode?: MovementMode;
        };
        if (data?.type === "TERRAIN_UPDATED") {
          if (data.zones) terrainZones = data.zones;
          if (data.altitudes) tokenAltitudes = data.altitudes;
          if (data.battlePhase) {
            const prevPhase = battlePhase;
            battlePhase = data.battlePhase;
            // Automatically unlock drag in Free Roam & lock in Combat when lockTokenMovement is on!
            if (role === "GM" && prevPhase !== battlePhase && config.lockTokenMovement) {
              void syncGmTokenMovementLocks({
                partyTokenIds: getPartyTokenIdsSet(),
                lockTokenMovement: shouldLockPartyTokensNow(),
              });
            }
          }
          scheduleRecompute();
        } else if (data?.type === "MOVEMENT_MODE_UPDATED" && data.movementMode) {
          activeMoveMode = data.movementMode;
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
    } else if (shouldLockPartyTokensNow()) {
      void syncGmTokenMovementLocks({
        partyTokenIds: getPartyTokenIdsSet(),
        lockTokenMovement: true,
      });
    }

    scheduleRecompute();
  });
}

startBackgroundRuntime();

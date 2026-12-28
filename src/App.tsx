import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Swords,
  User,
  Users,
  ShieldAlert,
  Film,
  PawPrint,
  MessageSquarePlus,
  Flame,
  HelpCircle,
  Compass,
  Plug,
  Eye,
  Mountain,
  Menu,
  RefreshCw,
  WifiOff,
  SlidersHorizontal,
  Sparkles,
  Crosshair,
  X,
} from "lucide-react";
import { LOGO_URL } from "./core/constants";
import {
  APP_THEMES,
  applyTheme,
  loadSavedTheme,
  type AppThemeId,
} from "./core/theme";
import {
  COMPACT_MAP_PICK_WIDTH,
  DEFAULT_POPOVER_WIDTH,
  setObrPopoverWidth,
  setObrTurnBadge,
} from "./features/obr/actionChrome";
import { createDefaultFightSession, localStore } from "./core/storage";
import {
  isCloudSyncConfigured,
  loadAutoSyncEnabled,
  loadSavedCampaignCode,
  pullCampaignFromCloud,
  pushCampaignToCloud,
  saveAutoSyncEnabled,
  saveCampaignCode,
} from "./core/cloudSync";
import type {
  ActiveBattleState,
  BattleCombatant,
  BattlePhase,
  CampaignBackupDocument,
  CharacterSheet,
  CharacterSpeeds,
  CombatEvent,
  FightSession,
  MonsterTemplate,
  PendingMovement,
  PlannedEncounter,
  PlayerBattleSnapshot,
  PlayerSheetAssignment,
  SaveRequestPayload,
  SaveTargetOutcome,
  SessionResources,
  StoredSpellMetadata,
  TargetConcealment,
  TokenRef,
  VisualProfile,
} from "./core/types";
import {
  hydrateCustomSpellDict,
  upsertCustomSpellInCache,
} from "./features/pathbuilder/spellDict";
import { syncAonCatalogFromSupabase } from "./core/aonCatalogSync";
import { registerCombatContextMenu } from "./features/obr/contextMenu";
import { registerMovementTracker } from "./features/obr/movementTracker";
import {
  broadcastBattleSync,
  broadcastBattleSyncRequest,
  broadcastCombatEvent,
  broadcastPcVitalsPatch,
  broadcastPlayerEndTurn,
  broadcastPlayerInitiativeSubmit,
  broadcastPlayerSheetAssigned,
  broadcastSaveResolved,
  broadcastSheetSyncRequest,
  subscribeBattleSync,
  subscribeBattleSyncRequest,
  subscribeCastFlash,
  subscribeCombatEvent,
  subscribePcVitalsPatch,
  subscribePlayerEndTurn,
  subscribePlayerInitiativeSubmit,
  subscribePlayerSheetAssigned,
  subscribeSaveRequested,
  subscribeSaveResolved,
  subscribeSheetSyncRequest,
} from "./features/obr/broadcast";
import { useObrContext } from "./features/obr/useObrContext";
import {
  activateObrAoeTool,
  clearAllCastFlashes,
  registerAoeTool,
  renderCastFlash,
  type AoeAreaCapturedEvent,
  type AoeLivePreviewState,
} from "./features/aoe/aoeTool";
import {
  applyHpChangeWithDying,
  getEffectiveConditions,
  normalizeConditions,
} from "./features/combat/conditions";
import { applyBattleOutcomeToCombatants } from "./core/reviewFixHelpers";
import {
  createFreshTurnEconomy,
  spendActionPips,
  type TurnEconomyState,
} from "./features/combat/turnEconomy";
import {
  popUndoEntry,
  pushUndoEntry,
  type UndoEntry,
} from "./features/combat/undoStack";
import { PathbuilderPanel } from "./features/pathbuilder/PathbuilderPanel";
import { CombatActionPanel } from "./features/combat/CombatActionPanel";
import {
  QuickActionsPanel,
  type QuickActionMode,
} from "./features/combat/QuickActionsPanel";
import type { QuickTargetOption } from "./features/combat/quickActionHelpers";
import { TenMinRestModal } from "./features/combat/TenMinRestModal";
import { applyDailyPrep, applyTenMinuteRest } from "./features/combat/restUtils";
import { GmSaveQueue } from "./features/gm/GmSaveQueue";
import { GmPartyPanel } from "./features/gm/GmPartyPanel";
import { StoryboardPanel } from "./features/storyboard/StoryboardPanel";
import { FeedbackDrawer } from "./features/feedback/FeedbackDrawer";
import { HelpModal } from "./features/help/HelpModal";
import { ExplorationPanel } from "./features/exploration/ExplorationPanel";
import { BattleTrackerPanel } from "./features/battle/BattleTrackerPanel";
import {
  advanceBattleTurn,
  applyPlayerInitiativeToBattle,
  beginActiveCombat,
  buildPlayerBattleSnapshot,
  createBattleFromEncounter,
  monsterToCharacterSheet,
  rollNpcInitiatives,
  sortCombatantsByInitiative,
} from "./features/battle/battleEngine";
import { getBestiaryTemplates } from "./features/battle/monsterCatalog";
import {
  resolveAutoOutcomeForCombatant,
  shouldAutoApplyDamage,
} from "./features/battle/damageAutomation";
import { parseEncounterImport } from "./features/battle/encounterImport";
import {
  applyHubSyncBattleState,
  applyHubUpdateCombatant,
} from "./features/battle/hubSyncEngine";
import {
  setTokenVisibility,
  spawnOrRevealEncounterTokens,
  spawnSingleCombatantToken,
} from "./features/battle/tokenSpawner";
import {
  clearBattleOverlays,
  syncBattleOverlays,
} from "./features/battle/battleOverlays";
import {
  buildBattleConsoleUrl,
  createObrBattleBridgeHost,
  getOrCreateRoomGmSecret,
  isBattleRealtimeConfigured,
  rotateRoomGmSecret,
  type BridgeHostHandle,
  type ConsoleCommand,
} from "./core/battleRealtimeBridge";
import { useBattleConnector } from "./features/connector/useBattleConnector";
import { ConnectorDrawer } from "./features/connector/ConnectorDrawer";
import {
  computeBattleDiffCommands,
  connectorStateToGmActiveBattle,
  connectorStateToPlayerSnapshot,
  diffConditionCommands,
  toConnectorConditionKey,
} from "./features/connector/adapter";
import { useFogOfWar } from "./features/fog/useFogOfWar";
import { FogDrawer } from "./features/fog/FogDrawer";
import { useTerrainMovement } from "./features/movement/useTerrainMovement";
import { TerrainMovementDrawer } from "./features/movement/TerrainMovementDrawer";
import {
  MovementCheckModal,
  type MovementCheckResolution,
} from "./features/movement/MovementCheckModal";
import {
  getGroundElevationAtCell,
  shouldFallAtEndOfTurn,
} from "./features/movement/pf2eMovementEngine";
import type {
  MovementMode,
  RequiredMovementCheck,
} from "./features/movement/types";

type ActiveTab = "explore" | "battle" | "combat" | "sheet" | "party" | "gm" | "flow";

export function App() {
  const obr = useObrContext();
  const isGm = obr.role === "GM";

  const [hasHydrated, setHasHydrated] = useState(false);
  const [activeTab, setActiveTab] = useState<ActiveTab>("battle");
  const [postBattleNotice, setPostBattleNotice] = useState<string | null>(null);
  const [characters, setCharacters] = useState<CharacterSheet[]>([]);
  const [activeCharacterKey, setActiveCharacterKey] = useState<string>("");
  const [visualProfiles, setVisualProfiles] = useState<VisualProfile[]>([]);
  const [assignments, setAssignments] = useState<PlayerSheetAssignment[]>([]);
  const [customSpells, setCustomSpells] = useState<StoredSpellMetadata[]>([]);
  const [resourcesMap, setResourcesMap] = useState<Record<string, SessionResources>>({});
  const [fightSessions, setFightSessions] = useState<FightSession[]>([]);
  const [activeSessionId, setActiveSessionId] = useState<string>("");
  const [pendingSaves, setPendingSaves] = useState<SaveRequestPayload[]>([]);
  const [selectedTarget, setSelectedTarget] = useState<TokenRef | null>(null);
  const [isAoeToolActive, setIsAoeToolActive] = useState<boolean>(false);
  const [spellDbVersion, setSpellDbVersion] = useState<number>(0);
  const [gmSyncNotice, setGmSyncNotice] = useState<string | null>(null);
  const [pendingMovements, setPendingMovements] = useState<
    Record<string, PendingMovement>
  >({});
  const [latestEventId, setLatestEventId] = useState<string | undefined>(undefined);
  const [feedbackOpen, setFeedbackOpen] = useState<boolean>(false);
  const [helpOpen, setHelpOpen] = useState<boolean>(false);
  const [connectorOpen, setConnectorOpen] = useState<boolean>(false);
  const [fogOpen, setFogOpen] = useState<boolean>(false);
  const [terrainOpen, setTerrainOpen] = useState<boolean>(false);
  const [appTheme, setAppTheme] = useState<AppThemeId>(() => loadSavedTheme());
  const [menuOpen, setMenuOpen] = useState<boolean>(false);
  const [useFullCombatPanel, setUseFullCombatPanel] = useState<boolean>(false);
  const [requestedQuickMode, setRequestedQuickMode] = useState<{
    mode: QuickActionMode;
    nonce: number;
  } | null>(null);
  const [capturedArea, setCapturedArea] = useState<AoeAreaCapturedEvent | null>(
    null
  );
  const menuRef = useRef<HTMLDivElement | null>(null);
  const [movementMode, setMovementModeState] = useState<MovementMode>("land");
  const [activeMovementCheck, setActiveMovementCheck] =
    useState<RequiredMovementCheck | null>(null);

  const handleChangeMovementMode = useCallback((nextMode: MovementMode) => {
    setMovementModeState(nextMode);
    try {
      if (typeof BroadcastChannel !== "undefined") {
        const bc = new BroadcastChannel("pf2e-flow-terrain-local");
        bc.postMessage({ type: "MOVEMENT_MODE_UPDATED", movementMode: nextMode });
        bc.close();
      }
    } catch {
      // Ignore
    }
  }, []);
  const connector = useBattleConnector({
    isObrReady: obr.isReady,
  });
  const applyingFromConnectorRef = useRef<boolean>(false);
  const connectorRef = useRef(connector);
  connectorRef.current = connector;
  const advanceTurnRef = useRef<(delta: 1 | -1) => void>(() => {});
  const [turnEconomyByChar, setTurnEconomyByChar] = useState<
    Record<string, TurnEconomyState>
  >({});
  const [undoStack, setUndoStack] = useState<UndoEntry[]>([]);
  const [undoToast, setUndoToast] = useState<string | null>(null);
  const [restModalOpen, setRestModalOpen] = useState<boolean>(false);

  // GM Monster Library, Planned Encounters & Live Battle State
  const [monsterTemplates, setMonsterTemplates] = useState<MonsterTemplate[]>([]);
  const [plannedEncounters, setPlannedEncounters] = useState<PlannedEncounter[]>([]);
  const [activeBattle, setActiveBattle] = useState<ActiveBattleState | null>(null);
  const [playerBattleSnapshot, setPlayerBattleSnapshot] =
    useState<PlayerBattleSnapshot | null>(null);
  const [activeNpcCombatantId, setActiveNpcCombatantId] = useState<string | null>(null);
  const [duePersistentNotice, setDuePersistentNotice] = useState<string | null>(null);
  const [consoleSecretVersion, setConsoleSecretVersion] = useState<number>(0);
  const bridgeHostRef = useRef<BridgeHostHandle | null>(null);
  const persistAndSyncBattleRef = useRef<(next: ActiveBattleState | null) => void>(
    () => {}
  );
  const autoAppliedEventIdsRef = useRef<Set<string>>(new Set());
  const pendingPlayerInitiativesRef = useRef<Record<string, number>>({});
  const [aoePreview, setAoePreview] = useState<AoeLivePreviewState>({
    squaresCount: 0,
    caughtTargets: [],
  });
  const [quickSpellRequest, setQuickSpellRequest] = useState<{
    spellName: string;
    rank: number;
    spellDc: number;
  } | null>(null);

  // Optional Supabase Cloud Sync state
  const [cloudCampaignCode, setCloudCampaignCode] = useState<string>(() =>
    loadSavedCampaignCode()
  );
  const [autoSyncEnabled, setAutoSyncEnabled] = useState<boolean>(() =>
    loadAutoSyncEnabled()
  );
  const [isCloudBusy, setIsCloudBusy] = useState<boolean>(false);
  const [lastCloudSyncedAt, setLastCloudSyncedAt] = useState<number | null>(null);
  const [cloudError, setCloudError] = useState<string | null>(null);
  const suppressNextAutoSyncRef = useRef<boolean>(false);

  const latestRef = useRef({
    characters,
    visualProfiles,
    assignments,
    customSpells,
    fightSessions,
    activeSessionId,
    monsterTemplates,
    plannedEncounters,
    activeBattle,
    turnEconomyByChar,
    activeNpcCombatantId,
    pendingSaves,
    sceneTokens: obr.sceneTokens,
    gmSceneTokens: obr.gmSceneTokens,
    selectedTarget,
  });
  latestRef.current = {
    characters,
    visualProfiles,
    assignments,
    customSpells,
    fightSessions,
    activeSessionId,
    monsterTemplates,
    plannedEncounters,
    activeBattle,
    turnEconomyByChar,
    activeNpcCombatantId,
    pendingSaves,
    sceneTokens: obr.sceneTokens,
    gmSceneTokens: obr.gmSceneTokens,
    selectedTarget,
  };

  // Default Campaign Code to OBR.room.id if user hasn't set one yet
  useEffect(() => {
    if (obr.roomId && !cloudCampaignCode.trim()) {
      setCloudCampaignCode(obr.roomId);
      saveCampaignCode(obr.roomId);
    }
  }, [obr.roomId, cloudCampaignCode]);

  // Apply and persist Stitch PF2e visual theme
  useEffect(() => {
    applyTheme(appTheme);
  }, [appTheme]);

  // Close header menu dropdown on outside click or Escape
  useEffect(() => {
    if (!menuOpen) return;
    const onPointerDown = (ev: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(ev.target as Node)) {
        setMenuOpen(false);
      }
    };
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === "Escape") setMenuOpen(false);
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [menuOpen]);

  // Enforce role-appropriate tabs (Players see only Combat & Sheet; GM sees Combat, Party, Saves, Flow)
  useEffect(() => {
    if (isGm && activeTab === "sheet") {
      setActiveTab("party");
    } else if (
      !isGm &&
      (activeTab === "party" || activeTab === "gm" || activeTab === "flow")
    ) {
      setActiveTab("combat");
    }
  }, [isGm, activeTab]);

  // Hydrate all local-first IndexedDB stores on mount
  useEffect(() => {
    let mounted = true;
    async function hydrate() {
      const [
        chars,
        profiles,
        resources,
        loadedSessions,
        saves,
        loadedAssignments,
        loadedCustomSpells,
        loadedMonsters,
        loadedEncounters,
        loadedBattle,
      ] = await Promise.all([
        localStore.loadCharacters(),
        localStore.loadVisualProfiles(),
        localStore.loadResources(),
        localStore.loadFightSessions(),
        localStore.loadPendingSaves(),
        localStore.loadAssignments(),
        localStore.loadCustomSpells(),
        localStore.loadMonsterTemplates(),
        localStore.loadPlannedEncounters(),
        localStore.loadActiveBattle(),
      ]);
      if (!mounted) return;

      hydrateCustomSpellDict(loadedCustomSpells);
      setCustomSpells(loadedCustomSpells);
      setMonsterTemplates(loadedMonsters);
      setPlannedEncounters(loadedEncounters);
      setActiveBattle(loadedBattle);
      setSpellDbVersion((v) => v + 1);
      setCharacters(chars);
      if (chars.length > 0) {
        setActiveCharacterKey(chars[0].characterKey);
      }
      setVisualProfiles(profiles);
      setResourcesMap(
        Object.fromEntries(resources.map((r) => [r.characterKey, r]))
      );

      let sessions = loadedSessions;
      if (sessions.length === 0) {
        const initial = createDefaultFightSession("Session 1 - Current Fight");
        await localStore.saveFightSession(initial);
        sessions = [initial];
      }
      setFightSessions(sessions);

      const savedActiveId = localStore.getActiveSessionId();
      const chosenSession =
        sessions.find((s) => s.id === savedActiveId) ?? sessions[0];
      setActiveSessionId(chosenSession.id);
      localStore.setActiveSessionId(chosenSession.id);

      if (chosenSession.events.length > 0) {
        setLatestEventId(
          chosenSession.events[chosenSession.events.length - 1].id
        );
      }

      setPendingSaves(saves);
      setAssignments(loadedAssignments);
      suppressNextAutoSyncRef.current = true;
      setHasHydrated(true);

      // Pull live AoN spells, feat actions & bestiary monsters from Supabase (non-blocking)
      void syncAonCatalogFromSupabase().then(
        ({ spellsLoaded, actionsLoaded, monstersLoaded }) => {
          if (mounted && (spellsLoaded > 0 || actionsLoaded > 0 || monstersLoaded > 0)) {
            setSpellDbVersion((v) => v + 1);
          }
        }
      );
    }
    void hydrate();
    return () => {
      mounted = false;
    };
  }, []);

  // Register OBR token context menu, movement tracker & custom AoE tool when ready
  useEffect(() => {
    if (!obr.isReady) return;

    let cleanupContextMenu: (() => void) | undefined;
    let cleanupAoeTool: (() => void) | undefined;
    let cleanupMovementTracker: (() => void) | undefined;

    void registerCombatContextMenu((target) => {
      setSelectedTarget(target);
      setActiveTab("combat");
    }).then((cleanup) => {
      cleanupContextMenu = cleanup;
    });

    void registerMovementTracker((movement) => {
      setPendingMovements((prev) => ({
        ...prev,
        [movement.tokenId]: movement,
      }));
    }).then((cleanup) => {
      cleanupMovementTracker = cleanup;
    });

    void registerAoeTool({
      playerId: obr.playerId,
      isGm,
      onPreviewUpdate: setAoePreview,
      onToolActiveChange: setIsAoeToolActive,
      onAreaCaptured: (captured) => {
        setCapturedArea(captured);
        setActiveTab("combat");
      },
      onCastCommitted: (payload, actionCost) => {
        const key = payload.casterCharacterKey || "default";
        setTurnEconomyByChar((prev) => {
          const cur = prev[key] ?? createFreshTurnEconomy();
          return {
            ...prev,
            [key]: {
              ...cur,
              actionsUsed: spendActionPips(cur.actionsUsed, actionCost),
            },
          };
        });
      },
    }).then((cleanup) => {
      cleanupAoeTool = cleanup;
    });

    return () => {
      cleanupContextMenu?.();
      cleanupMovementTracker?.();
      cleanupAoeTool?.();
      void clearAllCastFlashes();
    };
  }, [obr.isReady, obr.playerId, isGm]);

  // 1-click Map Token Target Picking: clicking ANY character token (monster, NPC, or ally)
  // on the Owlbear map immediately selects it as the active target for Strike / Spell!
  useEffect(() => {
    if (!obr.isReady || !obr.selectedTokenId) return;
    const pool = isGm ? obr.gmSceneTokens : obr.sceneTokens;
    const matched = pool.find((t) => t.id === obr.selectedTokenId);
    if (!matched) return;
    setSelectedTarget(matched);
  }, [obr.isReady, obr.selectedTokenId, isGm, obr.gmSceneTokens, obr.sceneTokens]);

  const appendEventToActiveSession = useCallback((event: CombatEvent) => {
    setLatestEventId(event.id);
    setFightSessions((prev) => {
      const targetId = latestRef.current.activeSessionId || prev[0]?.id;
      if (!targetId) {
        const fresh = createDefaultFightSession("Session 1 - Current Fight", [event]);
        void localStore.saveFightSession(fresh);
        setActiveSessionId(fresh.id);
        localStore.setActiveSessionId(fresh.id);
        return [fresh];
      }

      return prev.map((session) => {
        if (session.id !== targetId) return session;
        if (session.events.some((e) => e.id === event.id)) return session;
        const updated: FightSession = {
          ...session,
          updatedAt: Date.now(),
          events: [...session.events, event],
        };
        void localStore.saveFightSession(updated);
        return updated;
      });
    });
  }, []);

  const pushPlayerSheets = useCallback(
    async (playerId: string, playerName: string, sheets: CharacterSheet[]) => {
      const keySet = new Set(sheets.map((s) => s.characterKey));
      const profiles = latestRef.current.visualProfiles.filter((vp) =>
        keySet.has(vp.characterKey)
      );
      await broadcastPlayerSheetAssigned({
        targetPlayerId: playerId,
        targetPlayerName: playerName,
        sheets,
        visualProfiles: profiles,
      });
    },
    []
  );

  const autoApplyCombatEventToBattle = useCallback(
    (
      event: CombatEvent
    ): {
      previousBattle: ActiveBattleState;
      summary: string;
      iwrBreakdown?: string;
    } | null => {
      if (!isGm) return null;
      if (autoAppliedEventIdsRef.current.has(event.id)) return null;
      const cur = latestRef.current.activeBattle;
      if (
        !cur ||
        cur.status !== "active" ||
        cur.id.startsWith("connector:") ||
        cur.visibility.autoApplyCombatOutcomes === false
      ) {
        return null;
      }
      if (!event.targetTokenId && (!event.targetName || event.targetName === "Unselected Target")) {
        return null;
      }

      let targetIdx = -1;
      if (event.targetTokenId) {
        targetIdx = cur.combatants.findIndex(
          (c) => c.linkedTokenId === event.targetTokenId
        );
      }
      if (targetIdx < 0 && event.targetName) {
        const lower = event.targetName.trim().toLowerCase();
        targetIdx = cur.combatants.findIndex(
          (c) => c.name.trim().toLowerCase() === lower
        );
      }
      if (targetIdx < 0) return null;

      const target = cur.combatants[targetIdx];
      const tplPool = new Map<string, MonsterTemplate>();
      for (const m of getBestiaryTemplates()) tplPool.set(m.id, m);
      for (const m of latestRef.current.monsterTemplates) tplPool.set(m.id, m);
      const tpl = target.monsterTemplateId
        ? tplPool.get(target.monsterTemplateId)
        : undefined;

      const isSaveBased = Boolean(
        event.saveType &&
          event.saveType !== "None" &&
          event.saveType !== "Spell Attack"
      );
      const canApplyDamage = shouldAutoApplyDamage({
        kind: event.kind,
        degree: event.degree,
        isSaveBased,
      });

      const resolved = resolveAutoOutcomeForCombatant({
        combatant: target,
        template: tpl,
        rawDamage: canApplyDamage ? event.damage : undefined,
        damageType: event.damageType,
        traits: event.attackTraits,
        conditions: event.conditions,
        persistentDamage: event.persistentDamage,
      });

      const hpChanged = resolved.updatedCombatant.currentHp !== target.currentHp;
      const changed =
        hpChanged ||
        resolved.iwr.immune ||
        resolved.addedConditions.length > 0 ||
        resolved.addedPersistent.length > 0;
      if (!changed) return null;

      autoAppliedEventIdsRef.current.add(event.id);
      if (autoAppliedEventIdsRef.current.size > 100) {
        const first = autoAppliedEventIdsRef.current.values().next().value;
        if (first) autoAppliedEventIdsRef.current.delete(first);
      }

      const nextBattle: ActiveBattleState = {
        ...cur,
        combatants: cur.combatants.map((c, i) =>
          i === targetIdx ? resolved.updatedCombatant : c
        ),
        updatedAt: Date.now(),
      };
      persistAndSyncBattleRef.current(nextBattle);
      return {
        previousBattle: cur,
        summary: resolved.summaryText,
        iwrBreakdown: resolved.iwr.breakdown,
      };
    },
    [isGm]
  );

  const autoApplyRef = useRef(autoApplyCombatEventToBattle);
  autoApplyRef.current = autoApplyCombatEventToBattle;
  useEffect(() => {
    if (!obr.isReady) return;

    const unsubSaveReq = subscribeSaveRequested((payload) => {
      if (!isGm) return;
      setPendingSaves((prev) => {
        if (prev.some((p) => p.id === payload.id)) return prev;
        void localStore.savePendingSave(payload);
        return [...prev, payload];
      });
    });

    const unsubSaveRes = subscribeSaveResolved((resolved) => {
      if (!isGm) return;
      setPendingSaves((prev) => prev.filter((p) => p.id !== resolved.requestId));
      void localStore.deletePendingSave(resolved.requestId);
    });

    const unsubCombat = subscribeCombatEvent((event) => {
      setLatestEventId(event.id);
      if (!isGm) return;
      const applied = autoApplyRef.current(event);
      const enrichedEvent: CombatEvent = applied?.iwrBreakdown
        ? { ...event, iwrSummary: applied.iwrBreakdown }
        : event;
      appendEventToActiveSession(enrichedEvent);
      if (applied) {
        setUndoStack((prev) =>
          pushUndoEntry(prev, {
            id: crypto.randomUUID(),
            label: `${event.actorName}: ${event.actionName}`,
            timestamp: Date.now(),
            eventId: event.id,
            sessionId: latestRef.current.activeSessionId,
            previousBattle: applied.previousBattle,
          })
        );
        setUndoToast(`Auto-applied · ${applied.summary}`);
      }
    });

    // Every connected client (GM & Players) renders temporary room-wide AoE cast flashes locally
    const unsubCastFlash = subscribeCastFlash((payload) => {
      void renderCastFlash(payload);
    });

    // Player receives ONLY the sheet(s) (PC + pets/companions) assigned to them by the GM
    const unsubSheetAssigned = subscribePlayerSheetAssigned((payload) => {
      if (isGm) return;
      const matchesId = payload.targetPlayerId === obr.playerId;
      const matchesName =
        payload.targetPlayerName.trim().toLowerCase() ===
        obr.playerName.trim().toLowerCase();
      if (!matchesId && !matchesName) return;

      const nextSheets = payload.sheets ?? [];
      setCharacters(nextSheets);
      void localStore.replaceCharacters(nextSheets);

      setActiveCharacterKey((prev) => {
        if (nextSheets.some((s) => s.characterKey === prev)) return prev;
        return nextSheets[0]?.characterKey ?? "";
      });

      if (payload.visualProfiles && payload.visualProfiles.length > 0) {
        setVisualProfiles((prev) => {
          const map = new Map(prev.map((p) => [p.characterKey, p]));
          for (const vp of payload.visualProfiles) {
            map.set(vp.characterKey, vp);
            void localStore.saveVisualProfile(vp);
          }
          return Array.from(map.values());
        });
      }

      if (nextSheets.length > 0) {
        setGmSyncNotice(
          `GM synced ${nextSheets.map((s) => s.name).join(" + ")}.`
        );
      } else {
        setGmSyncNotice(null);
      }
    });

    // GM automatically replies when a Player opens the extension and requests their assigned sheets
    const unsubSyncReq = subscribeSheetSyncRequest((req) => {
      if (!isGm) return;
      const { assignments: curAssigns, characters: curChars } = latestRef.current;
      const match =
        curAssigns.find((a) => a.playerId === req.playerId) ??
        curAssigns.find(
          (a) =>
            a.playerName.trim().toLowerCase() === req.playerName.trim().toLowerCase()
        );
      if (!match) return;

      const assignedSheets = match.characterKeys
        .map((key) => curChars.find((c) => c.characterKey === key))
        .filter((c): c is CharacterSheet => Boolean(c));

      if (match.playerId !== req.playerId) {
        const upgraded: PlayerSheetAssignment = {
          playerId: req.playerId,
          playerName: req.playerName,
          characterKeys: match.characterKeys,
          updatedAt: Date.now(),
        };
        setAssignments((prev) => [
          ...prev.filter(
            (a) => a.playerId !== match.playerId && a.playerId !== req.playerId
          ),
          upgraded,
        ]);
        void localStore.deleteAssignment(match.playerId);
        void localStore.saveAssignment(upgraded);
      }

      void pushPlayerSheets(req.playerId, req.playerName, assignedSheets);
    });

    const unsubVitals = subscribePcVitalsPatch((patch) => {
      if (patch.senderPlayerId === obr.playerId) return;
      if (connectorRef.current.isConnected) return;
      setCharacters((prev) => {
        let changed = false;
        const next = prev.map((c) => {
          if (c.characterKey !== patch.characterKey) return c;
          changed = true;
          const merged: CharacterSheet = {
            ...c,
            ...(patch.currentHp !== undefined ? { currentHp: patch.currentHp } : {}),
            ...(patch.shield !== undefined ? { shield: patch.shield } : {}),
            ...(patch.activeConditions !== undefined
              ? { activeConditions: patch.activeConditions }
              : {}),
            ...(patch.persistentDamage !== undefined
              ? { persistentDamage: patch.persistentDamage }
              : {}),
            ...(patch.dying !== undefined ? { dying: patch.dying } : {}),
            ...(patch.wounded !== undefined ? { wounded: patch.wounded } : {}),
            ...(patch.heroPoints !== undefined ? { heroPoints: patch.heroPoints } : {}),
          };
          void localStore.saveCharacter(merged);
          return merged;
        });
        return changed ? next : prev;
      });
      // Keep active battle PC combatant vitals synced when a player edits HP/conditions & re-broadcast BATTLE_SYNC
      setActiveBattle((prevBattle) => {
        if (
          !prevBattle ||
          prevBattle.status !== "active" ||
          prevBattle.id.startsWith("connector:")
        ) {
          return prevBattle;
        }
        let touched = false;
        const matchedSheet = latestRef.current.characters.find(
          (ch) => ch.characterKey === patch.characterKey
        );
        const nextCombatants = prevBattle.combatants.map((c) => {
          if (c.side !== "pc" || c.characterKey !== patch.characterKey) return c;
          touched = true;
          const nextHp =
            patch.currentHp !== undefined ? patch.currentHp : c.currentHp;
          const effectiveDying =
            patch.dying !== undefined ? patch.dying : matchedSheet?.dying ?? 0;
          return {
            ...c,
            currentHp: nextHp,
            isDefeated:
              nextHp !== undefined && nextHp <= 0 && effectiveDying >= 4,
            ...(patch.activeConditions !== undefined
              ? { activeConditions: patch.activeConditions }
              : {}),
            ...(patch.persistentDamage !== undefined
              ? { persistentDamage: patch.persistentDamage }
              : {}),
          };
        });
        if (!touched) return prevBattle;
        const updated = { ...prevBattle, combatants: nextCombatants, updatedAt: Date.now() };
        void localStore.saveActiveBattle(updated);
        if (isGm) {
          void broadcastBattleSync(buildPlayerBattleSnapshot(updated));
        }
        return updated;
      });
    });

    const unsubBattleSync = subscribeBattleSync((snapshot) => {
      if (!isGm && !connectorRef.current.isConnected) {
        setPlayerBattleSnapshot(snapshot);
      }
    });

    const unsubBattleSyncReq = subscribeBattleSyncRequest(() => {
      if (!isGm) return;
      const cur = latestRef.current.activeBattle;
      if (cur?.id.startsWith("connector:")) return;
      const snap = buildPlayerBattleSnapshot(cur);
      void broadcastBattleSync(snap);
    });

    const unsubPlayerInit = subscribePlayerInitiativeSubmit((payload) => {
      if (!isGm) return;
      if (!Number.isFinite(payload.initiative)) return;
      const initVal = Math.round(payload.initiative);
      pendingPlayerInitiativesRef.current[payload.characterKey] = initVal;

      const cur = latestRef.current.activeBattle;
      if (cur?.id.startsWith("connector:")) return;
      if (cur && (cur.status === "prep" || cur.status === "active")) {
        const { battle: updated, matchedName } = applyPlayerInitiativeToBattle(cur, {
          characterKey: payload.characterKey,
          characterName: payload.characterName,
          initiative: initVal,
        });
        if (matchedName) {
          persistAndSyncBattleRef.current(updated);
          setUndoToast(`🎲 ${matchedName} set Initiative to ${initVal}.`);
        }
      } else {
        setUndoToast(
          `🎲 ${payload.characterName} pre-rolled Initiative ${initVal} (will apply on Start Fight).`
        );
      }
    });

    const unsubPlayerEndTurn = subscribePlayerEndTurn((payload) => {
      if (!isGm) return;
      const cur = latestRef.current.activeBattle;
      if (!cur || cur.status !== "active" || cur.id.startsWith("connector:")) {
        return;
      }
      const active = cur.combatants[cur.activeTurnIndex];
      if (!active || active.side !== "pc") return;
      const matches =
        (active.characterKey && active.characterKey === payload.characterKey) ||
        active.name.trim().toLowerCase() ===
          payload.characterName.trim().toLowerCase();
      if (!matches) return;
      advanceTurnRef.current(1);
    });

    if (!isGm) {
      void broadcastSheetSyncRequest({
        playerId: obr.playerId,
        playerName: obr.playerName,
      });
      void broadcastBattleSyncRequest({ playerId: obr.playerId });
    }

    return () => {
      unsubSaveReq();
      unsubSaveRes();
      unsubCombat();
      unsubCastFlash();
      unsubSheetAssigned();
      unsubSyncReq();
      unsubVitals();
      unsubBattleSync();
      unsubBattleSyncReq();
      unsubPlayerInit();
      unsubPlayerEndTurn();
    };
  }, [
    obr.isReady,
    obr.playerId,
    obr.playerName,
    isGm,
    pushPlayerSheets,
    appendEventToActiveSession,
  ]);

  const buildCampaignBackup = useCallback((): CampaignBackupDocument => {
    const cur = latestRef.current;
    return {
      schema: "pf2e-flow-campaign-backup/v1",
      exportedAt: new Date().toISOString(),
      activeSessionId: cur.activeSessionId,
      characters: cur.characters,
      visualProfiles: cur.visualProfiles,
      assignments: cur.assignments,
      customSpells: cur.customSpells,
      fightSessions: cur.fightSessions,
      monsterTemplates: cur.monsterTemplates,
      plannedEncounters: cur.plannedEncounters,
      activeBattle: cur.activeBattle,
    };
  }, []);

  const handleRestoreCampaignBackup = useCallback(
    async (backup: CampaignBackupDocument) => {
      suppressNextAutoSyncRef.current = true;
      const sessionsToStore =
        backup.fightSessions.length > 0
          ? backup.fightSessions
          : [createDefaultFightSession("Session 1 - Current Fight")];
      const nextActiveId =
        sessionsToStore.find((s) => s.id === backup.activeSessionId)?.id ??
        sessionsToStore[0].id;

      const normalizedBackup: CampaignBackupDocument = {
        ...backup,
        activeSessionId: nextActiveId,
        fightSessions: sessionsToStore,
      };

      await localStore.restoreCampaignBackup(normalizedBackup);

      hydrateCustomSpellDict(normalizedBackup.customSpells);
      setCustomSpells(normalizedBackup.customSpells);
      setSpellDbVersion((v) => v + 1);
      setCharacters(normalizedBackup.characters);
      setActiveCharacterKey(normalizedBackup.characters[0]?.characterKey ?? "");
      setVisualProfiles(normalizedBackup.visualProfiles);
      setAssignments(normalizedBackup.assignments);
      setFightSessions(sessionsToStore);
      setActiveSessionId(nextActiveId);
      localStore.setActiveSessionId(nextActiveId);
      setMonsterTemplates(normalizedBackup.monsterTemplates ?? []);
      setPlannedEncounters(normalizedBackup.plannedEncounters ?? []);
      setActiveBattle(normalizedBackup.activeBattle ?? null);
    },
    []
  );

  // Manual Cloud Push / Pull
  const handlePushToCloud = useCallback(async () => {
    setCloudError(null);
    setIsCloudBusy(true);
    try {
      const backup = buildCampaignBackup();
      const res = await pushCampaignToCloud(cloudCampaignCode, backup);
      setLastCloudSyncedAt(new Date(res.updatedAt).getTime() || Date.now());
    } catch (err) {
      setCloudError(
        err instanceof Error ? err.message : "Failed to push campaign to cloud."
      );
    } finally {
      setIsCloudBusy(false);
    }
  }, [buildCampaignBackup, cloudCampaignCode]);

  const handlePullFromCloud = useCallback(async () => {
    setCloudError(null);
    setIsCloudBusy(true);
    try {
      const fetched = await pullCampaignFromCloud(cloudCampaignCode);
      if (!fetched) {
        throw new Error(
          `No cloud campaign found for code "${cloudCampaignCode.trim()}".`
        );
      }
      await handleRestoreCampaignBackup(fetched.backup);
      setLastCloudSyncedAt(
        fetched.updatedAt ? new Date(fetched.updatedAt).getTime() : Date.now()
      );
    } catch (err) {
      setCloudError(
        err instanceof Error ? err.message : "Failed to pull campaign from cloud."
      );
    } finally {
      setIsCloudBusy(false);
    }
  }, [cloudCampaignCode, handleRestoreCampaignBackup]);

  // Debounced 2-second Cloud Auto-Sync on GM campaign state changes
  useEffect(() => {
    if (!hasHydrated || !isGm || !autoSyncEnabled || !isCloudSyncConfigured()) {
      return;
    }
    if (cloudCampaignCode.trim().length < 4) return;

    if (suppressNextAutoSyncRef.current) {
      suppressNextAutoSyncRef.current = false;
      return;
    }

    const timer = setTimeout(() => {
      void pushCampaignToCloud(cloudCampaignCode, buildCampaignBackup())
        .then((res) => {
          setCloudError(null);
          setLastCloudSyncedAt(new Date(res.updatedAt).getTime() || Date.now());
        })
        .catch((err) => {
          setCloudError(
            err instanceof Error ? err.message : "Auto-sync failed."
          );
        });
    }, 2000);

    return () => clearTimeout(timer);
  }, [
    hasHydrated,
    isGm,
    autoSyncEnabled,
    cloudCampaignCode,
    characters,
    visualProfiles,
    assignments,
    customSpells,
    fightSessions,
    activeSessionId,
    monsterTemplates,
    plannedEncounters,
    activeBattle,
    buildCampaignBackup,
  ]);

  const handleChangeCloudCode = useCallback((code: string) => {
    setCloudCampaignCode(code);
    saveCampaignCode(code);
  }, []);

  const handleToggleAutoSync = useCallback((enabled: boolean) => {
    setAutoSyncEnabled(enabled);
    saveAutoSyncEnabled(enabled);
  }, []);

  const visiblePlayerSheets = useMemo(() => {
    if (isGm) return characters;
    if (obr.isObrAvailable) return characters;
    const myAssign =
      assignments.find((a) => a.playerId === obr.playerId) ??
      assignments.find(
        (a) => a.playerName.toLowerCase() === obr.playerName.toLowerCase()
      );
    if (!myAssign) return characters;
    return myAssign.characterKeys
      .map((k) => characters.find((c) => c.characterKey === k))
      .filter((c): c is CharacterSheet => Boolean(c));
  }, [isGm, obr.isObrAvailable, obr.playerId, obr.playerName, assignments, characters]);

  const activeCharacter = useMemo(() => {
    const pool = isGm ? characters : visiblePlayerSheets;
    return (
      pool.find((c) => c.characterKey === activeCharacterKey) ?? pool[0] ?? null
    );
  }, [isGm, characters, visiblePlayerSheets, activeCharacterKey]);

  const fog = useFogOfWar({
    isGm,
    isObrReady: obr.isReady,
    playerId: obr.playerId,
    playerName: obr.playerName,
    roomId: obr.roomId ?? "standalone",
    characters,
    playerOwnedSheets: visiblePlayerSheets,
    activeBattle,
  });

  const activeFightSession = useMemo(
    () =>
      fightSessions.find((s) => s.id === activeSessionId) ??
      fightSessions[0] ??
      null,
    [fightSessions, activeSessionId]
  );

  const activePendingMovement = useMemo<PendingMovement | null>(() => {
    if (activeCharacter?.linkedTokenId) {
      return pendingMovements[activeCharacter.linkedTokenId] ?? null;
    }
    const all = Object.values(pendingMovements);
    if (all.length === 0) return null;
    return all.sort((a, b) => b.timestamp - a.timestamp)[0];
  }, [activeCharacter?.linkedTokenId, pendingMovements]);

  const handleClearActiveMovement = useCallback(() => {
    if (!activePendingMovement) return;
    setPendingMovements((prev) => {
      const next = { ...prev };
      delete next[activePendingMovement.tokenId];
      return next;
    });
  }, [activePendingMovement]);

  const activeVisualProfile = useMemo(() => {
    if (!activeCharacter) return null;
    return (
      visualProfiles.find(
        (vp) => vp.characterKey === activeCharacter.characterKey
      ) ?? null
    );
  }, [visualProfiles, activeCharacter]);

  const activeResources: SessionResources = useMemo(() => {
    const key = activeCharacter?.characterKey ?? "";
    if (!key) {
      return { characterKey: "", expendedSlots: {}, expendedFocusPoints: 0 };
    }
    return (
      resourcesMap[key] ?? {
        characterKey: key,
        expendedSlots: {},
        expendedFocusPoints: 0,
      }
    );
  }, [resourcesMap, activeCharacter]);

  // Fight Session Management (keeps characters, visual profiles, and spell slots intact)
  const handleSelectActiveSession = useCallback((sessionId: string) => {
    setActiveSessionId(sessionId);
    localStore.setActiveSessionId(sessionId);
  }, []);

  const handleCreateFightSession = useCallback((name: string, setting?: string) => {
    const fresh = createDefaultFightSession(name, [], setting);
    setFightSessions((prev) => [fresh, ...prev]);
    setActiveSessionId(fresh.id);
    localStore.setActiveSessionId(fresh.id);
    void localStore.saveFightSession(fresh);
  }, []);

  const handleClearSessionEvents = useCallback((sessionId: string) => {
    setFightSessions((prev) =>
      prev.map((s) => {
        if (s.id !== sessionId) return s;
        const cleared: FightSession = {
          ...s,
          updatedAt: Date.now(),
          events: [],
        };
        void localStore.saveFightSession(cleared);
        return cleared;
      })
    );
  }, []);

  const handleDeleteSession = useCallback(
    (sessionId: string) => {
      setFightSessions((prev) => {
        const remaining = prev.filter((s) => s.id !== sessionId);
        if (remaining.length === 0) {
          const fallback = createDefaultFightSession("Session 1 - Current Fight");
          void localStore.saveFightSession(fallback);
          setActiveSessionId(fallback.id);
          localStore.setActiveSessionId(fallback.id);
          return [fallback];
        }
        if (sessionId === activeSessionId) {
          setActiveSessionId(remaining[0].id);
          localStore.setActiveSessionId(remaining[0].id);
        }
        return remaining;
      });
      void localStore.deleteFightSession(sessionId);
    },
    [activeSessionId]
  );

  const handleImportCharacter = useCallback((sheet: CharacterSheet) => {
    setCharacters((prev) => {
      const idx = prev.findIndex((c) => c.characterKey === sheet.characterKey);
      if (idx >= 0) {
        const copy = [...prev];
        copy[idx] = sheet;
        return copy;
      }
      return [...prev, sheet];
    });
    setActiveCharacterKey((prev) => prev || sheet.characterKey);
    void localStore.saveCharacter(sheet);
  }, []);

  const handleSetTargetConcealment = useCallback(
    (tokenId: string, level: TargetConcealment | null) => {
      setFightSessions((prev) =>
        prev.map((s) => {
          if (s.id !== activeSessionId) return s;
          const nextMap = { ...(s.targetConcealment ?? {}) };
          if (level === null) {
            delete nextMap[tokenId];
          } else {
            nextMap[tokenId] = level;
          }
          const updated: FightSession = {
            ...s,
            targetConcealment: nextMap,
            updatedAt: Date.now(),
          };
          void localStore.saveFightSession(updated);
          return updated;
        })
      );
    },
    [activeSessionId]
  );

  const handleUpdateCharacter = useCallback(
    (sheet: CharacterSheet) => {
      const prevSheet = latestRef.current.characters.find(
        (c) => c.characterKey === sheet.characterKey
      );
      setCharacters((prev) =>
        prev.map((c) => (c.characterKey === sheet.characterKey ? sheet : c))
      );
      void localStore.saveCharacter(sheet);
      const normalizedConds = normalizeConditions(sheet.activeConditions);

      // In Hub mode, players send their own PC mutations directly to Hub (never over OBR.broadcast).
      const conn = connectorRef.current;
      if (!isGm && conn.isConnected) {
        const fs = conn.fightState;
        if (fs && prevSheet) {
          const myPc = fs.combatants.find(
            (c) =>
              c.kind === "pc" &&
              (c.isOwnedByMe ||
                (c.characterId &&
                  (c.characterId === sheet.characterKey ||
                    c.characterId === sheet.id)) ||
                c.name.trim().toLowerCase() === sheet.name.trim().toLowerCase())
          );
          if (myPc) {
            const hpDelta = Math.round(sheet.currentHp - prevSheet.currentHp);
            if (hpDelta !== 0) {
              void conn.sendCommand({
                type: "APPLY_HP_DELTA",
                fightId: fs.fightId,
                combatantId: myPc.id,
                delta: hpDelta,
              });
            }
            const condCmds = diffConditionCommands(
              fs.fightId,
              myPc.id,
              prevSheet.activeConditions,
              normalizedConds
            );
            for (const cmd of condCmds) {
              void conn.sendCommand(cmd);
            }
          }
        }
        return;
      }

      if (conn.isConnected && latestRef.current.activeBattle?.id.startsWith("connector:")) {
        return;
      }

      void broadcastPcVitalsPatch({
        characterKey: sheet.characterKey,
        senderPlayerId: obr.playerId,
        currentHp: sheet.currentHp,
        shield: sheet.shield,
        activeConditions: normalizedConds,
        persistentDamage: sheet.persistentDamage ?? [],
        dying: sheet.dying ?? 0,
        wounded: sheet.wounded ?? 0,
        heroPoints: sheet.heroPoints ?? 1,
        updatedAt: Date.now(),
      });
      // Mirror PC vitals edits into activeBattle and re-broadcast BATTLE_SYNC for GM (standalone only)
      if (isGm) {
        setActiveBattle((prevBattle) => {
          if (
            !prevBattle ||
            prevBattle.status !== "active" ||
            prevBattle.id.startsWith("connector:")
          ) {
            return prevBattle;
          }
          let touched = false;
          const nextCombatants = prevBattle.combatants.map((c) => {
            if (c.side !== "pc" || c.characterKey !== sheet.characterKey) return c;
            touched = true;
            return {
              ...c,
              currentHp: sheet.currentHp,
              ac: sheet.ac,
              maxHp: sheet.maxHp,
              activeConditions: normalizedConds,
              persistentDamage: sheet.persistentDamage ?? [],
              isDefeated: sheet.currentHp <= 0 && (sheet.dying ?? 0) >= 4,
            };
          });
          if (!touched) return prevBattle;
          const updated = {
            ...prevBattle,
            combatants: nextCombatants,
            updatedAt: Date.now(),
          };
          void localStore.saveActiveBattle(updated);
          void broadcastBattleSync(buildPlayerBattleSnapshot(updated));
          return updated;
        });
      }
    },
    [obr.playerId, isGm]
  );

  const handleDeleteCharacter = useCallback((characterKey: string) => {
    setCharacters((prev) => prev.filter((c) => c.characterKey !== characterKey));
    setActiveCharacterKey((prev) => (prev === characterKey ? "" : prev));
    void localStore.deleteCharacter(characterKey);

    setAssignments((prev) =>
      prev.map((a) => {
        if (!a.characterKeys.includes(characterKey)) return a;
        const updated: PlayerSheetAssignment = {
          ...a,
          characterKeys: a.characterKeys.filter((k) => k !== characterKey),
          updatedAt: Date.now(),
        };
        void localStore.saveAssignment(updated);
        return updated;
      })
    );
  }, []);

  const handleSaveVisualProfile = useCallback((profile: VisualProfile) => {
    setVisualProfiles((prev) => {
      const idx = prev.findIndex((p) => p.characterKey === profile.characterKey);
      if (idx >= 0) {
        const copy = [...prev];
        copy[idx] = profile;
        return copy;
      }
      return [...prev, profile];
    });
    void localStore.saveVisualProfile(profile);
  }, []);

  const handleUpdatePlayerAssignment = useCallback(
    (playerId: string, playerName: string, characterKeys: string[] | null) => {
      if (characterKeys === null) {
        setAssignments((prev) => prev.filter((a) => a.playerId !== playerId));
        void localStore.deleteAssignment(playerId);
        return;
      }
      const next: PlayerSheetAssignment = {
        playerId,
        playerName,
        characterKeys,
        updatedAt: Date.now(),
      };
      setAssignments((prev) => [
        ...prev.filter((a) => a.playerId !== playerId),
        next,
      ]);
      void localStore.saveAssignment(next);
    },
    []
  );

  const handleRequestSheetFromGm = useCallback(() => {
    void broadcastSheetSyncRequest({
      playerId: obr.playerId,
      playerName: obr.playerName,
    });
  }, [obr.playerId, obr.playerName]);

  const handleUpdateResources = useCallback((next: SessionResources) => {
    setResourcesMap((prev) => ({ ...prev, [next.characterKey]: next }));
    void localStore.saveResources(next);
  }, []);

  const handleLogCombatEvent = useCallback(
    (event: CombatEvent) => {
      const charKey = event.actorCharacterKey;
      const prevEco = turnEconomyByChar[charKey] ?? createFreshTurnEconomy();
      const prevRes: SessionResources = resourcesMap[charKey]
        ? {
            ...resourcesMap[charKey],
            expendedSlots: { ...resourcesMap[charKey].expendedSlots },
          }
        : {
            characterKey: charKey,
            expendedSlots: {},
            expendedFocusPoints: 0,
          };
      const prevChar = latestRef.current.characters.find(
        (c) => c.characterKey === charKey
      );
      const applied = isGm ? autoApplyRef.current(event) : null;
      const finalEvent: CombatEvent = applied?.iwrBreakdown
        ? { ...event, iwrSummary: applied.iwrBreakdown }
        : event;

      setUndoStack((prev) =>
        pushUndoEntry(prev, {
          id: crypto.randomUUID(),
          label: event.actionName,
          timestamp: Date.now(),
          eventId: finalEvent.id,
          sessionId: latestRef.current.activeSessionId,
          characterKey: charKey,
          previousTurnEconomy: prevEco,
          previousResources: prevRes,
          previousCharacter: prevChar,
          previousBattle: applied?.previousBattle,
        })
      );
      setLatestEventId(finalEvent.id);
      if (isGm) {
        appendEventToActiveSession(finalEvent);
        if (applied) {
          setUndoToast(`Auto-applied · ${applied.summary}`);
        }
      }
      void broadcastCombatEvent(finalEvent);
    },
    [isGm, appendEventToActiveSession, turnEconomyByChar, resourcesMap]
  );

  const handleResolveSave = useCallback(
    (request: SaveRequestPayload, outcomes: SaveTargetOutcome[]) => {
      const conditions = outcomes
        .map((o) => o.condition)
        .filter((c): c is string => Boolean(c));

      const hasCrit = outcomes.some(
        (o) => o.degree === "crit_fail" || o.degree === "crit_success"
      );

      const casterSheet =
        latestRef.current.characters.find(
          (c) => c.characterKey === request.casterCharacterKey
        ) ?? null;
      const casterConditions = getEffectiveConditions(casterSheet);
      const casterMove = casterSheet?.linkedTokenId
        ? pendingMovements[casterSheet.linkedTokenId]
        : undefined;

      // Automatically apply all resolved AoE outcomes (IWR-adjusted damage, conditions, persistent dmg) to Active Battle
      let previousBattleSnapshot: ActiveBattleState | undefined;
      const appliedSummaries: string[] = [];
      const curBattle = latestRef.current.activeBattle;
      if (
        isGm &&
        curBattle &&
        curBattle.status === "active" &&
        !curBattle.id.startsWith("connector:") &&
        curBattle.visibility.autoApplyCombatOutcomes !== false &&
        outcomes.length > 0
      ) {
        const tplPool = new Map<string, MonsterTemplate>();
        for (const m of getBestiaryTemplates()) tplPool.set(m.id, m);
        for (const m of latestRef.current.monsterTemplates) tplPool.set(m.id, m);

        let workingCombatants = [...curBattle.combatants];
        let anyTouched = false;

        for (const out of outcomes) {
          let idx = workingCombatants.findIndex(
            (c) => c.linkedTokenId === out.tokenId
          );
          if (idx < 0 && out.tokenName) {
            const lower = out.tokenName.trim().toLowerCase();
            idx = workingCombatants.findIndex(
              (c) => c.name.trim().toLowerCase() === lower
            );
          }
          if (idx < 0) continue;

          const target = workingCombatants[idx];
          const tpl = target.monsterTemplateId
            ? tplPool.get(target.monsterTemplateId)
            : undefined;
          const condList = out.condition
            ? out.condition
                .split(",")
                .map((s) => s.trim())
                .filter(Boolean)
            : [];
          const resolved = resolveAutoOutcomeForCombatant({
            combatant: target,
            template: tpl,
            rawDamage: out.damage,
            damageType: request.damageType,
            traits: ["area"],
            conditions: condList,
            persistentDamage: out.persistentDamage,
            // GmSaveQueue already calculated IWR when rawDamage was set
            skipIwr: out.rawDamage !== undefined,
          });
          workingCombatants[idx] = resolved.updatedCombatant;
          anyTouched = true;
          if (out.iwrNote) {
            appliedSummaries.push(`${target.name}: ${out.iwrNote}`);
          } else if (
            resolved.updatedCombatant.currentHp !== target.currentHp ||
            resolved.addedConditions.length > 0 ||
            resolved.addedPersistent.length > 0
          ) {
            appliedSummaries.push(resolved.summaryText);
          }
        }

        if (anyTouched) {
          previousBattleSnapshot = curBattle;
          persistAndSyncBattleRef.current({
            ...curBattle,
            combatants: workingCombatants,
            updatedAt: Date.now(),
          });
        }
      }

      const event: CombatEvent = {
        id: crypto.randomUUID(),
        timestamp: Date.now(),
        kind: "aoe_save_resolved",
        actorCharacterKey: request.casterCharacterKey,
        actorName: request.casterName,
        actionName: request.spellName,
        damage: request.rolledDamage,
        damageType: request.damageType,
        saveType: request.saveType,
        saveDc: request.saveDc,
        conditions: conditions.length > 0 ? conditions : undefined,
        iwrSummary:
          appliedSummaries.length > 0 ? appliedSummaries.join("; ") : undefined,
        spatialSummary: request.spatialSummary,
        saveOutcomes: outcomes,
        movementContext: casterMove?.summary,
        actorConditions:
          casterConditions.length > 0 ? casterConditions : undefined,
        isHighlight: hasCrit || outcomes.length >= 2,
      };

      if (casterMove) {
        setPendingMovements((prev) => {
          const next = { ...prev };
          delete next[casterMove.tokenId];
          return next;
        });
      }

      setPendingSaves((prev) => prev.filter((p) => p.id !== request.id));
      void localStore.deletePendingSave(request.id);

      setUndoStack((prev) =>
        pushUndoEntry(prev, {
          id: crypto.randomUUID(),
          label: `${request.spellName} (GM Save)`,
          timestamp: Date.now(),
          eventId: event.id,
          sessionId: latestRef.current.activeSessionId,
          previousBattle: previousBattleSnapshot,
          restoredPendingSave: request,
        })
      );
      setLatestEventId(event.id);
      if (isGm) {
        appendEventToActiveSession(event);
        if (appliedSummaries.length > 0) {
          setUndoToast(
            `Auto-applied ${request.spellName} · ${appliedSummaries.slice(0, 2).join(" | ")}${
              appliedSummaries.length > 2 ? ` (+${appliedSummaries.length - 2} more)` : ""
            }`
          );
        }
      }
      void broadcastCombatEvent(event);
      void broadcastSaveResolved({
        requestId: request.id,
        resolvedAt: Date.now(),
        resolvedByPlayerId: obr.playerId,
        outcomes,
      });
    },
    [isGm, appendEventToActiveSession, obr.playerId, pendingMovements]
  );

  const handleDismissSave = useCallback((requestId: string) => {
    setPendingSaves((prev) => prev.filter((p) => p.id !== requestId));
    void localStore.deletePendingSave(requestId);
  }, []);

  const handleSaveSpellMetadata = useCallback((entry: StoredSpellMetadata) => {
    upsertCustomSpellInCache(entry);
    setCustomSpells((prev) => {
      const idx = prev.findIndex((s) => s.spellKey === entry.spellKey);
      if (idx >= 0) {
        const copy = [...prev];
        copy[idx] = entry;
        return copy;
      }
      return [...prev, entry];
    });
    setSpellDbVersion((v) => v + 1);
    void localStore.saveCustomSpell(entry);
  }, []);

  const handleQuickTargetSpell = useCallback(
    (spellName: string, rank: number, spellDc: number) => {
      setQuickSpellRequest({ spellName, rank, spellDc });
      setActiveTab("combat");
    },
    []
  );

  const handleUndo = useCallback(() => {
    const { entry, nextStack } = popUndoEntry(undoStack);
    if (!entry) return;
    setUndoStack(nextStack);

    const restoredParts: string[] = [];

    if (entry.eventId) {
      setFightSessions((prev) =>
        prev.map((s) => {
          if (s.id !== entry.sessionId) return s;
          if (!s.events.some((e) => e.id === entry.eventId)) return s;
          const remainingEvents = s.events.filter((e) => e.id !== entry.eventId);
          setLatestEventId(remainingEvents[remainingEvents.length - 1]?.id);
          const updated: FightSession = {
            ...s,
            updatedAt: Date.now(),
            events: remainingEvents,
          };
          void localStore.saveFightSession(updated);
          return updated;
        })
      );
    }

    if (entry.characterKey && entry.previousTurnEconomy) {
      const key = entry.characterKey;
      const eco = entry.previousTurnEconomy;
      setTurnEconomyByChar((prev) => ({ ...prev, [key]: eco }));
      restoredParts.push("restored action pips/MAP");
    }

    if (entry.characterKey && entry.previousResources) {
      const key = entry.characterKey;
      const res = entry.previousResources;
      setResourcesMap((prev) => ({ ...prev, [key]: res }));
      void localStore.saveResources(res);
      restoredParts.push("restored spell/focus resources");
    }

    if (entry.previousCharacter) {
      const sheet = entry.previousCharacter;
      handleUpdateCharacter(sheet);
    }

    if (entry.previousBattle !== undefined) {
      persistAndSyncBattleRef.current(entry.previousBattle);
      restoredParts.push("reverted Battle HP/conditions");
    }

    if (entry.restoredPendingSave) {
      const req = entry.restoredPendingSave;
      setPendingSaves((prev) =>
        prev.some((p) => p.id === req.id) ? prev : [req, ...prev]
      );
      void localStore.savePendingSave(req);
      restoredParts.push("restored to Pending Saves");
    }

    const detail = restoredParts.length > 0 ? ` — ${restoredParts.join(", ")}` : "";
    setUndoToast(`Undid ${entry.label}${detail}`);
  }, [undoStack]);

  useEffect(() => {
    if (!undoToast) return;
    const t = window.setTimeout(() => setUndoToast(null), 3500);
    return () => window.clearTimeout(t);
  }, [undoToast]);

  // Ctrl+Z / Cmd+Z shortcut (disabled while typing inside form controls)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.shiftKey || e.key.toLowerCase() !== "z") {
        return;
      }
      const el = document.activeElement as HTMLElement | null;
      const tag = el?.tagName?.toUpperCase();
      if (
        tag === "INPUT" ||
        tag === "TEXTAREA" ||
        tag === "SELECT" ||
        el?.isContentEditable
      ) {
        return;
      }
      if (undoStack.length > 0) {
        e.preventDefault();
        handleUndo();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [undoStack.length, handleUndo]);

  const allyTokenIds = useMemo(
    () =>
      characters
        .map((c) => c.linkedTokenId)
        .filter((id): id is string => Boolean(id)),
    [characters]
  );

  const handleApplyTenMinRest = useCallback(
    (nextSheet: CharacterSheet, nextResources: SessionResources, summary: string) => {
      handleUpdateCharacter(nextSheet);
      handleUpdateResources(nextResources);
      setTurnEconomyByChar((prev) => ({
        ...prev,
        [nextSheet.characterKey]: createFreshTurnEconomy(),
      }));
      setUndoToast(summary);
    },
    [handleUpdateCharacter, handleUpdateResources]
  );

  const handlePartyTenMinRest = useCallback(
    (refocusAll: boolean) => {
      const updatedSheets: CharacterSheet[] = [];
      const nextResMap: Record<string, SessionResources> = { ...resourcesMap };
      for (const sheet of latestRef.current.characters) {
        const res = nextResMap[sheet.characterKey] ?? {
          characterKey: sheet.characterKey,
          expendedSlots: {},
          expendedFocusPoints: 0,
        };
        const out = applyTenMinuteRest({
          sheet,
          resources: res,
          refocus: refocusAll,
          clearCombatState: true,
        });
        updatedSheets.push(out.sheet);
        nextResMap[sheet.characterKey] = out.resources;
        void localStore.saveCharacter(out.sheet);
        void localStore.saveResources(out.resources);
      }
      setCharacters(updatedSheets);
      setResourcesMap(nextResMap);
      setTurnEconomyByChar({});

      // Push updated sheets to every assigned connected player
      for (const assign of latestRef.current.assignments) {
        const sheetsForPlayer = assign.characterKeys
          .map((k) => updatedSheets.find((s) => s.characterKey === k))
          .filter((s): s is CharacterSheet => Boolean(s));
        if (sheetsForPlayer.length > 0) {
          void pushPlayerSheets(assign.playerId, assign.playerName, sheetsForPlayer);
        }
      }
      setUndoToast(`Party 10-Min Rest applied to ${updatedSheets.length} sheets.`);
    },
    [resourcesMap, pushPlayerSheets]
  );

  const handlePartyDailyPrep = useCallback(() => {
    const updatedSheets: CharacterSheet[] = [];
    const nextResMap: Record<string, SessionResources> = { ...resourcesMap };
    for (const sheet of latestRef.current.characters) {
      const res = nextResMap[sheet.characterKey] ?? {
        characterKey: sheet.characterKey,
        expendedSlots: {},
        expendedFocusPoints: 0,
      };
      const out = applyDailyPrep(sheet, res);
      updatedSheets.push(out.sheet);
      nextResMap[sheet.characterKey] = out.resources;
      void localStore.saveCharacter(out.sheet);
      void localStore.saveResources(out.resources);
    }
    setCharacters(updatedSheets);
    setResourcesMap(nextResMap);
    setTurnEconomyByChar({});

    for (const assign of latestRef.current.assignments) {
      const sheetsForPlayer = assign.characterKeys
        .map((k) => updatedSheets.find((s) => s.characterKey === k))
        .filter((s): s is CharacterSheet => Boolean(s));
      if (sheetsForPlayer.length > 0) {
        void pushPlayerSheets(assign.playerId, assign.playerName, sheetsForPlayer);
      }
    }
    setUndoToast(
      `Daily Prep complete for ${updatedSheets.length} sheets (Full HP, Slots, Focus, Hero Pts = 1).`
    );
  }, [resourcesMap, pushPlayerSheets]);

  // ---------- GM Monster Library, Encounter Planner & Live Battle Handlers ----------
  const allMonsterTemplates = useMemo(() => {
    void spellDbVersion;
    const map = new Map<string, MonsterTemplate>();
    for (const m of getBestiaryTemplates()) map.set(m.id, m);
    for (const m of monsterTemplates) map.set(m.id, m);
    for (const m of Object.values(connector.statblockTemplates)) map.set(m.id, m);
    return Array.from(map.values());
  }, [monsterTemplates, spellDbVersion, connector.statblockTemplates]);

  const persistAndSyncBattle = useCallback(
    (nextBattle: ActiveBattleState | null) => {
      const prevBattle = latestRef.current.activeBattle;
      let syncedBattle = nextBattle;
      const touchesConnectorBattle = Boolean(
        syncedBattle?.id.startsWith("connector:") ||
          prevBattle?.id.startsWith("connector:")
      );

      // Sync any PC combatant vitals mutations back to CharacterSheet + PC_VITALS_PATCH (standalone only)
      if (syncedBattle && isGm && !touchesConnectorBattle) {
        const curChars = latestRef.current.characters;
        const updatedCharsMap = new Map<string, CharacterSheet>();
        const normalizedCombatants = syncedBattle.combatants.map((c) => {
          if (c.side !== "pc" || !c.characterKey || c.currentHp === undefined) {
            return c;
          }
          const existingSheet = curChars.find(
            (ch) => ch.characterKey === c.characterKey
          );
          if (!existingSheet) return c;

          const prevCondSig = JSON.stringify(
            normalizeConditions(existingSheet.activeConditions)
          );
          const nextCondSig = JSON.stringify(c.activeConditions);
          const hpChanged = existingSheet.currentHp !== c.currentHp;
          const condChanged = prevCondSig !== nextCondSig;
          if (!hpChanged && !condChanged) return c;

          let nextSheet: CharacterSheet = {
            ...existingSheet,
            activeConditions: c.activeConditions,
            persistentDamage: c.persistentDamage ?? existingSheet.persistentDamage,
          };
          if (hpChanged) {
            nextSheet = applyHpChangeWithDying(nextSheet, c.currentHp).sheet;
          }
          updatedCharsMap.set(nextSheet.characterKey, nextSheet);
          return {
            ...c,
            currentHp: nextSheet.currentHp,
            activeConditions: normalizeConditions(nextSheet.activeConditions),
            isDefeated: nextSheet.currentHp <= 0 && (nextSheet.dying ?? 0) >= 4,
          };
        });

        if (updatedCharsMap.size > 0) {
          syncedBattle = { ...syncedBattle, combatants: normalizedCombatants };
          setCharacters((prev) =>
            prev.map((ch) => updatedCharsMap.get(ch.characterKey) ?? ch)
          );
          for (const updatedSheet of updatedCharsMap.values()) {
            void localStore.saveCharacter(updatedSheet);
            void broadcastPcVitalsPatch({
              characterKey: updatedSheet.characterKey,
              senderPlayerId: obr.playerId,
              currentHp: updatedSheet.currentHp,
              shield: updatedSheet.shield,
              activeConditions: normalizeConditions(updatedSheet.activeConditions),
              persistentDamage: updatedSheet.persistentDamage ?? [],
              dying: updatedSheet.dying ?? 0,
              wounded: updatedSheet.wounded ?? 0,
              heroPoints: updatedSheet.heroPoints ?? 1,
              updatedAt: Date.now(),
            });
          }
        }
      }

      setActiveBattle(syncedBattle);
      void localStore.saveActiveBattle(syncedBattle);

      // Never re-broadcast Hub fight snapshots over OBR.broadcast; peers refetch directly on CONNECTOR_NUDGE.
      if (!touchesConnectorBattle) {
        void broadcastBattleSync(buildPlayerBattleSnapshot(syncedBattle));
      }

      // Outbound 2-way sync (OBR -> Hub) when GM edits a connected fight
      const conn = connectorRef.current;
      if (
        !applyingFromConnectorRef.current &&
        isGm &&
        conn.isConnected &&
        syncedBattle &&
        prevBattle &&
        syncedBattle.id.startsWith("connector:")
      ) {
        const fightId = syncedBattle.id.replace(/^connector:/, "");
        for (const c of syncedBattle.combatants) {
          const cid = c.externalId ?? c.id;
          const prevC = prevBattle.combatants.find(
            (p) => (p.externalId ?? p.id) === cid
          );
          if (c.linkedTokenId && c.linkedTokenId !== prevC?.linkedTokenId) {
            conn.rememberTokenLink(fightId, cid, c.linkedTokenId);
          }
        }
        const diffCmds = computeBattleDiffCommands(prevBattle, syncedBattle, fightId);
        for (const cmd of diffCmds) {
          void conn.sendCommand(cmd);
        }
      }
    },
    [isGm, obr.playerId]
  );
  persistAndSyncBattleRef.current = persistAndSyncBattle;

  // Clear any saved Hub fight copy when disconnected
  useEffect(() => {
    if (connector.isConnected) return;
    if (latestRef.current.activeBattle?.id.startsWith("connector:")) {
      applyingFromConnectorRef.current = true;
      persistAndSyncBattleRef.current(null);
      applyingFromConnectorRef.current = false;
      setActiveNpcCombatantId(null);
      void clearBattleOverlays();
    }
    setPlayerBattleSnapshot((prev) =>
      prev?.battleId?.startsWith("connector:") ? null : prev
    );
  }, [connector.isConnected]);

  // Inbound 2-way sync (Hub -> OBR) for GM when connected via Battle Connector
  useEffect(() => {
    if (!isGm || !connector.isConnected) return;
    const remote = connector.fightState;
    if (!remote || remote.phase === "free_roam") {
      if (latestRef.current.activeBattle?.id.startsWith("connector:")) {
        applyingFromConnectorRef.current = true;
        persistAndSyncBattleRef.current(null);
        applyingFromConnectorRef.current = false;
        setActiveNpcCombatantId(null);
        void clearBattleOverlays();
      }
      return;
    }

    const adapted = connectorStateToGmActiveBattle(remote, {
      existingBattle: latestRef.current.activeBattle,
      placements: connector.placements,
      characters: latestRef.current.characters,
      statblockTemplates: connector.statblockTemplates,
      fightSessionId: latestRef.current.activeSessionId || "connector",
    });

    if (adapted) {
      applyingFromConnectorRef.current = true;
      persistAndSyncBattleRef.current(adapted);
      applyingFromConnectorRef.current = false;
    }
  }, [
    isGm,
    connector.isConnected,
    connector.fightState,
    connector.placements,
    connector.statblockTemplates,
  ]);

  // Inbound sync (Hub -> OBR) for connected Players (direct per-user token, no GM relay)
  useEffect(() => {
    if (isGm || !connector.isConnected) return;
    const snap = connectorStateToPlayerSnapshot(connector.fightState, {
      placements: connector.placements,
      characters: latestRef.current.characters,
    });
    setPlayerBattleSnapshot(snap);

    const myPc = connector.fightState?.combatants.find(
      (c) => c.kind === "pc" && c.isOwnedByMe
    );
    if (!myPc) return;

    setCharacters((prev) => {
      let changed = false;
      const next = prev.map((ch) => {
        const matches =
          (myPc.characterId &&
            (ch.characterKey === myPc.characterId || ch.id === myPc.characterId)) ||
          ch.name.trim().toLowerCase() === myPc.name.trim().toLowerCase();
        if (!matches) return ch;
        const nextHp = typeof myPc.hp === "number" ? myPc.hp : ch.currentHp;
        const nextConds = normalizeConditions(
          Object.entries(myPc.conditions ?? {}).map(([name, value]) => ({
            name,
            ...(typeof value === "number" ? { value } : {}),
          }))
        );
        const condsChanged =
          JSON.stringify(normalizeConditions(ch.activeConditions)) !==
          JSON.stringify(nextConds);
        if (nextHp === ch.currentHp && !condsChanged) return ch;
        changed = true;
        const updated: CharacterSheet = {
          ...ch,
          currentHp: nextHp,
          activeConditions: nextConds,
        };
        void localStore.saveCharacter(updated);
        return updated;
      });
      return changed ? next : prev;
    });
  }, [isGm, connector.isConnected, connector.fightState, connector.placements]);

  const handleSaveTemplate = useCallback((tpl: MonsterTemplate) => {
    setMonsterTemplates((prev) => {
      const idx = prev.findIndex((m) => m.id === tpl.id);
      if (idx >= 0) {
        const copy = [...prev];
        copy[idx] = tpl;
        return copy;
      }
      return [...prev, tpl];
    });
    void localStore.saveMonsterTemplate(tpl);
  }, []);

  const handleDeleteTemplate = useCallback((id: string) => {
    setMonsterTemplates((prev) => prev.filter((m) => m.id !== id));
    void localStore.deleteMonsterTemplate(id);
  }, []);

  const handleSaveEncounter = useCallback((enc: PlannedEncounter) => {
    setPlannedEncounters((prev) => {
      const idx = prev.findIndex((e) => e.id === enc.id);
      if (idx >= 0) {
        const copy = [...prev];
        copy[idx] = enc;
        return copy;
      }
      return [enc, ...prev];
    });
    void localStore.savePlannedEncounter(enc);
  }, []);

  const handleDeleteEncounter = useCallback((id: string) => {
    setPlannedEncounters((prev) => prev.filter((e) => e.id !== id));
    void localStore.deletePlannedEncounter(id);
  }, []);

  const handleStartEncounter = useCallback(
    async (enc: PlannedEncounter, opts: { spawnPlannedUnplaced: boolean }) => {
      const freshSession = createDefaultFightSession(enc.name, [], enc.setting);
      setFightSessions((prev) => [freshSession, ...prev]);
      setActiveSessionId(freshSession.id);
      localStore.setActiveSessionId(freshSession.id);
      void localStore.saveFightSession(freshSession);

      const initialBattleRaw = createBattleFromEncounter({
        encounter: enc,
        templates: allMonsterTemplates,
        pcs: latestRef.current.characters,
        fightSessionId: freshSession.id,
        initialStatus: "prep",
      });

      // Apply any player initiatives submitted right before the GM clicked Start Fight
      const preRolled = pendingPlayerInitiativesRef.current;
      let initialBattle = initialBattleRaw;
      if (Object.keys(preRolled).length > 0) {
        const merged = initialBattleRaw.combatants.map((c) =>
          c.side === "pc" && c.characterKey && preRolled[c.characterKey] !== undefined
            ? { ...c, initiative: preRolled[c.characterKey] }
            : c
        );
        initialBattle = {
          ...initialBattleRaw,
          combatants: sortCombatantsByInitiative(merged),
        };
        pendingPlayerInitiativesRef.current = {};
      }

      const syncedBattle = await spawnOrRevealEncounterTokens(
        initialBattle,
        allMonsterTemplates,
        { spawnPlannedUnplaced: opts.spawnPlannedUnplaced }
      );

      persistAndSyncBattle(syncedBattle);
      setActiveNpcCombatantId(null);
      setUndoToast(
        `Initiated "${enc.name}" — Stage 1: Roll for Initiative! Players have been prompted.`
      );
    },
    [allMonsterTemplates, persistAndSyncBattle]
  );

  const handleBeginCombat = useCallback(() => {
    const cur = latestRef.current.activeBattle;
    if (!cur || cur.status !== "prep") return;
    if (cur.id.startsWith("connector:") && connectorRef.current.isConnected) {
      const fightId = cur.id.replace(/^connector:/, "");
      void connectorRef.current
        .sendCommand({ type: "BEGIN_COMBAT", fightId })
        .then((res) => {
          if (!res.ok) {
            setUndoToast(`Hub refused Begin Combat: ${res.error ?? res.code ?? "Error"}`);
          }
        });
      setUndoToast(`Starting Round 1 on ${connectorRef.current.me?.serverName ?? "Hub"}...`);
      return;
    }
    const started = beginActiveCombat(cur);
    persistAndSyncBattle(started);
    const firstTurn = started.combatants[0];
    setActiveNpcCombatantId(firstTurn?.side === "npc" ? firstTurn.id : null);
    setUndoToast(`Round 1 started for "${started.name}"! Combat unlocked for all players.`);
  }, [persistAndSyncBattle]);

  const handleEndBattle = useCallback(() => {
    const cur = latestRef.current.activeBattle;
    if (!cur) return;
    if (cur.id.startsWith("connector:") && connectorRef.current.isConnected) {
      const fightId = cur.id.replace(/^connector:/, "");
      void connectorRef.current
        .sendCommand({ type: "END_BATTLE", fightId })
        .then((res) => {
          if (!res.ok) {
            setUndoToast(`Hub refused End Battle: ${res.error ?? res.code ?? "Error"}`);
          }
        });
      setActiveNpcCombatantId(null);
      void clearBattleOverlays();
      return;
    }
    const ended: ActiveBattleState = {
      ...cur,
      status: "ended",
      updatedAt: Date.now(),
    };
    persistAndSyncBattle(ended);
    setActiveNpcCombatantId(null);
    void clearBattleOverlays();
  }, [persistAndSyncBattle]);

  const handleAdvanceTurn = useCallback(
    (delta: 1 | -1) => {
      const cur = latestRef.current.activeBattle;
      if (!cur || cur.status !== "active") return;
      if (cur.id.startsWith("connector:") && connectorRef.current.isConnected) {
        const fs = connectorRef.current.fightState;
        if (!fs) return;
        const fightId = fs.fightId;
        const cmd =
          fs.hiddenTurn || fs.currentCombatantId === null
            ? {
                type: "ADVANCE_TURN" as const,
                fightId,
                delta,
                expectedCurrentId: null,
                expectedVersion: fs.version,
              }
            : {
                type: "ADVANCE_TURN" as const,
                fightId,
                delta,
                expectedCurrentId: fs.currentCombatantId,
                expectedRound: fs.round,
                expectedVersion: fs.version,
              };
        void connectorRef.current.sendCommand(cmd).then((res) => {
          if (!res.ok) {
            setUndoToast(`Turn sync: ${res.error ?? res.code ?? "Stale turn"}`);
          }
        });
        return;
      }
      const res = advanceBattleTurn(cur, delta);
      persistAndSyncBattle(res.battle);

      if (res.startedCombatant) {
        const key =
          res.startedCombatant.side === "npc"
            ? `npc:${res.startedCombatant.id}`
            : res.startedCombatant.characterKey ?? "default";
        setTurnEconomyByChar((prev) => ({
          ...prev,
          [key]: createFreshTurnEconomy(),
        }));
        if (res.startedCombatant.side === "npc") {
          setActiveNpcCombatantId(res.startedCombatant.id);
        } else {
          setActiveNpcCombatantId(null);
        }
      }

      if (res.persistentDamageDue.length > 0 && res.endedCombatant) {
        const list = res.persistentDamageDue
          .map((p) => `${p.formula} ${p.damageType} (DC ${p.flatCheckDc})`)
          .join(", ");
        setDuePersistentNotice(
          `Persistent dmg due for ${res.endedCombatant.name}: ${list}`
        );
      } else {
        setDuePersistentNotice(null);
      }
    },
    [persistAndSyncBattle]
  );
  advanceTurnRef.current = handleAdvanceTurn;

  const handleRollNpcInit = useCallback(() => {
    const cur = latestRef.current.activeBattle;
    if (!cur || cur.id.startsWith("connector:")) return;
    persistAndSyncBattle(rollNpcInitiatives(cur));
  }, [persistAndSyncBattle]);

  const handleApplyCombatantHpDelta = useCallback(
    (combatantId: string, delta: number) => {
      const conn = connectorRef.current;
      const fs = conn.fightState;
      if (!conn.isConnected || !fs || !Number.isFinite(delta) || delta === 0) {
        return;
      }
      void conn
        .sendCommand({
          type: "APPLY_HP_DELTA",
          fightId: fs.fightId,
          combatantId,
          delta: Math.round(delta),
        })
        .then((res) => {
          if (!res.ok) {
            setUndoToast(`Hub HP error: ${res.error ?? res.code ?? "Failed"}`);
          }
        });
    },
    []
  );

  const handleSetPlayerTempHp = useCallback(
    (combatantId: string, tempHp: number) => {
      const conn = connectorRef.current;
      const fs = conn.fightState;
      if (!conn.isConnected || !fs || !Number.isFinite(tempHp) || tempHp < 0) {
        return;
      }
      void conn
        .sendCommand({
          type: "SET_TEMP_HP",
          fightId: fs.fightId,
          combatantId,
          tempHp: Math.max(0, Math.round(tempHp)),
        })
        .then((res) => {
          if (!res.ok) {
            setUndoToast(`Hub Temp HP error: ${res.error ?? res.code ?? "Failed"}`);
          }
        });
    },
    []
  );

  const handleSetCombatantCondition = useCallback(
    (combatantId: string, name: string, value?: number | null) => {
      const conn = connectorRef.current;
      const fs = conn.fightState;
      if (!conn.isConnected || !fs) return;
      void conn
        .sendCommand({
          type: "SET_CONDITION",
          fightId: fs.fightId,
          combatantId,
          name: toConnectorConditionKey(name),
          value: value ?? null,
        })
        .then((res) => {
          if (!res.ok) {
            setUndoToast(`Hub condition error: ${res.error ?? res.code ?? "Failed"}`);
          }
        });
    },
    []
  );

  const handleRemoveCombatantCondition = useCallback(
    (combatantId: string, name: string) => {
      const conn = connectorRef.current;
      const fs = conn.fightState;
      if (!conn.isConnected || !fs) return;
      void conn
        .sendCommand({
          type: "REMOVE_CONDITION",
          fightId: fs.fightId,
          combatantId,
          name: toConnectorConditionKey(name),
        })
        .then((res) => {
          if (!res.ok) {
            setUndoToast(`Hub condition error: ${res.error ?? res.code ?? "Failed"}`);
          }
        });
    },
    []
  );

  const handleSortInit = useCallback(() => {
    const cur = latestRef.current.activeBattle;
    if (!cur) return;
    persistAndSyncBattle({
      ...cur,
      combatants: sortCombatantsByInitiative(cur.combatants),
      activeTurnIndex: 0,
      updatedAt: Date.now(),
    });
  }, [persistAndSyncBattle]);

  const handleSpawnCombatantToken = useCallback(
    async (combatant: BattleCombatant) => {
      const tpl = combatant.monsterTemplateId
        ? allMonsterTemplates.find((t) => t.id === combatant.monsterTemplateId)
        : undefined;
      const newTokenId = await spawnSingleCombatantToken(combatant, tpl);
      if (!newTokenId || !latestRef.current.activeBattle) return;
      const updated: ActiveBattleState = {
        ...latestRef.current.activeBattle,
        combatants: latestRef.current.activeBattle.combatants.map((c) =>
          c.id === combatant.id ? { ...c, linkedTokenId: newTokenId } : c
        ),
        updatedAt: Date.now(),
      };
      persistAndSyncBattle(updated);
    },
    [allMonsterTemplates, persistAndSyncBattle]
  );

  const handleToggleCombatantHidden = useCallback(
    async (combatantId: string) => {
      const cur = latestRef.current.activeBattle;
      if (!cur) return;
      const target = cur.combatants.find((c) => c.id === combatantId);
      if (!target) return;
      const nextHidden = !target.isHiddenFromPlayers;
      if (target.linkedTokenId) {
        await setTokenVisibility(target.linkedTokenId, !nextHidden);
      }
      persistAndSyncBattle({
        ...cur,
        combatants: cur.combatants.map((c) =>
          c.id === combatantId ? { ...c, isHiddenFromPlayers: nextHidden } : c
        ),
        updatedAt: Date.now(),
      });
    },
    [persistAndSyncBattle]
  );

  const handleAddMonsterToLiveBattle = useCallback(
    (tpl: MonsterTemplate) => {
      const cur = latestRef.current.activeBattle;
      if (!cur) return;
      const sameCount = cur.combatants.filter(
        (c) => c.monsterTemplateId === tpl.id
      ).length;
      const combatant: BattleCombatant = {
        id: `npc-${crypto.randomUUID().slice(0, 8)}`,
        side: "npc",
        name: sameCount > 0 ? `${tpl.name} #${sameCount + 1}` : tpl.name,
        monsterTemplateId: tpl.id,
        tokenSnapshot: tpl.defaultToken,
        initiative: null,
        initiativeBonus: tpl.perception,
        ac: tpl.ac,
        maxHp: tpl.maxHp,
        currentHp: tpl.maxHp,
        fortitude: tpl.fortitude,
        reflex: tpl.reflex,
        will: tpl.will,
        activeConditions: [],
        persistentDamage: [],
        isHiddenFromPlayers: false,
        isDefeated: false,
        expendedAbilityUses: {},
      };
      persistAndSyncBattle({
        ...cur,
        combatants: [...cur.combatants, combatant],
        updatedAt: Date.now(),
      });
    },
    [persistAndSyncBattle]
  );

  const handleApplyOutcomeToBattle = useCallback(
    (params: {
      tokenId?: string;
      targetName?: string;
      damage?: number;
      conditions?: string[];
    }) => {
      const cur = latestRef.current.activeBattle;
      if (!cur || cur.status !== "active") return;
      const { combatants: nextCombatants, matchedCombatant } =
        applyBattleOutcomeToCombatants(cur.combatants, params);
      if (!matchedCombatant) return;
      persistAndSyncBattle({
        ...cur,
        combatants: nextCombatants,
        updatedAt: Date.now(),
      });
      setUndoToast(`Applied outcome to ${matchedCombatant.name} in Battle Tracker.`);
    },
    [persistAndSyncBattle]
  );

  // Active NPC piloting adapter for GM in Combat tab
  const activeNpcCombatant = useMemo(() => {
    if (!isGm || !activeBattle || activeBattle.status !== "active") return null;
    if (!activeNpcCombatantId) return null;
    return (
      activeBattle.combatants.find(
        (c) => c.id === activeNpcCombatantId && c.side === "npc"
      ) ?? null
    );
  }, [isGm, activeBattle, activeNpcCombatantId]);

  const activeNpcTemplate = useMemo(() => {
    if (!activeNpcCombatant?.monsterTemplateId) return null;
    return (
      allMonsterTemplates.find(
        (t) => t.id === activeNpcCombatant.monsterTemplateId
      ) ?? null
    );
  }, [activeNpcCombatant, allMonsterTemplates]);

  const effectiveCombatSheet = useMemo(() => {
    if (isGm && activeNpcCombatant && activeNpcTemplate) {
      return monsterToCharacterSheet(activeNpcTemplate, activeNpcCombatant);
    }
    return activeCharacter;
  }, [isGm, activeNpcCombatant, activeNpcTemplate, activeCharacter]);

  const effectiveTurnEcoKey = effectiveCombatSheet?.characterKey ?? "default";
  const effectiveTurnEco =
    turnEconomyByChar[effectiveTurnEcoKey] ?? createFreshTurnEconomy();

  const handleUpdateEffectiveTurnEconomy = useCallback(
    (updater: (prev: TurnEconomyState) => TurnEconomyState) => {
      setTurnEconomyByChar((prev) => {
        const current = prev[effectiveTurnEcoKey] ?? createFreshTurnEconomy();
        return { ...prev, [effectiveTurnEcoKey]: updater(current) };
      });
    },
    [effectiveTurnEcoKey]
  );

  const handleUpdateCombatSheet = useCallback(
    (nextSheet: CharacterSheet) => {
      if (
        isGm &&
        activeNpcCombatant &&
        nextSheet.characterKey === `npc:${activeNpcCombatant.id}` &&
        latestRef.current.activeBattle
      ) {
        const cur = latestRef.current.activeBattle;
        persistAndSyncBattle({
          ...cur,
          combatants: cur.combatants.map((c) =>
            c.id === activeNpcCombatant.id
              ? {
                  ...c,
                  currentHp: nextSheet.currentHp,
                  activeConditions: normalizeConditions(nextSheet.activeConditions),
                  persistentDamage: nextSheet.persistentDamage ?? [],
                  isDefeated: nextSheet.currentHp <= 0,
                }
              : c
          ),
          updatedAt: Date.now(),
        });
        return;
      }
      handleUpdateCharacter(nextSheet);
    },
    [isGm, activeNpcCombatant, persistAndSyncBattle, handleUpdateCharacter]
  );

  const effectiveAllyTokenIds = useMemo(() => {
    if (isGm && activeNpcCombatant && activeBattle) {
      return activeBattle.combatants
        .filter((c) => c.side === "npc" && c.id !== activeNpcCombatant.id && c.linkedTokenId)
        .map((c) => c.linkedTokenId as string);
    }
    return allyTokenIds;
  }, [isGm, activeNpcCombatant, activeBattle, allyTokenIds]);

  // Client-local OBR map overlays (turn ring, HP bar, condition badges — 0 room metadata)
  useEffect(() => {
    if (!obr.isReady || !obr.isObrAvailable) return;
    syncBattleOverlays({
      role: obr.role,
      gmBattle: isGm ? activeBattle : null,
      playerSnapshot: !isGm ? playerBattleSnapshot : null,
      tokens: isGm ? obr.gmSceneTokens : obr.sceneTokens,
    });
  }, [
    obr.isReady,
    obr.isObrAvailable,
    obr.role,
    isGm,
    activeBattle,
    playerBattleSnapshot,
    obr.gmSceneTokens,
    obr.sceneTokens,
  ]);

  useEffect(() => {
    return () => {
      void clearBattleOverlays();
    };
  }, []);

  // Full-Screen GM Battle Console Realtime Bridge Host (secret-scoped channel)
  const effectiveBridgeRoomId = obr.roomId ?? "standalone-room";

  const pushAllBridgeChunks = useCallback(() => {
    const host = bridgeHostRef.current;
    if (!host) return;
    const cur = latestRef.current;
    const sess =
      cur.fightSessions.find((s) => s.id === cur.activeSessionId) ??
      cur.fightSessions[0];
    host.pushBattle({
      activeBattle: cur.activeBattle,
      turnEconomyByChar: cur.turnEconomyByChar,
      activeNpcCombatantId: cur.activeNpcCombatantId,
      selectedTargetId: cur.selectedTarget?.id ?? null,
    });
    host.pushLibrary({
      monsterTemplates: cur.monsterTemplates,
      plannedEncounters: cur.plannedEncounters,
      characters: cur.characters,
    });
    host.pushTokens({
      gmSceneTokens: cur.gmSceneTokens,
      sceneTokens: cur.sceneTokens,
    });
    host.pushSaves({ pendingSaves: cur.pendingSaves });
    host.pushEvents({
      activeSessionId: cur.activeSessionId,
      activeSessionName: sess?.name ?? "Active Fight",
      events: sess?.events ?? [],
    });
  }, []);

  const handleConsoleCommand = useCallback(
    (cmd: ConsoleCommand) => {
      switch (cmd.type) {
        case "START_ENCOUNTER":
          void handleStartEncounter(cmd.encounter, {
            spawnPlannedUnplaced: cmd.spawnPlannedUnplaced,
          });
          break;
        case "BEGIN_COMBAT":
          handleBeginCombat();
          break;
        case "UPDATE_BATTLE":
          persistAndSyncBattle(cmd.battle);
          break;
        case "END_BATTLE":
          handleEndBattle();
          break;
        case "ADVANCE_TURN":
          handleAdvanceTurn(cmd.delta);
          break;
        case "ROLL_NPC_INIT":
          handleRollNpcInit();
          break;
        case "SORT_INIT":
          handleSortInit();
          break;
        case "SELECT_NPC_ACTOR":
          setActiveNpcCombatantId(cmd.combatantId);
          break;
        case "SPAWN_COMBATANT_TOKEN": {
          const c = latestRef.current.activeBattle?.combatants.find(
            (x) => x.id === cmd.combatantId
          );
          if (c) void handleSpawnCombatantToken(c);
          break;
        }
        case "TOGGLE_COMBATANT_HIDDEN":
          void handleToggleCombatantHidden(cmd.combatantId);
          break;
        case "ADD_MONSTER_TO_BATTLE":
          handleAddMonsterToLiveBattle(cmd.template);
          break;
        case "SAVE_TEMPLATE":
          handleSaveTemplate(cmd.template);
          break;
        case "DELETE_TEMPLATE":
          handleDeleteTemplate(cmd.id);
          break;
        case "SAVE_ENCOUNTER":
          handleSaveEncounter(cmd.encounter);
          break;
        case "DELETE_ENCOUNTER":
          handleDeleteEncounter(cmd.id);
          break;
        case "LOG_COMBAT_EVENT":
          handleLogCombatEvent(cmd.event);
          break;
        case "UPDATE_TURN_ECONOMY":
          setTurnEconomyByChar((prev) => ({ ...prev, [cmd.charKey]: cmd.economy }));
          break;
        case "RESOLVE_SAVE":
          handleResolveSave(cmd.request, cmd.outcomes);
          break;
        case "DISMISS_SAVE":
          handleDismissSave(cmd.requestId);
          break;
        case "ARM_AOE_ON_MAP":
          void activateObrAoeTool(cmd.config);
          break;
        case "APPLY_DAMAGE_TO_TARGET":
          handleApplyOutcomeToBattle(cmd);
          break;
        case "HUB_PING": {
          setUndoToast(
            `Hub Sync connected${cmd.source ? ` (${cmd.source})` : ""}!`
          );
          pushAllBridgeChunks();
          break;
        }
        case "HUB_IMPORT_ENCOUNTER": {
          try {
            const raw =
              typeof cmd.rawText === "string"
                ? cmd.rawText
                : JSON.stringify(cmd.payload ?? {});
            const parsed = parseEncounterImport(raw, allMonsterTemplates);
            for (const tpl of parsed.newTemplates) {
              handleSaveTemplate(tpl);
            }
            handleSaveEncounter(parsed.encounter);
            setUndoToast(
              `Imported "${parsed.encounter.name}" from Hub (${parsed.encounter.slots.length} monsters).`
            );
            if (cmd.autoStart) {
              void handleStartEncounter(parsed.encounter, {
                spawnPlannedUnplaced: cmd.spawnPlannedUnplaced !== false,
              });
            }
          } catch (err) {
            setUndoToast(
              `Hub import error: ${err instanceof Error ? err.message : "Invalid payload"}`
            );
          }
          break;
        }
        case "HUB_SYNC_BATTLE_STATE": {
          const prevBattle = latestRef.current.activeBattle;
          const nextBattle = applyHubSyncBattleState(
            prevBattle,
            cmd.payload,
            latestRef.current.activeSessionId
          );
          // Sync OBR token visibility if any linked token's hidden state changed
          const prevHiddenById = new Map(
            (prevBattle?.combatants ?? []).map((c) => [c.id, c.isHiddenFromPlayers])
          );
          for (const c of nextBattle.combatants) {
            if (
              c.linkedTokenId &&
              prevHiddenById.get(c.id) !== c.isHiddenFromPlayers
            ) {
              void setTokenVisibility(c.linkedTokenId, !c.isHiddenFromPlayers);
            }
          }
          persistAndSyncBattle(nextBattle);
          const turnActor = nextBattle.combatants[nextBattle.activeTurnIndex];
          setActiveNpcCombatantId(
            turnActor?.side === "npc" ? turnActor.id : null
          );
          break;
        }
        case "HUB_UPDATE_COMBATANT": {
          const cur = latestRef.current.activeBattle;
          if (!cur) break;
          const nextBattle = applyHubUpdateCombatant(cur, cmd.patch);
          if (nextBattle === cur) break;
          const prevHiddenById = new Map(
            cur.combatants.map((c) => [c.id, c.isHiddenFromPlayers])
          );
          for (const c of nextBattle.combatants) {
            if (
              c.linkedTokenId &&
              prevHiddenById.get(c.id) !== c.isHiddenFromPlayers
            ) {
              void setTokenVisibility(c.linkedTokenId, !c.isHiddenFromPlayers);
            }
          }
          persistAndSyncBattle(nextBattle);
          break;
        }
        case "HUB_SET_TURN": {
          const cur = latestRef.current.activeBattle;
          if (!cur || cur.combatants.length === 0) break;
          const normName = cmd.name?.trim().toLowerCase();
          const idx = cur.combatants.findIndex(
            (c) =>
              (cmd.combatantId && c.id === cmd.combatantId) ||
              (cmd.externalId && c.externalId === cmd.externalId) ||
              (normName && c.name.trim().toLowerCase() === normName)
          );
          if (idx < 0) break;
          const nextBattle: ActiveBattleState = {
            ...cur,
            activeTurnIndex: idx,
            round: typeof cmd.round === "number" && cmd.round >= 1 ? cmd.round : cur.round,
            updatedAt: Date.now(),
          };
          const started = nextBattle.combatants[idx];
          const ecoKey =
            started.side === "pc" && started.characterKey
              ? started.characterKey
              : `npc:${started.id}`;
          setTurnEconomyByChar((prev) => ({
            ...prev,
            [ecoKey]: createFreshTurnEconomy(),
          }));
          setActiveNpcCombatantId(started.side === "npc" ? started.id : null);
          persistAndSyncBattle(nextBattle);
          break;
        }
      }
    },
    [
      allMonsterTemplates,
      pushAllBridgeChunks,
      handleStartEncounter,
      handleBeginCombat,
      persistAndSyncBattle,
      handleEndBattle,
      handleAdvanceTurn,
      handleRollNpcInit,
      handleSortInit,
      handleSpawnCombatantToken,
      handleToggleCombatantHidden,
      handleAddMonsterToLiveBattle,
      handleSaveTemplate,
      handleDeleteTemplate,
      handleSaveEncounter,
      handleDeleteEncounter,
      handleLogCombatEvent,
      handleResolveSave,
      handleDismissSave,
      handleApplyOutcomeToBattle,
    ]
  );

  const consoleCommandRef = useRef(handleConsoleCommand);
  consoleCommandRef.current = handleConsoleCommand;

  useEffect(() => {
    if (!isGm || !hasHydrated || !isBattleRealtimeConfigured()) return;
    const secret = getOrCreateRoomGmSecret(effectiveBridgeRoomId);
    const host = createObrBattleBridgeHost({
      roomId: effectiveBridgeRoomId,
      secret,
      onConsoleHello: () => pushAllBridgeChunks(),
      onCommand: (cmd) => consoleCommandRef.current(cmd),
    });
    bridgeHostRef.current = host;
    return () => {
      host?.close();
      bridgeHostRef.current = null;
    };
  }, [isGm, hasHydrated, effectiveBridgeRoomId, consoleSecretVersion, pushAllBridgeChunks]);

  // Push scoped updates to connected Browser Tab when relevant slices change
  useEffect(() => {
    bridgeHostRef.current?.pushBattle({
      activeBattle,
      turnEconomyByChar,
      activeNpcCombatantId,
      selectedTargetId: selectedTarget?.id ?? null,
    });
  }, [activeBattle, turnEconomyByChar, activeNpcCombatantId, selectedTarget?.id]);

  useEffect(() => {
    bridgeHostRef.current?.pushLibrary({
      monsterTemplates,
      plannedEncounters,
      characters,
    });
  }, [monsterTemplates, plannedEncounters, characters]);

  useEffect(() => {
    bridgeHostRef.current?.pushTokens({
      gmSceneTokens: obr.gmSceneTokens,
      sceneTokens: obr.sceneTokens,
    });
  }, [obr.gmSceneTokens, obr.sceneTokens]);

  useEffect(() => {
    bridgeHostRef.current?.pushSaves({ pendingSaves });
  }, [pendingSaves]);

  useEffect(() => {
    bridgeHostRef.current?.pushEvents({
      activeSessionId,
      activeSessionName: activeFightSession?.name ?? "Active Fight",
      events: activeFightSession?.events ?? [],
    });
  }, [activeSessionId, activeFightSession]);

  const effectiveBridgeSecret = useMemo(() => {
    void consoleSecretVersion;
    return getOrCreateRoomGmSecret(effectiveBridgeRoomId);
  }, [effectiveBridgeRoomId, consoleSecretVersion]);

  const handleOpenBattleConsole = useCallback(() => {
    const base = `${window.location.origin}${window.location.pathname}`;
    const url = buildBattleConsoleUrl(base, effectiveBridgeRoomId, effectiveBridgeSecret);
    window.open(url, "_blank", "noopener");
  }, [effectiveBridgeRoomId, effectiveBridgeSecret]);

  const handleRotateConsoleKey = useCallback(() => {
    rotateRoomGmSecret(effectiveBridgeRoomId);
    setConsoleSecretVersion((v) => v + 1);
    setUndoToast("Rotated Battle Console secret key (old browser tabs disconnected).");
  }, [effectiveBridgeRoomId]);

  const handleSubmitPlayerInitiative = useCallback(
    (characterKey: string, characterName: string, initiative: number) => {
      const conn = connectorRef.current;
      if (!isGm && conn.isConnected) {
        const fs = conn.fightState;
        if (!fs || fs.round !== 0) return;
        const myPc = fs.combatants.find(
          (c) =>
            c.kind === "pc" &&
            (c.isOwnedByMe ||
              c.characterId === characterKey ||
              c.name.trim().toLowerCase() === characterName.trim().toLowerCase())
        );
        if (!myPc) return;
        void conn
          .sendCommand({
            type: "SUBMIT_INITIATIVE",
            fightId: fs.fightId,
            combatantId: myPc.id,
            value: Math.round(initiative),
          })
          .then((res) => {
            if (!res.ok) {
              setUndoToast(
                `Hub initiative error: ${res.error ?? res.code ?? "Failed"}`
              );
            }
          });
        return;
      }

      void broadcastPlayerInitiativeSubmit({
        characterKey,
        characterName,
        initiative,
        senderPlayerId: obr.playerId,
        submittedAt: Date.now(),
      });
    },
    [isGm, obr.playerId]
  );

  const handlePlayerEndTurnRelay = useCallback(() => {
    if (isGm) return;

    const conn = connectorRef.current;
    if (conn.isConnected) {
      const fs = conn.fightState;
      if (!fs || fs.canEndTurn !== true || !fs.currentCombatantId) {
        return;
      }
    } else if (!activeCharacter) {
      return;
    }

    // PF2e Fly rule: ending your turn airborne without taking a Fly action causes you to fall!
    if (activeCharacter?.linkedTokenId) {
      const altState = terrainRef.current?.altitudes[activeCharacter.linkedTokenId];
      const tok = obr.sceneTokens.find((t) => t.id === activeCharacter.linkedTokenId);
      if (altState && altState.elevationFt > 0 && tok) {
        const gx = tok.gridCell?.x ?? Math.floor(tok.position.x / 150);
        const gy = tok.gridCell?.y ?? Math.floor(tok.position.y / 150);
        const ground = getGroundElevationAtCell(
          gx,
          gy,
          terrainRef.current?.zones ?? [],
          { includeHiddenPits: true }
        );
        const fallCheck = shouldFallAtEndOfTurn({
          tokenElevationFt: altState.elevationFt,
          groundElevationFt: ground,
          usedFlyActionThisTurn: altState.usedFlyActionThisTurn,
        });
        if (fallCheck.falls) {
          setActiveMovementCheck({
            kind: "fall",
            title: `Airborne Fall (${fallCheck.fallDistanceFt} ft — no Fly action used!)`,
            skillLabel: "Reflex",
            dc: 15,
            actionCost: 0,
            distanceFt: fallCheck.fallDistanceFt,
            summary: `You ended your turn ${fallCheck.fallDistanceFt} ft in the air without using a Fly action!`,
            canGrabEdge: false,
            canArrestFall: Boolean(
              activeCharacter.speeds?.fly && activeCharacter.speeds.fly > 0
            ),
          });
        } else {
          terrainRef.current?.markFlyActionUsed(activeCharacter.linkedTokenId, false);
        }
      }
    }

    if (conn.isConnected) {
      const fs = conn.fightState;
      if (!fs || fs.canEndTurn !== true || !fs.currentCombatantId) return;
      void conn
        .sendCommand({
          type: "END_TURN",
          fightId: fs.fightId,
          expectedCurrentId: fs.currentCombatantId,
          expectedRound: fs.round,
        })
        .then((res) => {
          if (!res.ok) {
            setUndoToast(`End Turn sync: ${res.error ?? res.code ?? "Stale turn"}`);
          }
        });
      return;
    }

    if (!activeCharacter) return;
    void broadcastPlayerEndTurn({
      characterKey: activeCharacter.characterKey,
      characterName: activeCharacter.name,
      senderPlayerId: obr.playerId,
      endedAt: Date.now(),
    });
  }, [isGm, activeCharacter, obr.playerId, obr.sceneTokens]);

  const effectivePlayerSnapshot = useMemo<PlayerBattleSnapshot | null>(() => {
    if (isGm) return null;
    if (playerBattleSnapshot) return playerBattleSnapshot;
    if (!obr.isObrAvailable && activeBattle) {
      return buildPlayerBattleSnapshot(activeBattle);
    }
    return null;
  }, [isGm, playerBattleSnapshot, obr.isObrAvailable, activeBattle]);

  const currentPhase: BattlePhase = useMemo(() => {
    if (isGm) {
      if (activeBattle?.status === "prep") return "initiative";
      if (activeBattle?.status === "active") return "combat";
      return "free_roam";
    }
    if (effectivePlayerSnapshot?.phase) return effectivePlayerSnapshot.phase;
    return effectivePlayerSnapshot?.visible ? "combat" : "free_roam";
  }, [isGm, activeBattle?.status, effectivePlayerSnapshot]);

  const terrain = useTerrainMovement({
    isGm,
    isObrReady: obr.isReady,
    playerId: obr.playerId,
    roomId: obr.roomId ?? "standalone",
    battlePhase: currentPhase,
    tokens: isGm ? obr.gmSceneTokens : obr.sceneTokens,
  });
  const terrainRef = useRef<typeof terrain | null>(null);
  terrainRef.current = terrain;

  const handleUpdateCharacterSpeeds = useCallback(
    (characterKey: string, speeds: CharacterSpeeds) => {
      const existing = latestRef.current.characters.find(
        (c) => c.characterKey === characterKey
      );
      if (!existing) return;
      handleUpdateCharacter({ ...existing, speeds });
    },
    [handleUpdateCharacter]
  );

  const handleResolveMovementCheck = useCallback(
    (res: MovementCheckResolution) => {
      setActiveMovementCheck(null);
      const actor = activeCharacter;
      if (actor) {
        let updated = actor;
        if (res.damageToApply > 0) {
          updated = applyHpChangeWithDying(
            updated,
            Math.max(0, updated.currentHp - res.damageToApply)
          ).sheet;
        }
        if (res.conditionsToAdd.length > 0) {
          const existing = normalizeConditions(updated.activeConditions);
          for (const cname of res.conditionsToAdd) {
            if (!existing.some((c) => c.name.toLowerCase() === cname.toLowerCase())) {
              existing.push({ name: cname });
            }
          }
          updated = { ...updated, activeConditions: existing };
        }
        if (updated !== actor) {
          handleUpdateCharacter(updated);
        }
        if (res.check.kind === "fall" && actor.linkedTokenId) {
          terrain.setTokenElevation(actor.linkedTokenId, 0, {
            usedFlyAction: false,
          });
        }
        if (res.actionCostSpent > 0) {
          const key = actor.characterKey;
          setTurnEconomyByChar((prev) => {
            const cur = prev[key] ?? createFreshTurnEconomy();
            return {
              ...prev,
              [key]: {
                ...cur,
                actionsUsed: spendActionPips(
                  cur.actionsUsed,
                  Math.min(3, res.actionCostSpent) as 1 | 2 | 3
                ),
              },
            };
          });
        }
        handleLogCombatEvent({
          id: crypto.randomUUID(),
          timestamp: Date.now(),
          kind: "stride",
          actorCharacterKey: actor.characterKey,
          actorName: actor.name,
          actionName: res.check.title,
          degree: res.degree,
          damage: res.damageToApply > 0 ? res.damageToApply : undefined,
          damageType: res.damageToApply > 0 ? "bludgeoning" : undefined,
          conditions: res.conditionsToAdd.length > 0 ? res.conditionsToAdd : undefined,
          notes: res.summary,
          isHighlight: res.damageToApply > 0 || res.degree === "crit_fail",
        });
      }
      setUndoToast(res.summary);
    },
    [activeCharacter, handleUpdateCharacter, handleLogCombatEvent, terrain]
  );

  const prevPhaseRef = useRef<BattlePhase>(currentPhase);
  useEffect(() => {
    const prev = prevPhaseRef.current;
    prevPhaseRef.current = currentPhase;

    if (!isGm) {
      if (prev === "free_roam" && currentPhase === "initiative") {
        setPostBattleNotice(null);
        setActiveTab("battle");
      } else if (prev === "free_roam" && currentPhase === "combat") {
        setPostBattleNotice(null);
        setActiveTab("battle");
      } else if (prev !== "free_roam" && currentPhase === "free_roam") {
        setPostBattleNotice(
          "Battle ended — back in Exploration Mode. Need a 10-Min Rest?"
        );
        setActiveTab("explore");
      }
    }
  }, [isGm, currentPhase]);

  // Keep activeTab valid whenever role or battle phase changes
  useEffect(() => {
    if (isGm) {
      if (activeTab === "explore" || activeTab === "sheet") {
        setActiveTab("battle");
      } else if (activeTab === "combat" && currentPhase !== "combat") {
        setActiveTab("battle");
      } else if (
        activeTab === "gm" &&
        currentPhase !== "combat" &&
        pendingSaves.length === 0
      ) {
        setActiveTab("battle");
      }
    } else {
      if (activeTab === "party" || activeTab === "gm" || activeTab === "flow") {
        setActiveTab(currentPhase === "free_roam" ? "explore" : "battle");
      } else if (activeTab === "explore" && currentPhase !== "free_roam") {
        setActiveTab("battle");
      } else if (activeTab === "battle" && currentPhase === "free_roam") {
        setActiveTab("explore");
      } else if (activeTab === "combat" && currentPhase !== "combat") {
        setActiveTab(currentPhase === "initiative" ? "battle" : "explore");
      }
    }
  }, [isGm, currentPhase, activeTab, pendingSaves.length]);

  // Owlbear toolbar "!" badge when it is this player's active turn (even while popover is closed)
  const isMyTurnForBadge = useMemo(() => {
    if (isGm || currentPhase !== "combat") return false;
    if (connector.isConnected) {
      return connector.fightState?.canEndTurn === true;
    }
    const snap = effectivePlayerSnapshot;
    if (!snap || snap.combatants.length === 0 || !snap.activeTurnCombatantId) {
      return false;
    }
    const activeC = snap.combatants.find(
      (c) => c.id === snap.activeTurnCombatantId
    );
    if (!activeC) return false;
    return visiblePlayerSheets.some(
      (s) =>
        (s.characterKey && activeC.characterKey === s.characterKey) ||
        s.name.trim().toLowerCase() === activeC.name.trim().toLowerCase()
    );
  }, [
    isGm,
    currentPhase,
    connector.isConnected,
    connector.fightState?.canEndTurn,
    effectivePlayerSnapshot,
    visiblePlayerSheets,
  ]);

  useEffect(() => {
    if (!obr.isReady) return;
    void setObrTurnBadge(isMyTurnForBadge);
  }, [obr.isReady, isMyTurnForBadge]);

  // Auto-narrow OBR popover while placing an AoE, painting terrain, or drawing vision walls
  useEffect(() => {
    if (!obr.isReady) return;
    const isMapToolActive =
      isAoeToolActive || terrain.isPainting || fog.drawingMode !== "none";
    void setObrPopoverWidth(
      isMapToolActive ? COMPACT_MAP_PICK_WIDTH : DEFAULT_POPOVER_WIDTH
    );
  }, [obr.isReady, isAoeToolActive, terrain.isPainting, fog.drawingMode]);

  // Combatants & acting actor for simplified Freehand Strike | Area panel
  const quickActionCombatants = useMemo<QuickTargetOption[]>(() => {
    if (connector.isConnected && connector.fightState) {
      const fid = connector.fightState.fightId;
      return connector.fightState.combatants.map((c) => {
        const placement = connector.placements[`${fid}:${c.id}`];
        return {
          id: c.id,
          name: c.name,
          kind: c.kind,
          linkedTokenId: placement?.linkedTokenId,
          isOwnedByMe: c.isOwnedByMe,
          isDefeated: c.isDefeated,
        };
      });
    }
    if (isGm && activeBattle) {
      return activeBattle.combatants.map((c) => ({
        id: c.id,
        name: c.name,
        kind: c.side === "pc" ? "pc" : "creature",
        linkedTokenId: c.linkedTokenId,
        isDefeated: c.isDefeated,
      }));
    }
    if (!isGm && effectivePlayerSnapshot) {
      return effectivePlayerSnapshot.combatants.map((c) => ({
        id: c.id,
        name: c.name,
        kind: c.side === "pc" ? "pc" : "creature",
        linkedTokenId: c.linkedTokenId,
        isOwnedByMe: c.isOwnedByMe,
        isDefeated: c.isDefeated,
      }));
    }
    return obr.sceneTokens.map((t) => ({
      id: t.id,
      name: t.name,
      kind: "creature",
      linkedTokenId: t.id,
    }));
  }, [
    connector.isConnected,
    connector.fightState,
    connector.placements,
    isGm,
    activeBattle,
    effectivePlayerSnapshot,
    obr.sceneTokens,
  ]);

  const quickActor = useMemo(() => {
    if (connector.isConnected && connector.fightState) {
      const fs = connector.fightState;
      const fid = fs.fightId;
      if (isGm) {
        const chosen =
          (activeNpcCombatant?.externalId
            ? fs.combatants.find((c) => c.id === activeNpcCombatant.externalId)
            : undefined) ??
          fs.combatants.find((c) => c.id === fs.currentCombatantId) ??
          fs.combatants[0];
        return {
          id: chosen?.id ?? "",
          name: chosen?.name ?? "GM",
          tokenId: chosen
            ? connector.placements[`${fid}:${chosen.id}`]?.linkedTokenId
            : undefined,
        };
      }
      const owned =
        fs.combatants.find((c) => c.kind === "pc" && c.isOwnedByMe) ??
        (activeCharacter
          ? fs.combatants.find(
              (c) =>
                c.name.trim().toLowerCase() ===
                activeCharacter.name.trim().toLowerCase()
            )
          : undefined) ??
        fs.combatants.find((c) => c.id === fs.currentCombatantId);
      return {
        id: owned?.id ?? "",
        name: owned?.name ?? activeCharacter?.name ?? obr.playerName,
        tokenId:
          (owned
            ? connector.placements[`${fid}:${owned.id}`]?.linkedTokenId
            : undefined) ?? activeCharacter?.linkedTokenId,
      };
    }
    return {
      id: effectiveCombatSheet?.characterKey ?? "actor",
      name: effectiveCombatSheet?.name ?? obr.playerName,
      tokenId: effectiveCombatSheet?.linkedTokenId,
    };
  }, [
    connector.isConnected,
    connector.fightState,
    connector.placements,
    isGm,
    activeNpcCombatant,
    activeCharacter,
    effectiveCombatSheet,
    obr.playerName,
  ]);

  const showOfflineBanner = Boolean(
    connector.fightState && (connector.status === "error" || connector.error)
  );
  const offlineSyncedTime = connector.lastSyncedAt
    ? new Date(connector.lastSyncedAt).toLocaleTimeString([], {
        hour: "2-digit",
        minute: "2-digit",
      })
    : "";

  const activeSessionBeatsCount = activeFightSession?.events.length ?? 0;

  return (
    <div className="app-shell">
      <header className="app-header">
        <div className="brand">
          <img src={LOGO_URL} alt="" className="brand-icon" />
          <div style={{ minWidth: 0 }}>
            <h1 className="brand-title">
              {connector.isConnected ? "Fight" : "PF2e Flow"}
            </h1>
            <div className="brand-sub">
              {currentPhase === "free_roam"
                ? "Free Roam"
                : currentPhase === "initiative"
                ? "Initiative"
                : `Round ${isGm ? activeBattle?.round ?? 1 : effectivePlayerSnapshot?.round ?? 1}`}
              {!isGm && quickActor.name ? ` · ${quickActor.name}` : ""}
              {isGm ? ` · ${obr.role}` : ""}
            </div>
          </div>
        </div>

        <div className="btn-row" ref={menuRef}>
          {!obr.isObrAvailable && (
            <button
              type="button"
              className="header-status-pill"
              onClick={() => obr.setSimulatedRole(isGm ? "PLAYER" : "GM")}
              title="Switch between Player and GM view in standalone preview"
            >
              {obr.role}
            </button>
          )}

          <button
            type="button"
            className="header-status-pill"
            onClick={() => setConnectorOpen(true)}
            title={
              connector.isConnected
                ? `Connected to ${connector.me?.serverName ?? "Hub"} (${connector.config.transport.toUpperCase()})`
                : connector.error
                ? `Hub error: ${connector.error}`
                : "Connect to Party Hub"
            }
          >
            <span
              className={`status-dot ${
                connector.status === "error" || connector.error
                  ? "status-dot-err"
                  : connector.isConnected
                  ? "status-dot-ok"
                  : "status-dot-off"
              }`}
            />
            <span>
              {connector.status === "error" || (connector.isConnected && connector.error)
                ? "Hub offline"
                : connector.isConnected
                ? "Hub connected"
                : "Connect"}
            </span>
          </button>

          <button
            type="button"
            className="header-menu-btn"
            aria-label="Open menu"
            aria-expanded={menuOpen}
            onClick={() => setMenuOpen((o) => !o)}
          >
            <Menu size={17} />
          </button>

          {menuOpen && (
            <div className="header-menu-dropdown" role="menu">
              {isGm && (
                <>
                  <button
                    type="button"
                    className="header-menu-item"
                    role="menuitem"
                    onClick={() => {
                      setMenuOpen(false);
                      setTerrainOpen(true);
                    }}
                  >
                    <span className="header-menu-item-left">
                      <Mountain size={13} /> Map &amp; Terrain
                    </span>
                    {terrain.zones.length > 0 && (
                      <span className="badge">{terrain.zones.length}</span>
                    )}
                  </button>

                  <button
                    type="button"
                    className="header-menu-item"
                    role="menuitem"
                    onClick={() => {
                      setMenuOpen(false);
                      setFogOpen(true);
                    }}
                  >
                    <span className="header-menu-item-left">
                      <Eye size={13} /> Fog &amp; Vision
                    </span>
                    <span className="badge">
                      {fog.config.mode === "off"
                        ? "Off"
                        : fog.config.mode === "reveal_all"
                        ? "All"
                        : fog.config.directionalVisionEnabled
                        ? `${fog.config.defaultConeAngleDeg}°`
                        : "360°"}
                    </span>
                  </button>
                </>
              )}

              <button
                type="button"
                className="header-menu-item"
                role="menuitem"
                onClick={() => {
                  setMenuOpen(false);
                  setConnectorOpen(true);
                }}
              >
                <span className="header-menu-item-left">
                  <Plug size={13} /> Hub Connection
                </span>
              </button>

              {connector.isConnected && (
                <>
                  <div className="header-menu-divider" />
                  {isGm ? (
                    <>
                      <button
                        type="button"
                        className="header-menu-item"
                        role="menuitem"
                        onClick={() => {
                          setMenuOpen(false);
                          setActiveTab("party");
                        }}
                      >
                        <span className="header-menu-item-left">
                          <Users size={13} /> Party &amp; Sheets
                        </span>
                      </button>
                      <button
                        type="button"
                        className="header-menu-item"
                        role="menuitem"
                        onClick={() => {
                          setMenuOpen(false);
                          setActiveTab("flow");
                        }}
                      >
                        <span className="header-menu-item-left">
                          <Film size={13} /> Storyboard / Flow
                        </span>
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      className="header-menu-item"
                      role="menuitem"
                      onClick={() => {
                        setMenuOpen(false);
                        setActiveTab("sheet");
                      }}
                    >
                      <span className="header-menu-item-left">
                        <User size={13} /> Local Pathbuilder Sheet
                      </span>
                    </button>
                  )}
                </>
              )}

              <div className="header-menu-divider" />

              <button
                type="button"
                className="header-menu-item"
                role="menuitem"
                onClick={() => {
                  setMenuOpen(false);
                  setHelpOpen(true);
                }}
              >
                <span className="header-menu-item-left">
                  <HelpCircle size={13} /> Help Guide
                </span>
              </button>

              <button
                type="button"
                className="header-menu-item"
                role="menuitem"
                onClick={() => {
                  setMenuOpen(false);
                  setFeedbackOpen(true);
                }}
              >
                <span className="header-menu-item-left">
                  <MessageSquarePlus size={13} /> Feedback
                </span>
              </button>

              <div className="header-menu-divider" />

              <div style={{ padding: "2px 4px" }}>
                <div className="field-label" style={{ marginBottom: 4 }}>
                  Theme
                </div>
                <div className="theme-grid">
                  {APP_THEMES.map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      className="theme-swatch-btn"
                      aria-pressed={appTheme === t.id}
                      onClick={() => setAppTheme(t.id)}
                    >
                      <span className="theme-swatch-chip" aria-hidden="true">
                        <span style={{ background: t.swatchLeft }} />
                        <span style={{ background: t.swatchRight }} />
                      </span>
                      <span>{t.label}</span>
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>
      </header>

      <nav className="tab-bar" aria-label="Primary navigation">
        {/* Player Free Roam tab (only when no battle is initiated) */}
        {!isGm && currentPhase === "free_roam" && (
          <button
            type="button"
            className={`tab-btn ${activeTab === "explore" ? "tab-active" : ""}`}
            onClick={() => setActiveTab("explore")}
          >
            <Compass size={14} />
            <span>Explore</span>
          </button>
        )}

        {/* Battle tab: always for GM (Planner/Library/Live), only during Initiative/Combat for Players */}
        {(isGm || currentPhase !== "free_roam") && (
          <button
            type="button"
            className={`tab-btn ${activeTab === "battle" ? "tab-active" : ""}`}
            onClick={() => setActiveTab("battle")}
          >
            <Flame size={14} />
            <span>{connector.isConnected ? "Fight" : "Battle"}</span>
            {currentPhase === "initiative" && (
              <span className="tab-badge">INIT</span>
            )}
            {currentPhase === "combat" && (
              <span className="tab-badge">
                R{isGm ? activeBattle?.round ?? 1 : effectivePlayerSnapshot?.round ?? 1}
              </span>
            )}
          </button>
        )}

        {/* Actions (Combat) tab: ONLY available once battle enters active Combat rounds */}
        {currentPhase === "combat" && (
          <button
            type="button"
            className={`tab-btn ${activeTab === "combat" ? "tab-active" : ""}`}
            onClick={() => setActiveTab("combat")}
          >
            <Swords size={14} />
            <span>Actions</span>
          </button>
        )}

        {/* Party / Sheet tab: hidden in Hub mode unless standalone or player has a local sheet */}
        {isGm ? (
          !connector.isConnected && (
            <button
              type="button"
              className={`tab-btn ${activeTab === "party" ? "tab-active" : ""}`}
              onClick={() => setActiveTab("party")}
            >
              <Users size={14} />
              <span>Party</span>
            </button>
          )
        ) : (
          (!connector.isConnected || visiblePlayerSheets.length > 0) && (
            <button
              type="button"
              className={`tab-btn ${activeTab === "sheet" ? "tab-active" : ""}`}
              onClick={() => setActiveTab("sheet")}
            >
              <User size={14} />
              <span>Sheet</span>
            </button>
          )
        )}

        {/* Saves tab: standalone GM only during active combat or if pending saves exist */}
        {isGm &&
          !connector.isConnected &&
          (currentPhase === "combat" || pendingSaves.length > 0) && (
            <button
              type="button"
              className={`tab-btn ${activeTab === "gm" ? "tab-active" : ""}`}
              onClick={() => setActiveTab("gm")}
            >
              <ShieldAlert size={14} />
              <span>Saves</span>
              {pendingSaves.length > 0 && (
                <span className="tab-badge">{pendingSaves.length}</span>
              )}
            </button>
          )}

        {/* Flow tab: standalone GM only (reachable from Menu when connected to Hub) */}
        {isGm && !connector.isConnected && (
          <button
            type="button"
            className={`tab-btn ${activeTab === "flow" ? "tab-active" : ""}`}
            onClick={() => setActiveTab("flow")}
          >
            <Film size={14} />
            <span>Flow</span>
            {activeSessionBeatsCount > 0 && (
              <span className="tab-badge tab-badge-muted">
                {activeSessionBeatsCount}
              </span>
            )}
          </button>
        )}
      </nav>

      {/* Player PC + Pet/Companion/Familiar Switcher (visible whenever player owns 2+ sheets) */}
      {!isGm && visiblePlayerSheets.length > 1 && (
        <div
          className="actor-switcher"
          role="tablist"
          aria-label="Your characters and companions"
        >
          {visiblePlayerSheets.map((sheet) => {
            const isSelected = activeCharacter?.characterKey === sheet.characterKey;
            const isCompanion = (sheet.sheetKind ?? "character") !== "character";
            return (
              <button
                key={sheet.characterKey}
                type="button"
                role="tab"
                aria-selected={isSelected}
                className={`actor-pill ${isSelected ? "actor-pill-active" : ""}`}
                onClick={() => setActiveCharacterKey(sheet.characterKey)}
              >
                {isCompanion ? <PawPrint size={12} /> : <User size={12} />}
                <span>{sheet.name}</span>
              </button>
            );
          })}
        </div>
      )}

      {/* GM Active NPC / PC Switcher inside Combat when a battle is active */}
      {isGm &&
        activeTab === "combat" &&
        activeBattle?.status === "active" &&
        activeBattle.combatants.some((c) => c.side === "npc") && (
          <div className="actor-switcher" role="tablist" aria-label="Pilot NPC or PC">
            {activeBattle.combatants
              .filter((c) => c.side === "npc")
              .map((npc) => {
                const isSelected = activeNpcCombatant?.id === npc.id;
                return (
                  <button
                    key={npc.id}
                    type="button"
                    role="tab"
                    aria-selected={isSelected}
                    className={`actor-pill ${isSelected ? "actor-pill-active" : ""}`}
                    onClick={() => setActiveNpcCombatantId(npc.id)}
                  >
                    <Flame size={11} />
                    <span>{npc.name}</span>
                  </button>
                );
              })}
            {characters.length > 0 && (
              <button
                type="button"
                role="tab"
                aria-selected={!activeNpcCombatant}
                className={`actor-pill ${!activeNpcCombatant ? "actor-pill-active" : ""}`}
                onClick={() => setActiveNpcCombatantId(null)}
              >
                <User size={11} />
                <span>PCs</span>
              </button>
            )}
          </div>
        )}

      {/* Stitch-style Map Target Action Bar (appears when any monster/NPC/ally token is picked in Combat) */}
      {currentPhase === "combat" && selectedTarget && (
        <div className="target-action-bar" role="region" aria-label="Selected map target actions">
          <div className="target-action-label">
            <Crosshair size={13} style={{ color: "var(--accent)", flexShrink: 0 }} />
            <span className="target-action-name">{selectedTarget.name}</span>
          </div>
          <div className="btn-row" style={{ gap: 4, flexShrink: 0 }}>
            <button
              type="button"
              className="btn btn-primary btn-xs"
              onClick={() => {
                setUseFullCombatPanel(false);
                setRequestedQuickMode({ mode: "strike", nonce: Date.now() });
                setActiveTab("combat");
              }}
            >
              <Swords size={11} /> Strike
            </button>
            <button
              type="button"
              className="btn btn-secondary btn-xs"
              onClick={() => {
                setUseFullCombatPanel(false);
                setRequestedQuickMode({ mode: "spell", nonce: Date.now() });
                setActiveTab("combat");
              }}
            >
              <Sparkles size={11} /> Spell
            </button>
            <button
              type="button"
              className="btn btn-secondary btn-xs"
              onClick={() => {
                setUseFullCombatPanel(false);
                setRequestedQuickMode({ mode: "area", nonce: Date.now() });
                setActiveTab("combat");
              }}
            >
              <Flame size={11} /> Area
            </button>
            <button
              type="button"
              className="btn-icon"
              aria-label="Clear selected target"
              title="Clear selected target"
              onClick={() => setSelectedTarget(null)}
            >
              <X size={11} />
            </button>
          </div>
        </div>
      )}

      <main className="app-content">
        {showOfflineBanner && (
          <div className="offline-banner" role="alert">
            <span className="offline-banner-text">
              <WifiOff size={13} />
              <span>
                Hub offline
                {offlineSyncedTime ? ` · showing fight as of ${offlineSyncedTime}` : ""}
              </span>
            </span>
            <button
              type="button"
              className="btn btn-secondary btn-xs"
              onClick={() => {
                if (connector.status === "error") {
                  void connector.connect(connector.config);
                } else {
                  void connector.refreshNow();
                }
              }}
            >
              <RefreshCw size={11} /> Try now
            </button>
          </div>
        )}
        {isGm && terrain.pendingTriggers.length > 0 && (
          <div className="stack-xs" style={{ marginBottom: 8 }}>
            {terrain.pendingTriggers.map((trig) => {
              const linkedEnc = trig.linkedEncounterId
                ? plannedEncounters.find((e) => e.id === trig.linkedEncounterId)
                : undefined;
              return (
                <div
                  key={trig.id}
                  className="reminder-banner reminder-banner-persistent"
                  role="alert"
                >
                  <div>
                    <strong>
                      ⚠ {trig.tokenName} crossed &ldquo;{trig.zoneName}&rdquo;
                    </strong>
                    {trig.triggerNote && (
                      <div className="row-sub">{trig.triggerNote}</div>
                    )}
                    {trig.zoneKind === "pit" && (
                      <div className="row-sub">
                        Hidden Pit ({trig.elevationFt} ft · Reflex DC{" "}
                        {trig.dc ?? 15})
                      </div>
                    )}
                  </div>
                  <div className="btn-row" style={{ flexWrap: "wrap", gap: 5, marginTop: 4 }}>
                    {linkedEnc && (
                      <button
                        type="button"
                        className="btn btn-primary btn-xs"
                        onClick={() => {
                          terrain.updateZone(trig.zoneId, { triggered: true });
                          terrain.dismissTriggerAlert(trig.id);
                          void handleStartEncounter(linkedEnc, {
                            spawnPlannedUnplaced: true,
                          });
                        }}
                      >
                        Start &ldquo;{linkedEnc.name}&rdquo;
                      </button>
                    )}
                    {trig.zoneKind === "pit" && (
                      <button
                        type="button"
                        className="btn btn-secondary btn-xs"
                        onClick={() => {
                          terrain.updateZone(trig.zoneId, {
                            hidden: false,
                            triggered: true,
                          });
                          terrain.setTokenElevation(
                            trig.tokenId,
                            trig.elevationFt
                          );
                          terrain.dismissTriggerAlert(trig.id);
                          setUndoToast(
                            `Revealed pit "${trig.zoneName}" — ${trig.tokenName} dropped to ${trig.elevationFt} ft!`
                          );
                        }}
                      >
                        Reveal Pit &amp; Drop ({trig.elevationFt} ft)
                      </button>
                    )}
                    <button
                      type="button"
                      className="btn btn-ghost btn-xs"
                      onClick={() => {
                        terrain.updateZone(trig.zoneId, { triggered: true });
                        terrain.dismissTriggerAlert(trig.id);
                      }}
                    >
                      Allow Passage &amp; Dismiss
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
        {duePersistentNotice && (
          <div
            className="reminder-banner reminder-banner-persistent"
            style={{ marginBottom: 8, flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}
            role="alert"
          >
            <span>🔥 {duePersistentNotice}</span>
            <button
              type="button"
              className="btn btn-ghost btn-xs"
              onClick={() => setDuePersistentNotice(null)}
            >
              Dismiss
            </button>
          </div>
        )}
        {undoToast && (
          <div className="alert alert-success" style={{ marginBottom: 8 }}>
            <span>↩ {undoToast}</span>
          </div>
        )}
        {activeTab === "explore" && !isGm && (
          <ExplorationPanel
            activeCharacter={activeCharacter}
            resources={activeResources}
            postBattleNotice={postBattleNotice}
            onDismissNotice={() => setPostBattleNotice(null)}
            onOpenRestModal={() => setRestModalOpen(true)}
            onRequestSheetFromGm={handleRequestSheetFromGm}
          />
        )}

        {activeTab === "battle" && (
          <BattleTrackerPanel
            isGm={isGm}
            activeBattle={activeBattle}
            playerSnapshot={effectivePlayerSnapshot}
            encounters={plannedEncounters}
            customTemplates={monsterTemplates}
            characters={isGm ? characters : visiblePlayerSheets}
            gmSceneTokens={obr.gmSceneTokens}
            isObrAvailable={obr.isObrAvailable}
            activeNpcCombatantId={activeNpcCombatant?.id ?? null}
            catalogVersion={spellDbVersion}
            onSaveTemplate={handleSaveTemplate}
            onDeleteTemplate={handleDeleteTemplate}
            onSaveEncounter={handleSaveEncounter}
            onDeleteEncounter={handleDeleteEncounter}
            onStartEncounter={handleStartEncounter}
            onBeginCombat={handleBeginCombat}
            onUpdateBattle={persistAndSyncBattle}
            onEndBattle={handleEndBattle}
            onAdvanceTurn={handleAdvanceTurn}
            onRollNpcInit={handleRollNpcInit}
            onSortInit={handleSortInit}
            onActAsCombatant={(c) => {
              setActiveNpcCombatantId(c.id);
              setActiveTab("combat");
            }}
            onSpawnCombatantToken={handleSpawnCombatantToken}
            onToggleCombatantHidden={handleToggleCombatantHidden}
            onAddMonsterToLiveBattle={handleAddMonsterToLiveBattle}
            onSubmitPlayerInitiative={!isGm ? handleSubmitPlayerInitiative : undefined}
            isHubMode={connector.isConnected}
            onApplyCombatantHpDelta={
              connector.isConnected ? handleApplyCombatantHpDelta : undefined
            }
            onSetPlayerTempHp={
              !isGm && connector.isConnected ? handleSetPlayerTempHp : undefined
            }
            onSetCombatantCondition={
              connector.isConnected ? handleSetCombatantCondition : undefined
            }
            onRemoveCombatantCondition={
              connector.isConnected ? handleRemoveCombatantCondition : undefined
            }
            onPlayerEndTurn={!isGm ? handlePlayerEndTurnRelay : undefined}
            onPickTargetCombatant={
              currentPhase === "combat"
                ? (target) => {
                    const matchedToken = (isGm ? obr.gmSceneTokens : obr.sceneTokens).find(
                      (t) =>
                        (target.linkedTokenId && t.id === target.linkedTokenId) ||
                        t.name.trim().toLowerCase() ===
                          target.name.trim().toLowerCase()
                    );
                    setSelectedTarget(
                      matchedToken ?? {
                        id: target.linkedTokenId ?? target.id,
                        name: target.name,
                        position: { x: 0, y: 0 },
                      }
                    );
                  }
                : undefined
            }
            onOpenBattleConsole={
              isGm && !connector.isConnected && isBattleRealtimeConfigured()
                ? handleOpenBattleConsole
                : undefined
            }
            onRotateConsoleKey={
              isGm && !connector.isConnected && isBattleRealtimeConfigured()
                ? handleRotateConsoleKey
                : undefined
            }
            hubRoomId={
              isGm && !connector.isConnected && isBattleRealtimeConfigured()
                ? effectiveBridgeRoomId
                : undefined
            }
            hubSecret={
              isGm && !connector.isConnected && isBattleRealtimeConfigured()
                ? effectiveBridgeSecret
                : undefined
            }
          />
        )}
        {activeTab === "combat" && !useFullCombatPanel && (
          <QuickActionsPanel
            isGm={isGm}
            isHubMode={connector.isConnected}
            hubFightId={connector.fightState?.fightId}
            actorId={quickActor.id}
            actorName={quickActor.name}
            actorTokenId={quickActor.tokenId}
            activeCharacter={effectiveCombatSheet}
            combatants={quickActionCombatants}
            selectedTarget={selectedTarget}
            requestedMode={requestedQuickMode}
            isObrAvailable={obr.isObrAvailable}
            isAoeToolActive={isAoeToolActive}
            lastCapturedArea={capturedArea}
            onConsumeCapturedArea={() => setCapturedArea(null)}
            turnEconomy={effectiveTurnEco}
            onUpdateTurnEconomy={handleUpdateEffectiveTurnEconomy}
            onEndTurn={handlePlayerEndTurnRelay}
            endTurnDisabled={Boolean(
              !isGm &&
                connector.isConnected &&
                connector.fightState?.canEndTurn !== true
            )}
            endTurnDisabledReason="Waiting for your turn on Hub"
            onSendHubCommand={
              connector.isConnected
                ? (cmd) => connector.sendCommand(cmd)
                : undefined
            }
            onLogStandaloneEvent={handleLogCombatEvent}
            playerId={obr.playerId}
            onSwitchToFullPanel={() => setUseFullCombatPanel(true)}
          />
        )}
        {activeTab === "combat" && useFullCombatPanel && (
          <div className="panel-stack">
            <button
              type="button"
              className="qa-mode-link"
              onClick={() => setUseFullCombatPanel(false)}
            >
              <SlidersHorizontal
                size={11}
                style={{ verticalAlign: "middle", marginRight: 4 }}
              />
              Switch back to simplified Strike | Area
            </button>
            <CombatActionPanel
            isGm={isGm}
            fightSessions={fightSessions}
            activeSessionId={activeSessionId}
            onSelectActiveSession={handleSelectActiveSession}
            onCreateFightSession={handleCreateFightSession}
            activeCharacter={effectiveCombatSheet}
            turnEconomy={effectiveTurnEco}
            onUpdateTurnEconomy={handleUpdateEffectiveTurnEconomy}
            selectedTarget={selectedTarget}
            sceneTokens={obr.sceneTokens}
            playerId={obr.playerId}
            isObrAvailable={obr.isObrAvailable}
            isAoeToolActive={isAoeToolActive}
            aoePreview={aoePreview}
            spellDbVersion={spellDbVersion}
            pendingMovement={activePendingMovement}
            latestEventId={latestEventId}
            quickSpellRequest={quickSpellRequest}
            onClearQuickSpell={() => setQuickSpellRequest(null)}
            onConsumePendingMovement={handleClearActiveMovement}
            onDismissPendingMovement={handleClearActiveMovement}
            onSelectTarget={setSelectedTarget}
            onUpdateCharacter={handleUpdateCombatSheet}
            onSaveSpellMetadata={handleSaveSpellMetadata}
            onLogCombatEvent={handleLogCombatEvent}
            targetConcealment={activeFightSession?.targetConcealment}
            onSetTargetConcealment={handleSetTargetConcealment}
            allyTokenIds={effectiveAllyTokenIds}
            canUndo={undoStack.length > 0}
            undoLabel={undoStack[undoStack.length - 1]?.label}
            onUndo={handleUndo}
            onOpenRestModal={() => setRestModalOpen(true)}
            monsterContext={
              isGm && activeNpcCombatant && activeNpcTemplate
                ? {
                    template: activeNpcTemplate,
                    combatant: activeNpcCombatant,
                    onSpendAbilityUse: (abName) => {
                      const cur = latestRef.current.activeBattle;
                      if (!cur) return;
                      persistAndSyncBattle({
                        ...cur,
                        combatants: cur.combatants.map((c) =>
                          c.id === activeNpcCombatant.id
                            ? {
                                ...c,
                                expendedAbilityUses: {
                                  ...(c.expendedAbilityUses ?? {}),
                                  [abName]:
                                    (c.expendedAbilityUses?.[abName] ?? 0) + 1,
                                },
                              }
                            : c
                        ),
                        updatedAt: Date.now(),
                      });
                    },
                  }
                : null
            }
            onApplyOutcomeToBattle={
              isGm &&
              activeBattle?.status === "active" &&
              activeBattle.visibility.autoApplyCombatOutcomes === false
                ? handleApplyOutcomeToBattle
                : undefined
            }
            serverTicksFrightened={Boolean(
              connector.isConnected &&
                connector.me?.capabilities.serverTicksFrightened
            )}
            onConnectorEndTurn={handlePlayerEndTurnRelay}
            endTurnDisabled={Boolean(
              !isGm &&
                connector.isConnected &&
                connector.fightState?.canEndTurn !== true
            )}
            endTurnDisabledReason="Waiting for your turn on Hub"
          />
          </div>
        )}

        {activeTab === "party" && isGm && (
          <GmPartyPanel
            partyPlayers={obr.partyPlayers}
            characters={characters}
            visualProfiles={visualProfiles}
            assignments={assignments}
            sceneTokens={obr.sceneTokens}
            fightSessionsCount={fightSessions.length}
            cloudCampaignCode={cloudCampaignCode}
            autoSyncEnabled={autoSyncEnabled}
            isCloudBusy={isCloudBusy}
            lastCloudSyncedAt={lastCloudSyncedAt}
            cloudError={cloudError}
            onChangeCloudCode={handleChangeCloudCode}
            onToggleAutoSync={handleToggleAutoSync}
            onPushToCloud={handlePushToCloud}
            onPullFromCloud={handlePullFromCloud}
            onBuildCampaignBackup={buildCampaignBackup}
            onRestoreCampaignBackup={handleRestoreCampaignBackup}
            onImportCharacter={handleImportCharacter}
            onUpdateCharacter={handleUpdateCharacter}
            onDeleteCharacter={handleDeleteCharacter}
            onSaveVisualProfile={handleSaveVisualProfile}
            onUpdatePlayerAssignment={handleUpdatePlayerAssignment}
            onPushPlayerSheets={pushPlayerSheets}
            onPartyTenMinRest={handlePartyTenMinRest}
            onPartyDailyPrep={handlePartyDailyPrep}
          />
        )}

        {activeTab === "sheet" && !isGm && (
          <PathbuilderPanel
            activeCharacter={activeCharacter}
            visualProfile={activeVisualProfile}
            resources={activeResources}
            sceneTokens={obr.sceneTokens}
            gmSyncNotice={gmSyncNotice}
            onRequestSheetFromGm={handleRequestSheetFromGm}
            onUpdateCharacter={handleUpdateCharacter}
            onSaveVisualProfile={handleSaveVisualProfile}
            onUpdateResources={handleUpdateResources}
            onQuickTargetSpell={handleQuickTargetSpell}
            onOpenRestModal={() => setRestModalOpen(true)}
          />
        )}

        {activeTab === "gm" && isGm && (
          <GmSaveQueue
            pendingSaves={pendingSaves}
            activeBattle={activeBattle}
            monsterTemplates={allMonsterTemplates}
            onResolveSave={handleResolveSave}
            onDismissSave={handleDismissSave}
            onApplyOutcomeToBattle={
              activeBattle?.status === "active"
                ? handleApplyOutcomeToBattle
                : undefined
            }
            canUndo={undoStack.length > 0}
            undoLabel={undoStack[undoStack.length - 1]?.label}
            onUndo={handleUndo}
          />
        )}

        {activeTab === "flow" && isGm && (
          <StoryboardPanel
            sessions={fightSessions}
            activeSessionId={activeSessionId}
            characters={characters}
            visualProfiles={visualProfiles}
            onCreateSession={handleCreateFightSession}
            onClearSessionEvents={handleClearSessionEvents}
            onDeleteSession={handleDeleteSession}
          />
        )}
      </main>

      {restModalOpen && activeCharacter && (
        <TenMinRestModal
          character={activeCharacter}
          resources={activeResources}
          onApply={handleApplyTenMinRest}
          onClose={() => setRestModalOpen(false)}
        />
      )}

      {connectorOpen && (
        <ConnectorDrawer
          connector={connector}
          isGm={isGm}
          activeBattle={activeBattle}
          sceneTokens={obr.gmSceneTokens}
          monsterTemplates={allMonsterTemplates}
          onClose={() => setConnectorOpen(false)}
        />
      )}

      {isGm && fogOpen && (
        <FogDrawer
          fog={fog}
          isGm={isGm}
          isObrAvailable={obr.isObrAvailable}
          characters={characters}
          playerOwnedSheets={visiblePlayerSheets}
          sceneTokens={isGm ? obr.gmSceneTokens : obr.sceneTokens}
          partyPlayers={obr.partyPlayers}
          onClose={() => setFogOpen(false)}
        />
      )}

      {isGm && terrainOpen && (
        <TerrainMovementDrawer
          terrain={terrain}
          isGm={isGm}
          isObrAvailable={obr.isObrAvailable}
          activeCharacter={activeCharacter}
          characters={characters}
          encounters={plannedEncounters}
          sceneTokens={isGm ? obr.gmSceneTokens : obr.sceneTokens}
          movementMode={movementMode}
          onChangeMovementMode={handleChangeMovementMode}
          onUpdateCharacterSpeeds={handleUpdateCharacterSpeeds}
          onTriggerQuickCheck={(chk) => {
            setTerrainOpen(false);
            setActiveMovementCheck(chk);
          }}
          onClose={() => setTerrainOpen(false)}
        />
      )}

      {activeMovementCheck && (
        <MovementCheckModal
          check={activeMovementCheck}
          character={activeCharacter}
          onResolve={handleResolveMovementCheck}
          onCancel={() => setActiveMovementCheck(null)}
        />
      )}

      {helpOpen && (
        <HelpModal role={obr.role} onClose={() => setHelpOpen(false)} />
      )}

      {feedbackOpen && (
        <FeedbackDrawer
          role={obr.role}
          playerName={obr.playerName}
          isObrAvailable={obr.isObrAvailable}
          activeTab={activeTab}
          onClose={() => setFeedbackOpen(false)}
        />
      )}
    </div>
  );
}

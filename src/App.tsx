import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Swords,
  User,
  Users,
  ShieldAlert,
  Film,
  PawPrint,
  MessageSquarePlus,
} from "lucide-react";
import { ICON_URL } from "./core/constants";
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
  CampaignBackupDocument,
  CharacterSheet,
  CombatEvent,
  FightSession,
  PendingMovement,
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
  broadcastCombatEvent,
  broadcastPcVitalsPatch,
  broadcastPlayerSheetAssigned,
  broadcastSaveResolved,
  broadcastSheetSyncRequest,
  subscribeCastFlash,
  subscribeCombatEvent,
  subscribePcVitalsPatch,
  subscribePlayerSheetAssigned,
  subscribeSaveRequested,
  subscribeSaveResolved,
  subscribeSheetSyncRequest,
} from "./features/obr/broadcast";
import { useObrContext } from "./features/obr/useObrContext";
import {
  clearAllCastFlashes,
  registerAoeTool,
  renderCastFlash,
  type AoeLivePreviewState,
} from "./features/aoe/aoeTool";
import {
  getEffectiveConditions,
  normalizeConditions,
} from "./features/combat/conditions";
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
import { TenMinRestModal } from "./features/combat/TenMinRestModal";
import { applyDailyPrep, applyTenMinuteRest } from "./features/combat/restUtils";
import { GmSaveQueue } from "./features/gm/GmSaveQueue";
import { GmPartyPanel } from "./features/gm/GmPartyPanel";
import { StoryboardPanel } from "./features/storyboard/StoryboardPanel";
import { FeedbackDrawer } from "./features/feedback/FeedbackDrawer";

type ActiveTab = "combat" | "sheet" | "party" | "gm" | "flow";

export function App() {
  const obr = useObrContext();
  const isGm = obr.role === "GM";

  const [hasHydrated, setHasHydrated] = useState(false);
  const [activeTab, setActiveTab] = useState<ActiveTab>("combat");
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
  const [turnEconomyByChar, setTurnEconomyByChar] = useState<
    Record<string, TurnEconomyState>
  >({});
  const [undoStack, setUndoStack] = useState<UndoEntry[]>([]);
  const [undoToast, setUndoToast] = useState<string | null>(null);
  const [restModalOpen, setRestModalOpen] = useState<boolean>(false);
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
  });
  latestRef.current = {
    characters,
    visualProfiles,
    assignments,
    customSpells,
    fightSessions,
    activeSessionId,
  };

  // Default Campaign Code to OBR.room.id if user hasn't set one yet
  useEffect(() => {
    if (obr.roomId && !cloudCampaignCode.trim()) {
      setCloudCampaignCode(obr.roomId);
      saveCampaignCode(obr.roomId);
    }
  }, [obr.roomId, cloudCampaignCode]);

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
      ] = await Promise.all([
        localStore.loadCharacters(),
        localStore.loadVisualProfiles(),
        localStore.loadResources(),
        localStore.loadFightSessions(),
        localStore.loadPendingSaves(),
        localStore.loadAssignments(),
        localStore.loadCustomSpells(),
      ]);
      if (!mounted) return;

      hydrateCustomSpellDict(loadedCustomSpells);
      setCustomSpells(loadedCustomSpells);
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

      // Pull live AoN spells & feat actions from Supabase (non-blocking)
      void syncAonCatalogFromSupabase().then(({ spellsLoaded, actionsLoaded }) => {
        if (mounted && (spellsLoaded > 0 || actionsLoaded > 0)) {
          setSpellDbVersion((v) => v + 1);
        }
      });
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
      onPreviewUpdate: setAoePreview,
      onToolActiveChange: setIsAoeToolActive,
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
  }, [obr.isReady, obr.playerId]);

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

  // Subscribe to OBR.broadcast events (no room metadata touched)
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
      appendEventToActiveSession(event);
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
    });

    if (!isGm) {
      void broadcastSheetSyncRequest({
        playerId: obr.playerId,
        playerName: obr.playerName,
      });
    }

    return () => {
      unsubSaveReq();
      unsubSaveRes();
      unsubCombat();
      unsubCastFlash();
      unsubSheetAssigned();
      unsubSyncReq();
      unsubVitals();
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
      setCharacters((prev) =>
        prev.map((c) => (c.characterKey === sheet.characterKey ? sheet : c))
      );
      void localStore.saveCharacter(sheet);
      void broadcastPcVitalsPatch({
        characterKey: sheet.characterKey,
        senderPlayerId: obr.playerId,
        currentHp: sheet.currentHp,
        shield: sheet.shield,
        activeConditions: normalizeConditions(sheet.activeConditions),
        persistentDamage: sheet.persistentDamage ?? [],
        dying: sheet.dying ?? 0,
        wounded: sheet.wounded ?? 0,
        heroPoints: sheet.heroPoints ?? 1,
        updatedAt: Date.now(),
      });
    },
    [obr.playerId]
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
      const prevRes = resourcesMap[charKey];
      const prevChar = latestRef.current.characters.find(
        (c) => c.characterKey === charKey
      );
      setUndoStack((prev) =>
        pushUndoEntry(prev, {
          id: crypto.randomUUID(),
          label: event.actionName,
          timestamp: Date.now(),
          eventId: event.id,
          sessionId: latestRef.current.activeSessionId,
          characterKey: charKey,
          previousTurnEconomy: prevEco,
          previousResources: prevRes ? { ...prevRes, expendedSlots: { ...prevRes.expendedSlots } } : undefined,
          previousCharacter: prevChar,
        })
      );
      setLatestEventId(event.id);
      if (isGm) {
        appendEventToActiveSession(event);
      }
      void broadcastCombatEvent(event);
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
          restoredPendingSave: request,
        })
      );
      setLatestEventId(event.id);
      if (isGm) {
        appendEventToActiveSession(event);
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

  const activeTurnEconomyKey = activeCharacter?.characterKey ?? "default";
  const activeTurnEconomy: TurnEconomyState = useMemo(
    () => turnEconomyByChar[activeTurnEconomyKey] ?? createFreshTurnEconomy(),
    [turnEconomyByChar, activeTurnEconomyKey]
  );

  const handleUpdateTurnEconomy = useCallback(
    (updater: (prev: TurnEconomyState) => TurnEconomyState) => {
      setTurnEconomyByChar((prev) => {
        const current = prev[activeTurnEconomyKey] ?? createFreshTurnEconomy();
        return {
          ...prev,
          [activeTurnEconomyKey]: updater(current),
        };
      });
    },
    [activeTurnEconomyKey]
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
          const updated: FightSession = {
            ...s,
            updatedAt: Date.now(),
            events: s.events.filter((e) => e.id !== entry.eventId),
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
      setCharacters((prev) =>
        prev.map((c) => (c.characterKey === sheet.characterKey ? sheet : c))
      );
      void localStore.saveCharacter(sheet);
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

  const activeSessionBeatsCount = activeFightSession?.events.length ?? 0;

  return (
    <div className="app-shell">
      <header className="app-header">
        <div className="brand">
          <img src={ICON_URL} alt="" className="brand-icon" />
          <div>
            <h1 className="brand-title">PF2e Flow Fight Tracker</h1>
            <div className="brand-sub">
              {obr.isObrAvailable ? `OBR · ${obr.role}` : `Standalone Preview · ${obr.role}`}
              {!isGm && activeCharacter ? ` · ${activeCharacter.name}` : ""}
              {isGm
                ? ` · ${obr.partyPlayers.length} player${obr.partyPlayers.length === 1 ? "" : "s"}`
                : ""}
            </div>
          </div>
        </div>

        <div className="btn-row">
          {!obr.isObrAvailable && (
            <button
              type="button"
              className="btn btn-secondary btn-xs"
              onClick={() => obr.setSimulatedRole(isGm ? "PLAYER" : "GM")}
              title="Switch between Player and GM view in standalone browser preview"
            >
              Role: {obr.role}
            </button>
          )}
          <button
            type="button"
            className="btn btn-ghost btn-xs"
            onClick={() => setFeedbackOpen(true)}
            title="Submit a suggestion or bug report"
          >
            <MessageSquarePlus size={12} /> Feedback
          </button>
        </div>
      </header>

      <nav className="tab-bar" aria-label="Primary navigation">
        <button
          type="button"
          className={`tab-btn ${activeTab === "combat" ? "tab-active" : ""}`}
          onClick={() => setActiveTab("combat")}
        >
          <Swords size={14} />
          <span>Combat</span>
        </button>

        {isGm ? (
          <button
            type="button"
            className={`tab-btn ${activeTab === "party" ? "tab-active" : ""}`}
            onClick={() => setActiveTab("party")}
          >
            <Users size={14} />
            <span>Party</span>
          </button>
        ) : (
          <button
            type="button"
            className={`tab-btn ${activeTab === "sheet" ? "tab-active" : ""}`}
            onClick={() => setActiveTab("sheet")}
          >
            <User size={14} />
            <span>Sheet</span>
          </button>
        )}

        {isGm && (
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

        {isGm && (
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

      <main className="app-content">
        {undoToast && (
          <div className="alert alert-success" style={{ marginBottom: 8 }}>
            <span>↩ {undoToast}</span>
          </div>
        )}
        {activeTab === "combat" && (
          <CombatActionPanel
            isGm={isGm}
            fightSessions={fightSessions}
            activeSessionId={activeSessionId}
            onSelectActiveSession={handleSelectActiveSession}
            onCreateFightSession={handleCreateFightSession}
            activeCharacter={activeCharacter}
            turnEconomy={activeTurnEconomy}
            onUpdateTurnEconomy={handleUpdateTurnEconomy}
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
            onUpdateCharacter={handleUpdateCharacter}
            onSaveSpellMetadata={handleSaveSpellMetadata}
            onLogCombatEvent={handleLogCombatEvent}
            targetConcealment={activeFightSession?.targetConcealment}
            onSetTargetConcealment={handleSetTargetConcealment}
            allyTokenIds={allyTokenIds}
            canUndo={undoStack.length > 0}
            undoLabel={undoStack[undoStack.length - 1]?.label}
            onUndo={handleUndo}
            onOpenRestModal={() => setRestModalOpen(true)}
          />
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
            onResolveSave={handleResolveSave}
            onDismissSave={handleDismissSave}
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

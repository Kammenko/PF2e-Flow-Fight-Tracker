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
import { localStore } from "./core/storage";
import type {
  CharacterSheet,
  CombatEvent,
  PendingMovement,
  PlayerSheetAssignment,
  SaveRequestPayload,
  SaveTargetOutcome,
  SessionResources,
  StoredSpellMetadata,
  TokenRef,
  VisualProfile,
} from "./core/types";
import {
  hydrateCustomSpellDict,
  upsertCustomSpellInCache,
} from "./features/pathbuilder/spellDict";
import { registerCombatContextMenu } from "./features/obr/contextMenu";
import { registerMovementTracker } from "./features/obr/movementTracker";
import {
  broadcastCombatEvent,
  broadcastPlayerSheetAssigned,
  broadcastSaveResolved,
  broadcastSheetSyncRequest,
  subscribeCastFlash,
  subscribeCombatEvent,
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
import { getEffectiveConditions } from "./features/combat/conditions";
import { PathbuilderPanel } from "./features/pathbuilder/PathbuilderPanel";
import { CombatActionPanel } from "./features/combat/CombatActionPanel";
import { GmSaveQueue } from "./features/gm/GmSaveQueue";
import { GmPartyPanel } from "./features/gm/GmPartyPanel";
import { StoryboardPanel } from "./features/storyboard/StoryboardPanel";
import { FeedbackDrawer } from "./features/feedback/FeedbackDrawer";

type ActiveTab = "combat" | "sheet" | "party" | "gm" | "flow";

export function App() {
  const obr = useObrContext();
  const isGm = obr.role === "GM";

  const [activeTab, setActiveTab] = useState<ActiveTab>("combat");
  const [characters, setCharacters] = useState<CharacterSheet[]>([]);
  const [activeCharacterKey, setActiveCharacterKey] = useState<string>("");
  const [visualProfiles, setVisualProfiles] = useState<VisualProfile[]>([]);
  const [assignments, setAssignments] = useState<PlayerSheetAssignment[]>([]);
  const [resourcesMap, setResourcesMap] = useState<Record<string, SessionResources>>({});
  const [combatLog, setCombatLog] = useState<CombatEvent[]>([]);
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
  const [aoePreview, setAoePreview] = useState<AoeLivePreviewState>({
    squaresCount: 0,
    caughtTargets: [],
  });
  const [quickSpellRequest, setQuickSpellRequest] = useState<{
    spellName: string;
    rank: number;
    spellDc: number;
  } | null>(null);

  const latestRef = useRef({
    characters,
    visualProfiles,
    assignments,
  });
  latestRef.current = { characters, visualProfiles, assignments };

  // Enforce role-appropriate tabs (Players see only Combat & Sheet; GM sees Combat, Party, Saves, Flow)
  useEffect(() => {
    if (isGm && activeTab === "sheet") {
      setActiveTab("party");
    } else if (!isGm && (activeTab === "party" || activeTab === "gm" || activeTab === "flow")) {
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
        events,
        saves,
        loadedAssignments,
        customSpells,
      ] = await Promise.all([
        localStore.loadCharacters(),
        localStore.loadVisualProfiles(),
        localStore.loadResources(),
        localStore.loadCombatLog(),
        localStore.loadPendingSaves(),
        localStore.loadAssignments(),
        localStore.loadCustomSpells(),
      ]);
      if (!mounted) return;
      hydrateCustomSpellDict(customSpells);
      setSpellDbVersion((v) => v + 1);
      setCharacters(chars);
      if (chars.length > 0) {
        setActiveCharacterKey(chars[0].characterKey);
      }
      setVisualProfiles(profiles);
      setResourcesMap(
        Object.fromEntries(resources.map((r) => [r.characterKey, r]))
      );
      setCombatLog(events);
      if (events.length > 0) {
        setLatestEventId(events[events.length - 1].id);
      }
      setPendingSaves(saves);
      setAssignments(loadedAssignments);
    }
    void hydrate();
    return () => {
      mounted = false;
    };
  }, []);

  // Register OBR token context menu & custom AoE tool when ready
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
      onCastCommitted: () => {
        // Handled via broadcast subscription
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
      setCombatLog((prev) => {
        if (prev.some((e) => e.id === event.id)) return prev;
        void localStore.saveCombatEvent(event);
        return [...prev, event];
      });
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

      // Upgrade any pre-session name-based slot to the live OBR playerId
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

    // When a Player finishes loading in OBR, ask the GM for their assigned sheets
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
    };
  }, [obr.isReady, obr.playerId, obr.playerName, isGm, pushPlayerSheets]);

  // For Players in standalone preview, scope visible characters to their own assignment if present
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

  const handleUpdateCharacter = useCallback((sheet: CharacterSheet) => {
    setCharacters((prev) =>
      prev.map((c) => (c.characterKey === sheet.characterKey ? sheet : c))
    );
    void localStore.saveCharacter(sheet);
  }, []);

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
      setLatestEventId(event.id);
      if (isGm) {
        setCombatLog((prev) => {
          if (prev.some((e) => e.id === event.id)) return prev;
          return [...prev, event];
        });
        void localStore.saveCombatEvent(event);
      }
      void broadcastCombatEvent(event);
    },
    [isGm]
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

      handleLogCombatEvent(event);
      void broadcastSaveResolved({
        requestId: request.id,
        resolvedAt: Date.now(),
        resolvedByPlayerId: obr.playerId,
        outcomes,
      });
    },
    [handleLogCombatEvent, obr.playerId, pendingMovements]
  );

  const handleDismissSave = useCallback((requestId: string) => {
    setPendingSaves((prev) => prev.filter((p) => p.id !== requestId));
    void localStore.deletePendingSave(requestId);
  }, []);

  const handleClearCombatLog = useCallback(() => {
    setCombatLog([]);
    void localStore.clearCombatLog();
  }, []);

  const handleSaveSpellMetadata = useCallback((entry: StoredSpellMetadata) => {
    upsertCustomSpellInCache(entry);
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
            title="Submit a suggestion or bug report to GitHub Issues"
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
            {combatLog.length > 0 && (
              <span className="tab-badge tab-badge-muted">{combatLog.length}</span>
            )}
          </button>
        )}
      </nav>

      {/* Player PC + Pet/Companion/Familiar Switcher (visible whenever player owns 2+ sheets) */}
      {!isGm && visiblePlayerSheets.length > 1 && (
        <div className="actor-switcher" role="tablist" aria-label="Your characters and companions">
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
        {activeTab === "combat" && (
          <CombatActionPanel
            activeCharacter={activeCharacter}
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
          />
        )}

        {activeTab === "party" && isGm && (
          <GmPartyPanel
            partyPlayers={obr.partyPlayers}
            characters={characters}
            visualProfiles={visualProfiles}
            assignments={assignments}
            sceneTokens={obr.sceneTokens}
            onImportCharacter={handleImportCharacter}
            onUpdateCharacter={handleUpdateCharacter}
            onDeleteCharacter={handleDeleteCharacter}
            onSaveVisualProfile={handleSaveVisualProfile}
            onUpdatePlayerAssignment={handleUpdatePlayerAssignment}
            onPushPlayerSheets={pushPlayerSheets}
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
          />
        )}

        {activeTab === "gm" && isGm && (
          <GmSaveQueue
            pendingSaves={pendingSaves}
            onResolveSave={handleResolveSave}
            onDismissSave={handleDismissSave}
          />
        )}

        {activeTab === "flow" && isGm && (
          <StoryboardPanel
            events={combatLog}
            characters={characters}
            visualProfiles={visualProfiles}
            onClearLog={handleClearCombatLog}
          />
        )}
      </main>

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

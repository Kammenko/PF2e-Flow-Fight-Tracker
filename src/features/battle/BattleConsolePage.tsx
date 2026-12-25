import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ChevronLeft,
  ChevronRight,
  CloudDownload,
  CloudUpload,
  Eye,
  EyeOff,
  Film,
  HelpCircle,
  Plug,
  RefreshCw,
  ShieldAlert,
  Swords,
  Wifi,
  WifiOff,
} from "lucide-react";
import { LOGO_URL } from "../../core/constants";
import {
  createBattleConsoleClient,
  isBattleRealtimeConfigured,
  parseBattleConsoleLocation,
  type BattleConsoleClientHandle,
  type ConsoleCommand,
} from "../../core/battleRealtimeBridge";
import {
  isCloudSyncConfigured,
  loadSavedCampaignCode,
  pullCampaignFromCloud,
  pushCampaignToCloud,
  saveCampaignCode,
} from "../../core/cloudSync";
import { syncAonCatalogFromSupabase } from "../../core/aonCatalogSync";
import { createDefaultFightSession, localStore } from "../../core/storage";
import type {
  ActiveBattleState,
  BattleCombatant,
  CampaignBackupDocument,
  CharacterSheet,
  CombatEvent,
  MonsterTemplate,
  PlannedEncounter,
  PlayerHpVisibility,
  SaveRequestPayload,
  TokenRef,
} from "../../core/types";
import {
  createFreshTurnEconomy,
  type TurnEconomyState,
} from "../combat/turnEconomy";
import { CombatActionPanel } from "../combat/CombatActionPanel";
import { GmSaveQueue } from "../gm/GmSaveQueue";
import {
  advanceBattleTurn,
  beginActiveCombat,
  createBattleFromEncounter,
  monsterToCharacterSheet,
  rollNpcInitiatives,
  sortCombatantsByInitiative,
} from "./battleEngine";
import { getBestiaryTemplates } from "./monsterCatalog";
import { BattleTrackerPanel } from "./BattleTrackerPanel";
import { EncounterPlannerPanel } from "./EncounterPlannerPanel";
import { HubSyncDrawer } from "./HubSyncDrawer";
import { HelpModal } from "../help/HelpModal";
import { MonsterLibraryPanel } from "./MonsterLibraryPanel";
import { normalizeConditions } from "../combat/conditions";
import { applyBattleOutcomeToCombatants } from "../../core/reviewFixHelpers";

type ConsoleMode = "live" | "planner" | "library";

const HP_MODE_CYCLE: PlayerHpVisibility[] = ["status_bar", "exact", "hidden"];
const HP_MODE_LABELS: Record<PlayerHpVisibility, string> = {
  hidden: "HP: Hidden",
  status_bar: "HP: Bar",
  exact: "HP: Exact",
};

export function BattleConsolePage() {
  const locInfo = useMemo(
    () =>
      parseBattleConsoleLocation({
        search: window.location.search,
        hash: window.location.hash,
      }),
    []
  );
  const isTethered = Boolean(
    locInfo.roomId && locInfo.secret && isBattleRealtimeConfigured()
  );

  const [mode, setMode] = useState<ConsoleMode>("live");
  const [obrConnected, setObrConnected] = useState<boolean>(false);
  const [catalogVersion, setCatalogVersion] = useState<number>(0);

  // Shared state (populated via Realtime bridge when tethered, or IndexedDB/Cloud Sync in standalone prep)
  const [activeBattle, setActiveBattle] = useState<ActiveBattleState | null>(null);
  const [plannedEncounters, setPlannedEncounters] = useState<PlannedEncounter[]>([]);
  const [monsterTemplates, setMonsterTemplates] = useState<MonsterTemplate[]>([]);
  const [characters, setCharacters] = useState<CharacterSheet[]>([]);
  const [gmSceneTokens, setGmSceneTokens] = useState<TokenRef[]>([]);
  const [sceneTokens, setSceneTokens] = useState<TokenRef[]>([]);
  const [pendingSaves, setPendingSaves] = useState<SaveRequestPayload[]>([]);
  const [activeSessionName, setActiveSessionName] = useState<string>("Active Fight");
  const [activeSessionId, setActiveSessionId] = useState<string>("console-session");
  const [recentEvents, setRecentEvents] = useState<CombatEvent[]>([]);
  const [turnEconomyByChar, setTurnEconomyByChar] = useState<
    Record<string, TurnEconomyState>
  >({});
  const [activeNpcCombatantId, setActiveNpcCombatantId] = useState<string | null>(null);
  const [selectedTarget, setSelectedTarget] = useState<TokenRef | null>(null);
  const [selectedEncounterId, setSelectedEncounterId] = useState<string>("");
  const [hubDrawerOpen, setHubDrawerOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);

  // Standalone between-session Cloud Sync state
  const [campaignCode, setCampaignCode] = useState<string>(() => loadSavedCampaignCode());
  const [cloudBusy, setCloudBusy] = useState(false);
  const [cloudNotice, setCloudNotice] = useState<string | null>(null);

  const clientRef = useRef<BattleConsoleClientHandle | null>(null);

  // Hydrate AoN catalog + local IndexedDB (used in standalone prep mode)
  useEffect(() => {
    let mounted = true;
    void syncAonCatalogFromSupabase().then(({ spellsLoaded, actionsLoaded, monstersLoaded }) => {
      if (mounted && (spellsLoaded > 0 || actionsLoaded > 0 || monstersLoaded > 0)) {
        setCatalogVersion((v) => v + 1);
      }
    });

    if (!isTethered) {
      setMode("planner");
      void Promise.all([
        localStore.loadMonsterTemplates(),
        localStore.loadPlannedEncounters(),
        localStore.loadCharacters(),
        localStore.loadActiveBattle(),
      ]).then(([tpls, encs, chars, battle]) => {
        if (!mounted) return;
        setMonsterTemplates(tpls);
        setPlannedEncounters(encs);
        setCharacters(chars);
        setActiveBattle(battle);
        if (encs[0]) setSelectedEncounterId(encs[0].id);
      });
    }

    return () => {
      mounted = false;
    };
  }, [isTethered]);

  // Connect live Supabase Realtime bridge when tethered to OBR
  useEffect(() => {
    if (!isTethered || !locInfo.roomId || !locInfo.secret) return;
    const handle = createBattleConsoleClient({
      roomId: locInfo.roomId,
      secret: locInfo.secret,
      onConnectedChange: setObrConnected,
      onBattleState: (p) => {
        setActiveBattle(p.activeBattle);
        setTurnEconomyByChar(p.turnEconomyByChar);
        setActiveNpcCombatantId(p.activeNpcCombatantId);
      },
      onLibraryState: (p) => {
        setMonsterTemplates(p.monsterTemplates);
        setPlannedEncounters(p.plannedEncounters);
        setCharacters(p.characters);
        setSelectedEncounterId((prev) => prev || p.plannedEncounters[0]?.id || "");
      },
      onTokensState: (p) => {
        setGmSceneTokens(p.gmSceneTokens);
        setSceneTokens(p.sceneTokens);
      },
      onSavesState: (p) => {
        setPendingSaves(p.pendingSaves);
      },
      onEventsState: (p) => {
        setActiveSessionId(p.activeSessionId);
        setActiveSessionName(p.activeSessionName);
        setRecentEvents(p.events);
      },
    });
    clientRef.current = handle;
    return () => {
      handle?.close();
      clientRef.current = null;
    };
  }, [isTethered, locInfo.roomId, locInfo.secret]);

  const dispatchCommand = useCallback((cmd: ConsoleCommand) => {
    if (clientRef.current) {
      clientRef.current.sendCommand(cmd);
    }
  }, []);

  const allTemplates = useMemo(() => {
    void catalogVersion;
    const map = new Map<string, MonsterTemplate>();
    for (const m of getBestiaryTemplates()) map.set(m.id, m);
    for (const m of monsterTemplates) map.set(m.id, m);
    return Array.from(map.values());
  }, [monsterTemplates, catalogVersion]);

  // Resolve active NPC or PC for center CombatActionPanel
  const activeNpcCombatant = useMemo(() => {
    if (!activeBattle) return null;
    if (activeNpcCombatantId) {
      const found = activeBattle.combatants.find(
        (c) => c.id === activeNpcCombatantId && c.side === "npc"
      );
      if (found) return found;
    }
    const turnActor = activeBattle.combatants[activeBattle.activeTurnIndex];
    if (turnActor?.side === "npc") return turnActor;
    return activeBattle.combatants.find((c) => c.side === "npc") ?? null;
  }, [activeBattle, activeNpcCombatantId]);

  const activeNpcTemplate = useMemo(() => {
    if (!activeNpcCombatant?.monsterTemplateId) return null;
    return (
      allTemplates.find((t) => t.id === activeNpcCombatant.monsterTemplateId) ??
      null
    );
  }, [activeNpcCombatant, allTemplates]);

  const activeSheet = useMemo<CharacterSheet | null>(() => {
    if (activeNpcCombatant && activeNpcTemplate) {
      return monsterToCharacterSheet(activeNpcTemplate, activeNpcCombatant);
    }
    return characters[0] ?? null;
  }, [activeNpcCombatant, activeNpcTemplate, characters]);

  const activeEcoKey = activeSheet?.characterKey ?? "default";
  const activeEco = turnEconomyByChar[activeEcoKey] ?? createFreshTurnEconomy();

  // Command handlers (optimistic local update + sendCommand when tethered, or IndexedDB in standalone)
  const handleSaveTemplate = (tpl: MonsterTemplate) => {
    setMonsterTemplates((prev) => {
      const idx = prev.findIndex((m) => m.id === tpl.id);
      if (idx >= 0) {
        const copy = [...prev];
        copy[idx] = tpl;
        return copy;
      }
      return [...prev, tpl];
    });
    if (isTethered) {
      dispatchCommand({ type: "SAVE_TEMPLATE", template: tpl });
    } else {
      void localStore.saveMonsterTemplate(tpl);
    }
  };

  const handleDeleteTemplate = (id: string) => {
    setMonsterTemplates((prev) => prev.filter((m) => m.id !== id));
    if (isTethered) {
      dispatchCommand({ type: "DELETE_TEMPLATE", id });
    } else {
      void localStore.deleteMonsterTemplate(id);
    }
  };

  const handleSaveEncounter = (enc: PlannedEncounter) => {
    setPlannedEncounters((prev) => {
      const idx = prev.findIndex((e) => e.id === enc.id);
      if (idx >= 0) {
        const copy = [...prev];
        copy[idx] = enc;
        return copy;
      }
      return [enc, ...prev];
    });
    if (isTethered) {
      dispatchCommand({ type: "SAVE_ENCOUNTER", encounter: enc });
    } else {
      void localStore.savePlannedEncounter(enc);
    }
  };

  const handleDeleteEncounter = (id: string) => {
    setPlannedEncounters((prev) => prev.filter((e) => e.id !== id));
    if (isTethered) {
      dispatchCommand({ type: "DELETE_ENCOUNTER", id });
    } else {
      void localStore.deletePlannedEncounter(id);
    }
  };

  const handleStartEncounter = async (
    enc: PlannedEncounter,
    opts: { spawnPlannedUnplaced: boolean }
  ) => {
    if (isTethered) {
      dispatchCommand({
        type: "START_ENCOUNTER",
        encounter: enc,
        spawnPlannedUnplaced: opts.spawnPlannedUnplaced,
      });
      setMode("live");
      return;
    }
    const fresh = createBattleFromEncounter({
      encounter: enc,
      templates: allTemplates,
      pcs: characters,
      fightSessionId: createDefaultFightSession(enc.name, [], enc.setting).id,
      initialStatus: "prep",
    });
    setActiveBattle(fresh);
    await localStore.saveActiveBattle(fresh);
    setMode("live");
  };

  const handleBeginCombat = () => {
    if (!activeBattle) return;
    if (isTethered) {
      dispatchCommand({ type: "BEGIN_COMBAT" });
    } else {
      handleUpdateBattle(beginActiveCombat(activeBattle));
    }
  };

  const handleUpdateBattle = (battle: ActiveBattleState) => {
    setActiveBattle(battle);
    if (isTethered) {
      dispatchCommand({ type: "UPDATE_BATTLE", battle });
    } else {
      void localStore.saveActiveBattle(battle);
    }
  };

  const handleAdvanceTurn = (delta: 1 | -1) => {
    if (!activeBattle) return;
    if (isTethered) {
      dispatchCommand({ type: "ADVANCE_TURN", delta });
    } else {
      const res = advanceBattleTurn(activeBattle, delta);
      handleUpdateBattle(res.battle);
    }
  };

  const handleRollNpcInit = () => {
    if (!activeBattle) return;
    if (isTethered) {
      dispatchCommand({ type: "ROLL_NPC_INIT" });
    } else {
      handleUpdateBattle(rollNpcInitiatives(activeBattle));
    }
  };

  const handleSortInit = () => {
    if (!activeBattle) return;
    if (isTethered) {
      dispatchCommand({ type: "SORT_INIT" });
    } else {
      handleUpdateBattle({
        ...activeBattle,
        combatants: sortCombatantsByInitiative(activeBattle.combatants),
        activeTurnIndex: 0,
      });
    }
  };

  const handleApplyOutcome = (params: {
    tokenId?: string;
    targetName?: string;
    damage?: number;
    conditions?: string[];
  }) => {
    if (isTethered) {
      dispatchCommand({ type: "APPLY_DAMAGE_TO_TARGET", ...params });
      return;
    }
    if (!activeBattle) return;
    const { combatants: nextCombatants, matchedCombatant } =
      applyBattleOutcomeToCombatants(activeBattle.combatants, params);
    if (!matchedCombatant) return;
    handleUpdateBattle({ ...activeBattle, combatants: nextCombatants });
  };

  const handleStandalonePullCloud = async () => {
    if (!campaignCode.trim()) return;
    setCloudBusy(true);
    setCloudNotice(null);
    try {
      const pulled = await pullCampaignFromCloud(campaignCode);
      if (!pulled?.backup) {
        setCloudNotice("No cloud campaign found for that code.");
        return;
      }
      const backup = pulled.backup;
      await localStore.restoreCampaignBackup(backup);
      setMonsterTemplates(backup.monsterTemplates ?? []);
      setPlannedEncounters(backup.plannedEncounters ?? []);
      setCharacters(backup.characters ?? []);
      setActiveBattle(backup.activeBattle ?? null);
      setCloudNotice(
        `Pulled ${(backup.plannedEncounters ?? []).length} encounters & ${(backup.monsterTemplates ?? []).length} custom monsters.`
      );
    } catch (err) {
      setCloudNotice(err instanceof Error ? err.message : "Cloud pull failed.");
    } finally {
      setCloudBusy(false);
    }
  };

  const handleStandalonePushCloud = async () => {
    if (!campaignCode.trim()) return;
    setCloudBusy(true);
    setCloudNotice(null);
    try {
      // Do NOT swallow network/RPC errors: abort push if we cannot safely verify remote campaign state
      const pulled = await pullCampaignFromCloud(campaignCode);
      const existing = pulled?.backup;
      const [localVps, localAssigns, localSpells, localSessions] =
        await Promise.all([
          localStore.loadVisualProfiles(),
          localStore.loadAssignments(),
          localStore.loadCustomSpells(),
          localStore.loadFightSessions(),
        ]);
      const merged: CampaignBackupDocument = {
        schema: "pf2e-flow-campaign-backup/v1",
        exportedAt: new Date().toISOString(),
        activeSessionId: existing?.activeSessionId ?? localStore.getActiveSessionId() ?? undefined,
        characters: existing?.characters ?? characters,
        visualProfiles: existing?.visualProfiles ?? localVps,
        assignments: existing?.assignments ?? localAssigns,
        customSpells: existing?.customSpells ?? localSpells,
        fightSessions: existing?.fightSessions ?? localSessions,
        monsterTemplates,
        plannedEncounters,
        activeBattle,
      };
      await pushCampaignToCloud(campaignCode, merged);
      setCloudNotice("Synced planned encounters & monsters to Supabase Cloud!");
    } catch (err) {
      setCloudNotice(
        `Save aborted to protect cloud campaign data: ${
          err instanceof Error ? err.message : "Could not reach Supabase."
        }`
      );
    } finally {
      setCloudBusy(false);
    }
  };

  const vis = activeBattle?.visibility;

  return (
    <div className="console-shell">
      {/* Top Command Header Bar (matches Stitch GM Battle Console) */}
      <header className="console-header">
        <div className="brand">
          <img src={LOGO_URL} alt="" className="brand-icon" />
          <div>
            <h1 className="brand-title">PF2e Flow · GM Battle Console</h1>
            <div className="brand-sub">
              {isTethered
                ? `OBR Room ${locInfo.roomId?.slice(0, 8)}…`
                : "Standalone Between-Session Prep Mode"}
            </div>
          </div>
        </div>

        <div className="segmented console-mode-switch">
          <button
            type="button"
            className={`seg-btn ${mode === "live" ? "seg-active" : ""}`}
            onClick={() => setMode("live")}
          >
            Live Battle
          </button>
          <button
            type="button"
            className={`seg-btn ${mode === "planner" ? "seg-active" : ""}`}
            onClick={() => setMode("planner")}
          >
            Encounter Planner
          </button>
          <button
            type="button"
            className={`seg-btn ${mode === "library" ? "seg-active" : ""}`}
            onClick={() => setMode("library")}
          >
            Monster Library
          </button>
        </div>

        {activeBattle?.status === "prep" && (
          <div className="console-turn-controls">
            <span className="row-title">
              {activeBattle.name} · <strong>Initiative Phase</strong>
            </span>
            <button
              type="button"
              className="btn btn-primary btn-xs"
              onClick={handleBeginCombat}
            >
              Begin Round 1 <ChevronRight size={12} />
            </button>
          </div>
        )}

        {activeBattle?.status === "active" && (
          <div className="console-turn-controls">
            <span className="row-title">
              {activeBattle.name} · <strong>Round {activeBattle.round}</strong>
            </span>
            <button
              type="button"
              className="btn btn-secondary btn-xs"
              onClick={() => handleAdvanceTurn(-1)}
            >
              <ChevronLeft size={12} /> Prev
            </button>
            <button
              type="button"
              className="btn btn-primary btn-xs"
              onClick={() => handleAdvanceTurn(1)}
            >
              Next Turn <ChevronRight size={12} />
            </button>
          </div>
        )}

        <div className="btn-row">
          {vis && activeBattle && (
            <>
              <button
                type="button"
                className={`cond-chip ${vis.showInitiativeToPlayers ? "cond-chip-active" : ""}`}
                onClick={() =>
                  handleUpdateBattle({
                    ...activeBattle,
                    visibility: {
                      ...vis,
                      showInitiativeToPlayers: !vis.showInitiativeToPlayers,
                    },
                  })
                }
              >
                {vis.showInitiativeToPlayers ? <Eye size={10} /> : <EyeOff size={10} />}{" "}
                Init
              </button>
              <button
                type="button"
                className="cond-chip cond-chip-active"
                onClick={() => {
                  const next =
                    HP_MODE_CYCLE[
                      (HP_MODE_CYCLE.indexOf(vis.playerMonsterHp) + 1) %
                        HP_MODE_CYCLE.length
                    ];
                  handleUpdateBattle({
                    ...activeBattle,
                    visibility: { ...vis, playerMonsterHp: next },
                  });
                }}
              >
                {HP_MODE_LABELS[vis.playerMonsterHp]}
              </button>
            </>
          )}

          {isTethered ? (
            <>
              <button
                type="button"
                className="btn btn-secondary btn-xs"
                onClick={() => setHubDrawerOpen(true)}
                title="View Campaign Hub webhook endpoint & pairing credentials"
              >
                <Plug size={11} /> Hub Sync
              </button>
              <button
                type="button"
                className={`console-status-pill ${
                  obrConnected ? "console-status-ok" : "console-status-wait"
                }`}
                onClick={() => clientRef.current?.sendHello()}
                title="Click to re-sync with your Owlbear Rodeo extension tab"
              >
                {obrConnected ? <Wifi size={12} /> : <WifiOff size={12} />}
                {obrConnected ? "Connected to OBR" : "Waiting for OBR…"}
                {!obrConnected && <RefreshCw size={10} />}
              </button>
            </>
          ) : (
            isCloudSyncConfigured() && (
              <div className="btn-row">
                <input
                  className="input input-xs"
                  style={{ width: 140 }}
                  placeholder="Campaign Code"
                  value={campaignCode}
                  onChange={(e) => {
                    setCampaignCode(e.target.value);
                    saveCampaignCode(e.target.value);
                  }}
                />
                <button
                  type="button"
                  className="btn btn-secondary btn-xs"
                  disabled={cloudBusy || campaignCode.trim().length < 4}
                  onClick={() => void handleStandalonePullCloud()}
                >
                  <CloudDownload size={11} /> Pull
                </button>
                <button
                  type="button"
                  className="btn btn-primary btn-xs"
                  disabled={cloudBusy || campaignCode.trim().length < 4}
                  onClick={() => void handleStandalonePushCloud()}
                >
                  <CloudUpload size={11} /> Save
                </button>
              </div>
            )
          )}
          <button
            type="button"
            className="btn btn-ghost btn-xs"
            onClick={() => setHelpOpen(true)}
            aria-label="Open help guide"
            title="Help & User Guide (?)"
          >
            <HelpCircle size={14} />
          </button>
        </div>
      </header>

      {cloudNotice && (
        <div className="alert alert-success" style={{ margin: "8px 16px 0" }}>
          {cloudNotice}
        </div>
      )}

      {/* Main Content */}
      {mode === "live" && (
        <main className="console-grid-live">
          {/* Left Column (~32%): Grimoire Initiative & Roster */}
          <div className="console-col">
            <BattleTrackerPanel
              isGm
              isConsoleMode
              activeBattle={activeBattle}
              playerSnapshot={null}
              encounters={plannedEncounters}
              customTemplates={monsterTemplates}
              characters={characters}
              gmSceneTokens={gmSceneTokens}
              isObrAvailable={false}
              activeNpcCombatantId={activeNpcCombatant?.id ?? null}
              catalogVersion={catalogVersion}
              onSaveTemplate={handleSaveTemplate}
              onDeleteTemplate={handleDeleteTemplate}
              onSaveEncounter={handleSaveEncounter}
              onDeleteEncounter={handleDeleteEncounter}
              onStartEncounter={handleStartEncounter}
              onBeginCombat={handleBeginCombat}
              onUpdateBattle={handleUpdateBattle}
              onEndBattle={() =>
                isTethered
                  ? dispatchCommand({ type: "END_BATTLE" })
                  : activeBattle &&
                    handleUpdateBattle({ ...activeBattle, status: "ended" })
              }
              onAdvanceTurn={handleAdvanceTurn}
              onRollNpcInit={handleRollNpcInit}
              onSortInit={handleSortInit}
              onActAsCombatant={(c) => {
                setActiveNpcCombatantId(c.id);
                if (isTethered) {
                  dispatchCommand({ type: "SELECT_NPC_ACTOR", combatantId: c.id });
                }
              }}
              onSpawnCombatantToken={async (c) => {
                if (isTethered) {
                  dispatchCommand({ type: "SPAWN_COMBATANT_TOKEN", combatantId: c.id });
                }
              }}
              onToggleCombatantHidden={async (id) => {
                if (isTethered) {
                  dispatchCommand({ type: "TOGGLE_COMBATANT_HIDDEN", combatantId: id });
                } else if (activeBattle) {
                  handleUpdateBattle({
                    ...activeBattle,
                    combatants: activeBattle.combatants.map((c) =>
                      c.id === id
                        ? { ...c, isHiddenFromPlayers: !c.isHiddenFromPlayers }
                        : c
                    ),
                  });
                }
              }}
              onAddMonsterToLiveBattle={(tpl) => {
                if (isTethered) {
                  dispatchCommand({ type: "ADD_MONSTER_TO_BATTLE", template: tpl });
                } else if (activeBattle) {
                  const newC: BattleCombatant = {
                    id: `npc-${crypto.randomUUID().slice(0, 8)}`,
                    side: "npc",
                    name: tpl.name,
                    monsterTemplateId: tpl.id,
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
                  };
                  handleUpdateBattle({
                    ...activeBattle,
                    combatants: [...activeBattle.combatants, newC],
                  });
                }
              }}
            />
          </div>

          {/* Center Column (~40%): Active NPC Combat Action Panel */}
          <div className="console-col">
            <CombatActionPanel
              isGm
              fightSessions={[]}
              activeSessionId={activeSessionId}
              onSelectActiveSession={() => {}}
              onCreateFightSession={() => {}}
              activeCharacter={activeSheet}
              turnEconomy={activeEco}
              onUpdateTurnEconomy={(updater) => {
                const next = updater(activeEco);
                setTurnEconomyByChar((prev) => ({ ...prev, [activeEcoKey]: next }));
                if (isTethered) {
                  dispatchCommand({
                    type: "UPDATE_TURN_ECONOMY",
                    charKey: activeEcoKey,
                    economy: next,
                  });
                }
              }}
              selectedTarget={selectedTarget}
              sceneTokens={sceneTokens}
              playerId="gm-console"
              isObrAvailable={false}
              isAoeToolActive={false}
              aoePreview={{ squaresCount: 0, caughtTargets: [] }}
              spellDbVersion={catalogVersion}
              pendingMovement={null}
              quickSpellRequest={null}
              onClearQuickSpell={() => {}}
              onConsumePendingMovement={() => {}}
              onDismissPendingMovement={() => {}}
              onSelectTarget={setSelectedTarget}
              onUpdateCharacter={(nextSheet) => {
                if (activeNpcCombatant && activeBattle) {
                  handleUpdateBattle({
                    ...activeBattle,
                    combatants: activeBattle.combatants.map((c) =>
                      c.id === activeNpcCombatant.id
                        ? {
                            ...c,
                            currentHp: nextSheet.currentHp,
                            activeConditions: normalizeConditions(
                              nextSheet.activeConditions
                            ),
                            persistentDamage: nextSheet.persistentDamage ?? [],
                            isDefeated: nextSheet.currentHp <= 0,
                          }
                        : c
                    ),
                  });
                }
              }}
              onSaveSpellMetadata={() => {}}
              onLogCombatEvent={(ev) => {
                setRecentEvents((prev) => [...prev, ev]);
                if (isTethered) {
                  dispatchCommand({ type: "LOG_COMBAT_EVENT", event: ev });
                }
              }}
              monsterContext={
                activeNpcCombatant && activeNpcTemplate
                  ? {
                      template: activeNpcTemplate,
                      combatant: activeNpcCombatant,
                      onSpendAbilityUse: (abName) => {
                        if (!activeBattle) return;
                        handleUpdateBattle({
                          ...activeBattle,
                          combatants: activeBattle.combatants.map((c) =>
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
                        });
                      },
                    }
                  : null
              }
              onRemoteArmAoe={
                isTethered
                  ? (config) => dispatchCommand({ type: "ARM_AOE_ON_MAP", config })
                  : undefined
              }
              onApplyOutcomeToBattle={
                activeBattle?.visibility.autoApplyCombatOutcomes === false
                  ? handleApplyOutcome
                  : undefined
              }
            />
          </div>

          {/* Right Column (~28%): Pending Saves Queue + Live Fight Log */}
          <div className="console-col">
            <div className="panel-stack">
              <section className="card">
                <div className="card-header">
                  <h3 className="card-title">
                    <ShieldAlert size={14} /> Pending Saves Queue
                  </h3>
                  <span className="badge">{pendingSaves.length}</span>
                </div>
                <GmSaveQueue
                  pendingSaves={pendingSaves}
                  activeBattle={activeBattle}
                  monsterTemplates={allTemplates}
                  onResolveSave={(req, outcomes) => {
                    setPendingSaves((prev) => prev.filter((p) => p.id !== req.id));
                    if (isTethered) {
                      dispatchCommand({
                        type: "RESOLVE_SAVE",
                        request: req,
                        outcomes,
                      });
                    }
                  }}
                  onDismissSave={(id) => {
                    setPendingSaves((prev) => prev.filter((p) => p.id !== id));
                    if (isTethered) {
                      dispatchCommand({ type: "DISMISS_SAVE", requestId: id });
                    }
                  }}
                  onApplyOutcomeToBattle={
                activeBattle?.visibility.autoApplyCombatOutcomes === false
                  ? handleApplyOutcome
                  : undefined
              }
                />
              </section>

              <section className="card">
                <div className="card-header">
                  <h3 className="card-title">
                    <Film size={14} /> Live Fight Log — {activeSessionName}
                  </h3>
                  <span className="badge">{recentEvents.length} beats</span>
                </div>
                <div className="list-stack" style={{ maxHeight: 360, overflowY: "auto" }}>
                  {[...recentEvents].reverse().slice(0, 25).map((ev) => (
                    <div key={ev.id} className="beat-row">
                      <div className="row-title">
                        {ev.isHighlight ? "★ " : ""}
                        {ev.actorName}: {ev.actionName}
                        {ev.targetName ? ` → ${ev.targetName}` : ""}
                      </div>
                      <div className="row-sub">
                        {ev.degree ? `${ev.degree.replace("_", " ")}` : ev.kind}
                        {ev.damage !== undefined
                          ? ` · ${ev.damage} ${ev.damageType ?? "dmg"}`
                          : ""}
                        {ev.notes ? ` · ${ev.notes}` : ""}
                      </div>
                    </div>
                  ))}
                  {recentEvents.length === 0 && (
                    <div className="empty-state-inline">
                      <Swords size={12} /> Combat beats logged by players or GM appear
                      here in real time.
                    </div>
                  )}
                </div>
              </section>
            </div>
          </div>
        </main>
      )}

      {mode === "planner" && (
        <main className="console-grid-planner">
          <div className="console-col">
            <EncounterPlannerPanel
              encounters={plannedEncounters}
              customTemplates={monsterTemplates}
              characters={characters}
              gmSceneTokens={gmSceneTokens}
              isObrAvailable={false}
              catalogVersion={catalogVersion}
              selectedEncounterId={selectedEncounterId}
              onSelectEncounter={setSelectedEncounterId}
              onSaveTemplate={handleSaveTemplate}
              onSaveEncounter={handleSaveEncounter}
              onDeleteEncounter={handleDeleteEncounter}
              onStartEncounter={handleStartEncounter}
            />
          </div>
          <div className="console-col">
            <MonsterLibraryPanel
              customTemplates={monsterTemplates}
              onSaveTemplate={handleSaveTemplate}
              onDeleteTemplate={handleDeleteTemplate}
              catalogVersion={catalogVersion}
              onAddToEncounter={(tpl, count) => {
                const target =
                  plannedEncounters.find((e) => e.id === selectedEncounterId) ??
                  plannedEncounters[0];
                if (!target) {
                  const fresh: PlannedEncounter = {
                    id: `enc-${crypto.randomUUID().slice(0, 8)}`,
                    name: "New Encounter",
                    includePartyPcs: true,
                    slots: Array.from({ length: count }, (_, i) => ({
                      id: `slot-${crypto.randomUUID().slice(0, 8)}`,
                      templateId: tpl.id,
                      displayName: count > 1 ? `${tpl.name} #${i + 1}` : tpl.name,
                      countIndex: i + 1,
                      tokenSnapshot: tpl.defaultToken,
                      startHidden: false,
                    })),
                    createdAt: Date.now(),
                    updatedAt: Date.now(),
                  };
                  handleSaveEncounter(fresh);
                  setSelectedEncounterId(fresh.id);
                  return;
                }
                const existingSame = target.slots.filter(
                  (s) => s.templateId === tpl.id
                ).length;
                const added = Array.from({ length: count }, (_, i) => ({
                  id: `slot-${crypto.randomUUID().slice(0, 8)}`,
                  templateId: tpl.id,
                  displayName:
                    count > 1 || existingSame > 0
                      ? `${tpl.name} #${existingSame + i + 1}`
                      : tpl.name,
                  countIndex: existingSame + i + 1,
                  tokenSnapshot: tpl.defaultToken,
                  startHidden: false,
                }));
                handleSaveEncounter({
                  ...target,
                  slots: [...target.slots, ...added],
                  updatedAt: Date.now(),
                });
              }}
            />
          </div>
        </main>
      )}

      {mode === "library" && (
        <main className="console-single">
          <MonsterLibraryPanel
            customTemplates={monsterTemplates}
            onSaveTemplate={handleSaveTemplate}
            onDeleteTemplate={handleDeleteTemplate}
            catalogVersion={catalogVersion}
          />
        </main>
      )}

      {helpOpen && <HelpModal role="GM" onClose={() => setHelpOpen(false)} />}

      {hubDrawerOpen && locInfo.roomId && locInfo.secret && (
        <HubSyncDrawer
          roomId={locInfo.roomId}
          secret={locInfo.secret}
          onClose={() => setHubDrawerOpen(false)}
        />
      )}
    </div>
  );
}

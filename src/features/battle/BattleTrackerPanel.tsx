import { useMemo, useState } from "react";
import {
  ChevronLeft,
  ChevronRight,
  Dices,
  Eye,
  EyeOff,
  ExternalLink,
  MapPin,
  Plus,
  Shield,
  Swords,
  Trash2,
  KeyRound,
  Square,
  Plug,
  Crosshair,
} from "lucide-react";
import type {
  ActiveBattleState,
  BattleCombatant,
  BattleVisibilitySettings,
  CharacterSheet,
  MonsterTemplate,
  PlannedEncounter,
  PlayerBattleSnapshot,
  PlayerHpVisibility,
  TokenRef,
} from "../../core/types";
import { formatCondition, parseConditionString } from "../combat/conditions";
import { getBestiaryTemplates } from "./monsterCatalog";
import { MonsterLibraryPanel } from "./MonsterLibraryPanel";
import { EncounterPlannerPanel } from "./EncounterPlannerPanel";
import { HubSyncDrawer } from "./HubSyncDrawer";

type BattleSubTab = "live" | "planner" | "library";

interface BattleTrackerPanelProps {
  isGm: boolean;
  activeBattle: ActiveBattleState | null;
  playerSnapshot: PlayerBattleSnapshot | null;
  encounters: PlannedEncounter[];
  customTemplates: MonsterTemplate[];
  characters: CharacterSheet[];
  gmSceneTokens: TokenRef[];
  isObrAvailable: boolean;
  activeNpcCombatantId?: string | null;
  catalogVersion?: number;
  onSaveTemplate: (tpl: MonsterTemplate) => void;
  onDeleteTemplate: (id: string) => void;
  onSaveEncounter: (enc: PlannedEncounter) => void;
  onDeleteEncounter: (id: string) => void;
  onStartEncounter: (
    enc: PlannedEncounter,
    opts: { spawnPlannedUnplaced: boolean }
  ) => Promise<void>;
  onBeginCombat?: () => void;
  onUpdateBattle: (battle: ActiveBattleState) => void;
  onEndBattle: () => void;
  onAdvanceTurn: (delta: 1 | -1) => void;
  onRollNpcInit: () => void;
  onSortInit: () => void;
  onActAsCombatant: (combatant: BattleCombatant) => void;
  onSpawnCombatantToken: (combatant: BattleCombatant) => Promise<void>;
  onToggleCombatantHidden: (combatantId: string) => Promise<void>;
  onAddMonsterToLiveBattle: (tpl: MonsterTemplate) => void;
  onOpenBattleConsole?: () => void;
  onRotateConsoleKey?: () => void;
  onSubmitPlayerInitiative?: (
    characterKey: string,
    characterName: string,
    initiative: number
  ) => void;
  hubRoomId?: string;
  hubSecret?: string;
  isConsoleMode?: boolean;
  isHubMode?: boolean;
  onApplyCombatantHpDelta?: (combatantId: string, delta: number) => void;
  onSetPlayerTempHp?: (combatantId: string, tempHp: number) => void;
  onSetCombatantCondition?: (
    combatantId: string,
    name: string,
    value?: number | null
  ) => void;
  onRemoveCombatantCondition?: (combatantId: string, name: string) => void;
  onPlayerEndTurn?: () => void;
  onPickTargetCombatant?: (target: {
    id: string;
    name: string;
    linkedTokenId?: string;
  }) => void;
}

const HP_STEP_LABELS = ["Down", "Near death", "Bloodied", "Hurt", "Unhurt"] as const;

function HpStepBar({
  steps,
  side,
}: {
  steps: 0 | 1 | 2 | 3 | 4;
  side: "pc" | "npc";
}) {
  const clamped = Math.max(0, Math.min(4, Math.round(steps))) as
    | 0
    | 1
    | 2
    | 3
    | 4;
  const fillClass =
    clamped <= 1
      ? "hp-bar-crit"
      : clamped === 2
      ? "hp-bar-bloodied"
      : side === "pc"
      ? "hp-bar-pc"
      : "hp-bar-npc";

  return (
    <div
      className="hp-steps-track"
      role="img"
      aria-label={`HP status: ${HP_STEP_LABELS[clamped]}`}
    >
      {[1, 2, 3, 4].map((seg) => (
        <span
          key={seg}
          className={`hp-step-seg ${seg <= clamped ? fillClass : ""}`}
        />
      ))}
    </div>
  );
}

const HP_MODE_LABELS: Record<PlayerHpVisibility, string> = {
  hidden: "HP: Hidden",
  status_bar: "HP: Bar",
  exact: "HP: Exact",
};

const HP_MODE_CYCLE: PlayerHpVisibility[] = ["status_bar", "exact", "hidden"];

export function BattleTrackerPanel({
  isGm,
  activeBattle,
  playerSnapshot,
  encounters,
  customTemplates,
  characters,
  gmSceneTokens,
  isObrAvailable,
  activeNpcCombatantId,
  catalogVersion = 0,
  onSaveTemplate,
  onDeleteTemplate,
  onSaveEncounter,
  onDeleteEncounter,
  onStartEncounter,
  onBeginCombat,
  onUpdateBattle,
  onEndBattle,
  onAdvanceTurn,
  onRollNpcInit,
  onSortInit,
  onActAsCombatant,
  onSpawnCombatantToken,
  onToggleCombatantHidden,
  onAddMonsterToLiveBattle,
  onOpenBattleConsole,
  onRotateConsoleKey,
  onSubmitPlayerInitiative,
  hubRoomId,
  hubSecret,
  isConsoleMode = false,
  isHubMode = false,
  onApplyCombatantHpDelta,
  onSetPlayerTempHp,
  onSetCombatantCondition,
  onRemoveCombatantCondition,
  onPlayerEndTurn,
  onPickTargetCombatant,
}: BattleTrackerPanelProps) {
  const [subTab, setSubTab] = useState<BattleSubTab>(
    activeBattle && (activeBattle.status === "prep" || activeBattle.status === "active")
      ? "live"
      : "planner"
  );
  const [selectedEncId, setSelectedEncId] = useState<string>(encounters[0]?.id ?? "");
  const [quickMonsterId, setQuickMonsterId] = useState<string>("");
  const [editingCondId, setEditingCondId] = useState<string | null>(null);
  const [quickCondText, setQuickCondText] = useState<string>("");
  const [hpDeltaDrafts, setHpDeltaDrafts] = useState<Record<string, string>>({});
  const [tempHpDrafts, setTempHpDrafts] = useState<Record<string, string>>({});
  const [hubDrawerOpen, setHubDrawerOpen] = useState(false);
  const [playerInitDrafts, setPlayerInitDrafts] = useState<Record<string, string>>({});
  const [playerInitSent, setPlayerInitSent] = useState<Record<string, number>>({});

  const submitCustomHpDelta = (combatantId: string) => {
    if (!onApplyCombatantHpDelta) return;
    const raw = (hpDeltaDrafts[combatantId] ?? "").trim();
    const parsed = Number(raw);
    if (!raw || !Number.isFinite(parsed) || parsed === 0) return;
    onApplyCombatantHpDelta(combatantId, Math.round(parsed));
    setHpDeltaDrafts((prev) => ({ ...prev, [combatantId]: "" }));
  };

  const submitTempHp = (combatantId: string) => {
    if (!onSetPlayerTempHp) return;
    const raw = (tempHpDrafts[combatantId] ?? "").trim();
    const parsed = Number(raw);
    if (!raw || !Number.isFinite(parsed) || parsed < 0) return;
    onSetPlayerTempHp(combatantId, Math.max(0, Math.round(parsed)));
    setTempHpDrafts((prev) => ({ ...prev, [combatantId]: "" }));
  };

  const submitHubCondition = (combatantId: string) => {
    if (!onSetCombatantCondition) return;
    const entry = parseConditionString(quickCondText);
    if (!entry) return;
    onSetCombatantCondition(combatantId, entry.name, entry.value ?? null);
    setQuickCondText("");
    setEditingCondId(null);
  };

  const allTemplates = useMemo(() => {
    void catalogVersion;
    const map = new Map<string, MonsterTemplate>();
    for (const m of getBestiaryTemplates()) map.set(m.id, m);
    for (const m of customTemplates) map.set(m.id, m);
    return Array.from(map.values()).sort(
      (a, b) => a.level - b.level || a.name.localeCompare(b.name)
    );
  }, [customTemplates, catalogVersion]);

  // ---------- PLAYER VIEW ----------
  if (!isGm) {
    const effectivePlayerHubMode = Boolean(
      isHubMode || playerSnapshot?.battleId?.startsWith("connector:")
    );
    const primaryPlayerSheets = characters.filter(
      (c) => (c.sheetKind ?? "character") === "character"
    );
    const initiativeSheets =
      primaryPlayerSheets.length > 0 ? primaryPlayerSheets : characters;

    const handlePlayerInitSubmit = (sheet: CharacterSheet) => {
      if (!onSubmitPlayerInitiative) return;
      const raw = (playerInitDrafts[sheet.characterKey] ?? "").trim();
      if (!raw) return;
      const parsed = Number(raw);
      if (!Number.isFinite(parsed)) return;
      const rounded = Math.round(parsed);
      onSubmitPlayerInitiative(sheet.characterKey, sheet.name, rounded);
      setPlayerInitSent((prev) => ({ ...prev, [sheet.characterKey]: rounded }));
    };

    const renderPlayerInitCard = () => {
      if (!onSubmitPlayerInitiative || initiativeSheets.length === 0) return null;
      // On Hub, SUBMIT_INITIATIVE is only permitted while round === 0 (initiative phase).
      if (effectivePlayerHubMode && playerSnapshot?.phase !== "initiative") {
        return null;
      }
      return (
        <section className="card">
          <div className="card-header">
            <h3 className="card-title">
              <Dices size={14} /> Your Initiative
            </h3>
            <span className="row-sub">
              {effectivePlayerHubMode
                ? "Roll IRL & send to Hub"
                : "Roll IRL & send to GM"}
            </span>
          </div>
          <div className="stack-xs">
            {initiativeSheets.map((sheet) => {
              const liveEntry =
                playerSnapshot?.combatants.find((c) => c.isOwnedByMe) ??
                playerSnapshot?.combatants.find(
                  (c) =>
                    c.side === "pc" &&
                    c.name.trim().toLowerCase() === sheet.name.trim().toLowerCase()
                );
              const syncedVal = liveEntry?.initiative ?? playerInitSent[sheet.characterKey];
              const draftVal =
                playerInitDrafts[sheet.characterKey] ??
                (syncedVal !== null && syncedVal !== undefined ? String(syncedVal) : "");

              return (
                <div key={sheet.characterKey} className="inline-add-row">
                  <span
                    className="row-title"
                    style={{
                      minWidth: 0,
                      flex: 1,
                      overflow: "hidden",
                      textOverflow: "ellipsis",
                      whiteSpace: "nowrap",
                    }}
                  >
                    {sheet.name}
                  </span>
                  <input
                    className="input input-xs"
                    style={{ width: 78, flex: "0 0 78px", textAlign: "center" }}
                    type="number"
                    placeholder="Roll"
                    aria-label={`Initiative for ${sheet.name}`}
                    value={draftVal}
                    onChange={(e) =>
                      setPlayerInitDrafts((prev) => ({
                        ...prev,
                        [sheet.characterKey]: e.target.value,
                      }))
                    }
                    onKeyDown={(e) => {
                      if (e.key === "Enter") handlePlayerInitSubmit(sheet);
                    }}
                  />
                  <button
                    type="button"
                    className="btn btn-primary btn-xs"
                    disabled={!draftVal.trim()}
                    onClick={() => handlePlayerInitSubmit(sheet)}
                  >
                    Set
                  </button>
                  {syncedVal !== null && syncedVal !== undefined && (
                    <span className="badge badge-ok" title="Synced to GM Battle Tracker">
                      {syncedVal} ✓
                    </span>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      );
    };

    // Stage 1 (Initiative Phase): Prompt player to roll & enter IRL Initiative
    if (playerSnapshot?.phase === "initiative") {
      return (
        <div className="panel-stack">
          <section className="card card-highlight">
            <div className="battle-flow-steps" aria-label="Battle flow">
              <span className="flow-step flow-step-active">1. Initiative</span>
              <span className="flow-step-sep">→</span>
              <span className="flow-step">2. Combat</span>
              <span className="flow-step-sep">→</span>
              <span className="flow-step">3. End</span>
            </div>
            <div className="card-header">
              <h2 className="card-title">
                <Swords size={15} style={{ color: "var(--accent)" }} /> Roll for
                Initiative!
              </h2>
              <span className="badge badge-warn">Encounter Starting</span>
            </div>
            <p className="row-sub" style={{ margin: 0 }}>
              <strong>{playerSnapshot.name || "Battle"}</strong> has been initiated. Roll
              your physical dice and enter your total below—combat begins as soon as the
              GM starts Round 1.
            </p>
          </section>

          {renderPlayerInitCard()}

          {playerSnapshot.combatants.length > 0 && (
            <section className="card">
              <div className="card-header">
                <h3 className="card-title">Party Readiness</h3>
                <span className="badge">
                  {playerSnapshot.combatants.filter((c) => c.initiative !== null).length}/
                  {playerSnapshot.combatants.length} Ready
                </span>
              </div>
              <div className="list-stack">
                {playerSnapshot.combatants.map((c) => (
                  <div key={c.id} className="list-row">
                    <span className="row-title">{c.name}</span>
                    {c.initiative !== null ? (
                      <span className="badge badge-ok">{c.initiative} ✓</span>
                    ) : (
                      <span className="badge">Waiting…</span>
                    )}
                  </div>
                ))}
              </div>
            </section>
          )}
        </div>
      );
    }

    if (!playerSnapshot || !playerSnapshot.visible) {
      return (
        <div className="panel-stack">
          {renderPlayerInitCard()}
          <div className="empty-state">
            <Swords size={20} style={{ marginBottom: 6, opacity: 0.7 }} />
            <div>
              {effectivePlayerHubMode
                ? "No active battle on Hub yet."
                : playerSnapshot?.name
                ? `${playerSnapshot.name} (Round ${playerSnapshot.round ?? 1}) — Initiative order is currently hidden by the GM.`
                : "No active battle yet."}
            </div>
            <div className="row-sub" style={{ marginTop: 4 }}>
              {effectivePlayerHubMode
                ? "When the GM toggles Show to players on Hub, it appears here live."
                : "When your GM shares turn order, it appears here live."}
            </div>
          </div>
        </div>
      );
    }

    return (
      <div className="panel-stack">
        {renderPlayerInitCard()}
        <section className="card">
          <div className="card-header">
            <h2 className="card-title">
              <Swords size={15} /> {playerSnapshot.name || "Connected Battle"}
            </h2>
            <div className="btn-row">
              <span className="badge">Round {playerSnapshot.round ?? 1}</span>
              {effectivePlayerHubMode && onPlayerEndTurn && (
                <button
                  type="button"
                  className="btn btn-primary btn-xs"
                  disabled={playerSnapshot.canEndTurn !== true}
                  onClick={onPlayerEndTurn}
                  title={
                    playerSnapshot.canEndTurn === true
                      ? "End your turn on Hub"
                      : "Waiting for your turn"
                  }
                >
                  End Turn
                </button>
              )}
            </div>
          </div>

          <div className="list-stack">
            {playerSnapshot.combatants.map((c) => {
              const isTurn = c.id === playerSnapshot.activeTurnCombatantId;
              const isMyHubPc = effectivePlayerHubMode && c.isOwnedByMe === true;
              const showStatusPill =
                c.statusLabel &&
                c.hpSteps === undefined &&
                c.statusLabel !== "Healthy" &&
                (effectivePlayerHubMode || c.statusLabel !== "Unhurt");

              return (
                <div
                  key={c.id}
                  className={`battle-row ${isTurn ? "battle-row-active" : ""} ${
                    c.isDefeated ? "battle-row-defeated" : ""
                  }`}
                >
                  <div className="init-badge">{c.initiative ?? "—"}</div>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div className="row-title" style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 4 }}>
                      <span>
                        {isTurn && <span className="turn-arrow">▶ </span>}
                        <span>{c.name}</span>{" "}
                        <span className={`pill ${c.side === "pc" ? "pill-pc" : ""}`}>
                          {c.combatantKind === "hazard"
                            ? "Hazard"
                            : c.side === "pc"
                            ? "PC"
                            : "NPC"}
                        </span>
                        {showStatusPill && (
                          <span
                            className={`pill ${
                              c.statusLabel === "Bloodied" ||
                              c.statusLabel === "Critical" ||
                              c.statusLabel === "Near death" ||
                              c.statusLabel === "Defeated" ||
                              c.statusLabel === "Down"
                                ? "pill-danger"
                                : ""
                            }`}
                          >
                            {c.statusLabel}
                          </span>
                        )}
                      </span>
                      {onPickTargetCombatant && (
                        <button
                          type="button"
                          className="btn btn-ghost btn-xs"
                          style={{ padding: "2px 6px", flexShrink: 0 }}
                          title={`Target ${c.name} for Strike / Spell`}
                          onClick={() =>
                            onPickTargetCombatant({
                              id: c.id,
                              name: c.name,
                              linkedTokenId: c.linkedTokenId,
                            })
                          }
                        >
                          <Crosshair size={11} /> Target
                        </button>
                      )}
                    </div>

                    {c.hpSteps !== undefined ? (
                      <HpStepBar steps={c.hpSteps} side={c.side} />
                    ) : c.hpPercent !== undefined ? (
                      <div className="hp-bar-track" style={{ marginTop: 4 }}>
                        <div
                          className={`hp-bar-fill ${
                            c.hpPercent <= 25
                              ? "hp-bar-crit"
                              : c.hpPercent <= 50
                              ? "hp-bar-bloodied"
                              : c.side === "pc"
                              ? "hp-bar-pc"
                              : "hp-bar-npc"
                          }`}
                          style={{ width: `${c.hpPercent}%` }}
                        />
                      </div>
                    ) : null}

                    {(c.currentHp !== undefined && c.maxHp !== undefined) ||
                    c.ac !== undefined ? (
                      <div className="row-sub">
                        {c.currentHp !== undefined && c.maxHp !== undefined
                          ? `HP ${c.currentHp}/${c.maxHp}${
                              c.tempHp ? ` (+${c.tempHp} temp)` : ""
                            }`
                          : ""}
                        {c.ac !== undefined
                          ? `${
                              c.currentHp !== undefined && c.maxHp !== undefined
                                ? " · "
                                : ""
                            }AC ${c.ac}`
                          : ""}
                      </div>
                    ) : null}

                    {c.activeConditions.length > 0 && (
                      <div className="condition-chip-row" style={{ marginTop: 4 }}>
                        {c.activeConditions.map((cond) =>
                          isMyHubPc && onRemoveCombatantCondition ? (
                            <button
                              key={cond.name}
                              type="button"
                              className="cond-chip cond-chip-active"
                              title="Click to remove condition"
                              onClick={() => onRemoveCombatantCondition(c.id, cond.name)}
                            >
                              {formatCondition(cond)} ×
                            </button>
                          ) : (
                            <span key={cond.name} className="cond-chip cond-chip-active">
                              {formatCondition(cond)}
                            </span>
                          )
                        )}
                      </div>
                    )}

                    {isMyHubPc && (
                      <div className="stack-xs" style={{ marginTop: 5 }}>
                        <div className="btn-row" style={{ flexWrap: "wrap", gap: 4 }}>
                          {onApplyCombatantHpDelta && (
                            <>
                              <button
                                type="button"
                                className="math-pill"
                                onClick={() => onApplyCombatantHpDelta(c.id, -5)}
                              >
                                −5
                              </button>
                              <button
                                type="button"
                                className="math-pill"
                                onClick={() => onApplyCombatantHpDelta(c.id, -1)}
                              >
                                −1
                              </button>
                              <button
                                type="button"
                                className="math-pill"
                                onClick={() => onApplyCombatantHpDelta(c.id, 1)}
                              >
                                +1
                              </button>
                              <button
                                type="button"
                                className="math-pill"
                                onClick={() => onApplyCombatantHpDelta(c.id, 5)}
                              >
                                +5
                              </button>
                              <input
                                className="input input-xs"
                                style={{ width: 62, flex: "0 0 62px" }}
                                type="number"
                                placeholder="Δ HP"
                                aria-label={`HP delta for ${c.name}`}
                                value={hpDeltaDrafts[c.id] ?? ""}
                                onChange={(e) =>
                                  setHpDeltaDrafts((prev) => ({
                                    ...prev,
                                    [c.id]: e.target.value,
                                  }))
                                }
                                onKeyDown={(e) => {
                                  if (e.key === "Enter") submitCustomHpDelta(c.id);
                                }}
                              />
                              <button
                                type="button"
                                className="btn btn-secondary btn-xs"
                                disabled={!(hpDeltaDrafts[c.id] ?? "").trim()}
                                onClick={() => submitCustomHpDelta(c.id)}
                              >
                                Apply
                              </button>
                            </>
                          )}
                          {onSetCombatantCondition && (
                            <button
                              type="button"
                              className="math-pill"
                              onClick={() =>
                                setEditingCondId((prev) => (prev === c.id ? null : c.id))
                              }
                            >
                              +Cond
                            </button>
                          )}
                        </div>
                        {onSetPlayerTempHp && (
                          <div className="inline-add-row">
                            <input
                              className="input input-xs"
                              style={{ width: 78, flex: "0 0 78px" }}
                              type="number"
                              min={0}
                              placeholder="Temp HP"
                              aria-label={`Temp HP for ${c.name}`}
                              value={tempHpDrafts[c.id] ?? ""}
                              onChange={(e) =>
                                setTempHpDrafts((prev) => ({
                                  ...prev,
                                  [c.id]: e.target.value,
                                }))
                              }
                              onKeyDown={(e) => {
                                if (e.key === "Enter") submitTempHp(c.id);
                              }}
                            />
                            <button
                              type="button"
                              className="btn btn-secondary btn-xs"
                              disabled={!(tempHpDrafts[c.id] ?? "").trim()}
                              onClick={() => submitTempHp(c.id)}
                            >
                              Set Temp
                            </button>
                          </div>
                        )}
                        {editingCondId === c.id && onSetCombatantCondition && (
                          <div className="inline-add-row">
                            <input
                              className="input input-xs"
                              placeholder="e.g. Prone, Frightened 2, Shield Raised"
                              value={quickCondText}
                              onChange={(e) => setQuickCondText(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === "Enter") submitHubCondition(c.id);
                              }}
                              autoFocus
                            />
                            <button
                              type="button"
                              className="btn btn-primary btn-xs"
                              onClick={() => submitHubCondition(c.id)}
                            >
                              Add
                            </button>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      </div>
    );
  }

  // ---------- GM VIEW ----------
  const effectiveGmHubMode = Boolean(
    isHubMode || activeBattle?.id.startsWith("connector:")
  );

  const updateVisibility = (patch: Partial<BattleVisibilitySettings>) => {
    if (!activeBattle) return;
    onUpdateBattle({
      ...activeBattle,
      visibility: { ...activeBattle.visibility, ...patch },
      updatedAt: Date.now(),
    });
  };

  const updateCombatant = (id: string, patch: Partial<BattleCombatant>) => {
    if (!activeBattle) return;
    onUpdateBattle({
      ...activeBattle,
      combatants: activeBattle.combatants.map((c) => {
        if (c.id !== id) return c;
        const next = { ...c, ...patch };
        if (patch.currentHp !== undefined && next.maxHp !== undefined) {
          next.currentHp = Math.max(0, Math.min(next.maxHp, patch.currentHp));
          next.isDefeated = next.currentHp <= 0;
        }
        return next;
      }),
      updatedAt: Date.now(),
    });
  };

  const removeCombatant = (id: string) => {
    if (!activeBattle) return;
    const remaining = activeBattle.combatants.filter((c) => c.id !== id);
    onUpdateBattle({
      ...activeBattle,
      combatants: remaining,
      activeTurnIndex: Math.min(
        activeBattle.activeTurnIndex,
        Math.max(0, remaining.length - 1)
      ),
      updatedAt: Date.now(),
    });
  };

  const handleAddConditionToCombatant = (c: BattleCombatant) => {
    const entry = parseConditionString(quickCondText);
    if (!entry) return;
    const existing = c.activeConditions.filter(
      (x) => x.name.toLowerCase() !== entry.name.toLowerCase()
    );
    updateCombatant(c.id, { activeConditions: [...existing, entry] });
    setQuickCondText("");
    setEditingCondId(null);
  };

  const handleStartAndSwitch = async (
    enc: PlannedEncounter,
    opts: { spawnPlannedUnplaced: boolean }
  ) => {
    await onStartEncounter(enc, opts);
    setSubTab("live");
  };

  const renderLiveBattle = () => {
    if (
      !activeBattle ||
      (activeBattle.status !== "active" && activeBattle.status !== "prep")
    ) {
      return (
        <section className="card">
          <div className="empty-state" style={{ padding: "18px 10px" }}>
            <Swords size={22} style={{ marginBottom: 6, opacity: 0.75 }} />
            <div>
              {effectiveGmHubMode
                ? "No shown fight on Hub."
                : "Currently in Free Roam (no active battle)."}
            </div>
            <div className="row-sub" style={{ marginTop: 4 }}>
              {effectiveGmHubMode
                ? "Toggle Show to players on an encounter in Hub and it will appear here automatically."
                : (
                    <>
                      Players are in Exploration Mode and cannot see battle tabs until you launch
                      an encounter from <strong>Planner</strong>.
                    </>
                  )}
            </div>
            {!effectiveGmHubMode && (
              <button
                type="button"
                className="btn btn-primary btn-xs"
                style={{ marginTop: 10 }}
                onClick={() => setSubTab("planner")}
              >
                Open Encounter Planner
              </button>
            )}
          </div>
        </section>
      );
    }

    const isInitPhase = activeBattle.status === "prep";
    const vis = activeBattle.visibility;
    const nextHpMode =
      HP_MODE_CYCLE[
        (HP_MODE_CYCLE.indexOf(vis.playerMonsterHp) + 1) % HP_MODE_CYCLE.length
      ];
    const missingInitCount = activeBattle.combatants.filter(
      (c) => c.initiative === null
    ).length;
    const missingNpcInitCount = activeBattle.combatants.filter(
      (c) => c.side === "npc" && c.initiative === null
    ).length;

    return (
      <div className="panel-stack">
        {/* Round & Turn Controls + 3-Stage Battle Flow Indicator */}
        <section className={`card ${isInitPhase ? "card-highlight" : ""}`}>
          <div className="battle-flow-steps" aria-label="Battle flow">
            <span className={`flow-step ${isInitPhase ? "flow-step-active" : "flow-step-done"}`}>
              1. Initiative
            </span>
            <span className="flow-step-sep">→</span>
            <span className={`flow-step ${!isInitPhase ? "flow-step-active" : ""}`}>
              2. Combat{!isInitPhase ? ` (R${activeBattle.round})` : ""}
            </span>
            <span className="flow-step-sep">→</span>
            <span className="flow-step">3. End</span>
          </div>

          <div className="card-header">
            <div>
              <h2 className="card-title">{activeBattle.name}</h2>
              <div className="row-sub">
                {isInitPhase
                  ? `Roll for Initiative · ${activeBattle.combatants.length - missingInitCount}/${activeBattle.combatants.length} ready`
                  : `Round ${activeBattle.round} · ${activeBattle.combatants.length} combatants`}
              </div>
            </div>
            {isInitPhase ? (
              <div className="btn-row">
                <button
                  type="button"
                  className="btn btn-ghost btn-xs"
                  onClick={onEndBattle}
                  title="Cancel and return party to Free Roam"
                >
                  {effectiveGmHubMode ? "End Battle" : "Cancel"}
                </button>
                <button
                  type="button"
                  className="btn btn-primary btn-xs"
                  onClick={() => onBeginCombat?.()}
                  title="Sort by Initiative and begin Round 1 (unlocks Combat for players)"
                >
                  Begin Round 1 <ChevronRight size={12} />
                </button>
              </div>
            ) : (
              <div className="btn-row">
                <button
                  type="button"
                  className="btn btn-secondary btn-xs"
                  onClick={() => onAdvanceTurn(-1)}
                  title="Previous turn"
                >
                  <ChevronLeft size={12} />
                </button>
                <button
                  type="button"
                  className="btn btn-primary btn-xs"
                  onClick={() => onAdvanceTurn(1)}
                  title="Advance turn (ticks Frightened/durations & resets action economy)"
                >
                  Next Turn <ChevronRight size={12} />
                </button>
                {effectiveGmHubMode && (
                  <button
                    type="button"
                    className="btn btn-ghost btn-xs"
                    onClick={onEndBattle}
                    title="End battle on Hub"
                  >
                    <Square size={10} /> End
                  </button>
                )}
              </div>
            )}
          </div>

          {effectiveGmHubMode && activeBattle.hiddenTurn && (
            <div className="reminder-banner reminder-banner-warn" role="status">
              <span>
                <strong>Hidden creature&apos;s turn</strong> — players see the
                previous shown combatant. Click Next Turn when ready.
              </span>
            </div>
          )}

          {isInitPhase && (
            <div className="row-sub" style={{ marginTop: -2 }}>
              {effectiveGmHubMode
                ? "Players submit their own initiative directly to Hub. Click Begin Round 1 once everyone is ready."
                : (
                    <>
                      Players are prompted to enter their IRL Initiative right now (enemies stay
                      hidden until you click <strong>Begin Round 1</strong>).
                    </>
                  )}
            </div>
          )}

          {/* Automatic Initiative Setup Bar (standalone only — Hub owns initiative) */}
          {!effectiveGmHubMode && missingInitCount > 0 && (
            <div className="init-setup-bar">
              <span className="row-sub">
                <Dices size={11} style={{ verticalAlign: "-2px", marginRight: 4 }} />
                <strong>{missingInitCount}</strong> missing init (players can enter theirs
                in Battle)
              </span>
              <div className="btn-row">
                {missingNpcInitCount > 0 && (
                  <button
                    type="button"
                    className="btn btn-primary btn-xs"
                    onClick={onRollNpcInit}
                    title="Roll 1d20 + Perception for all NPCs without initiative"
                  >
                    <Dices size={11} /> Roll NPCs
                  </button>
                )}
                <button
                  type="button"
                  className="btn btn-secondary btn-xs"
                  onClick={onSortInit}
                  title="Sort combatants descending by Initiative"
                >
                  Sort
                </button>
              </div>
            </div>
          )}

          {/* Collapsible GM Visibility, Initiative Tools & Reinforcements (standalone only) */}
          {!effectiveGmHubMode && (
            <details className="disclosure disclosure-subtle">
            <summary>
              <span className="disclosure-summary-main">
                Controls &amp; Visibility
              </span>
              <span className="row-sub">
                {vis.showInitiativeToPlayers ? "Init On" : "Init Hidden"} ·{" "}
                {HP_MODE_LABELS[vis.playerMonsterHp]}
              </span>
            </summary>
            <div className="disclosure-body">
              <div className="visibility-strip">
                <button
                  type="button"
                  className={`cond-chip ${vis.showInitiativeToPlayers ? "cond-chip-active" : ""}`}
                  onClick={() =>
                    updateVisibility({
                      showInitiativeToPlayers: !vis.showInitiativeToPlayers,
                    })
                  }
                  title="Toggle whether Players can see the Initiative list"
                >
                  {vis.showInitiativeToPlayers ? <Eye size={10} /> : <EyeOff size={10} />}{" "}
                  {vis.showInitiativeToPlayers ? "Init: Shown" : "Init: Hidden"}
                </button>
                <button
                  type="button"
                  className="cond-chip cond-chip-active"
                  onClick={() => updateVisibility({ playerMonsterHp: nextHpMode })}
                  title="Cycle how Players see Monster HP (Bar / Exact / Hidden)"
                >
                  {HP_MODE_LABELS[vis.playerMonsterHp]}
                </button>
                <button
                  type="button"
                  className={`cond-chip ${vis.showMapOverlaysToPlayers ? "cond-chip-active" : ""}`}
                  onClick={() =>
                    updateVisibility({
                      showMapOverlaysToPlayers: !vis.showMapOverlaysToPlayers,
                    })
                  }
                  title="Toggle on-map HP/condition overlays for Players"
                >
                  Map Chips: {vis.showMapOverlaysToPlayers ? "On" : "Off"}
                </button>
                <button
                  type="button"
                  className={`cond-chip ${
                    vis.autoApplyCombatOutcomes !== false ? "cond-chip-active" : ""
                  }`}
                  onClick={() =>
                    updateVisibility({
                      autoApplyCombatOutcomes:
                        vis.autoApplyCombatOutcomes === false ? true : false,
                    })
                  }
                  title="Automatically apply incoming Strikes, Spells, PF2e IWR & Conditions to Battle combatants"
                >
                  Auto-Apply: {vis.autoApplyCombatOutcomes !== false ? "On" : "Off"}
                </button>
              </div>

              <div className="card-header" style={{ flexWrap: "wrap", gap: 4 }}>
                <div className="btn-row">
                  <button
                    type="button"
                    className="btn btn-secondary btn-xs"
                    onClick={onRollNpcInit}
                    title="Roll 1d20 + Perception for all NPCs without initiative"
                  >
                    <Dices size={11} /> Roll NPC Init
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost btn-xs"
                    onClick={onSortInit}
                    title="Sort combatants descending by Initiative"
                  >
                    Sort
                  </button>
                </div>
                <button
                  type="button"
                  className="btn btn-ghost btn-xs"
                  onClick={onEndBattle}
                  title="End active battle (keeps Fight Session log for Flow)"
                >
                  <Square size={10} /> End Battle
                </button>
              </div>

              <div className="inline-add-row">
                <select
                  className="select input-xs"
                  value={quickMonsterId}
                  onChange={(e) => setQuickMonsterId(e.target.value)}
                >
                  <option value="">+ Drop-in reinforcement monster...</option>
                  {allTemplates.map((t) => (
                    <option key={t.id} value={t.id}>
                      Lv {t.level} · {t.name} (HP {t.maxHp}, AC {t.ac})
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  className="btn btn-secondary btn-xs"
                  disabled={!quickMonsterId}
                  onClick={() => {
                    const tpl = allTemplates.find((t) => t.id === quickMonsterId);
                    if (tpl) {
                      onAddMonsterToLiveBattle(tpl);
                      setQuickMonsterId("");
                    }
                  }}
                >
                  <Plus size={11} /> Add
                </button>
              </div>
            </div>
          </details>
          )}
        </section>

        {/* Grimoire-Style Live Combatant Rows */}
        <div className="list-stack">
          {activeBattle.combatants.map((c, idx) => {
            const isTurn =
              !activeBattle.hiddenTurn && idx === activeBattle.activeTurnIndex;
            const isPiloted =
              !effectiveGmHubMode &&
              c.side === "npc" &&
              activeNpcCombatantId === c.id;
            const hasExactHp =
              c.currentHp !== undefined && c.maxHp !== undefined;
            const hpPct =
              hasExactHp && c.maxHp! > 0
                ? Math.max(
                    0,
                    Math.min(100, Math.round((c.currentHp! / c.maxHp!) * 100))
                  )
                : c.hpSteps === undefined
                ? c.hpPercent
                : undefined;
            const bloodied =
              hasExactHp &&
              hpPct !== undefined &&
              c.currentHp! > 0 &&
              hpPct <= 50;
            const canGmEditHubRow = effectiveGmHubMode && c.side !== "pc";
            const canEditConditions = !effectiveGmHubMode || canGmEditHubRow;

            return (
              <div
                key={c.id}
                className={`battle-row ${isTurn ? "battle-row-active" : ""} ${
                  c.isHiddenFromPlayers ? "battle-row-hidden" : ""
                } ${c.isDefeated ? "battle-row-defeated" : ""}`}
              >
                <div className="init-col">
                  {effectiveGmHubMode ? (
                    <div className="init-badge">{c.initiative ?? "—"}</div>
                  ) : (
                    <input
                      className="init-input"
                      type="number"
                      value={c.initiative ?? ""}
                      placeholder="—"
                      aria-label={`Initiative for ${c.name}`}
                      title={`Click to set Initiative (bonus +${c.initiativeBonus})`}
                      onChange={(e) =>
                        updateCombatant(c.id, {
                          initiative:
                            e.target.value.trim() === ""
                              ? null
                              : Number(e.target.value),
                        })
                      }
                    />
                  )}
                  <span className="init-col-label">INIT</span>
                </div>

                <div style={{ flex: 1, minWidth: 0 }}>
                  <div className="card-header" style={{ gap: 4 }}>
                    <div className="row-title" style={{ minWidth: 0 }}>
                      {isTurn && <span className="turn-arrow">▶ </span>}
                      <span>{c.name}</span>{" "}
                      <span className={`pill ${c.side === "pc" ? "pill-pc" : ""}`}>
                        {c.combatantKind === "hazard"
                          ? "Hazard"
                          : c.side === "pc"
                          ? "PC"
                          : "NPC"}
                      </span>
                      {bloodied && <span className="pill pill-danger">Bloodied</span>}
                      {!hasExactHp &&
                        c.hpSteps === undefined &&
                        c.hpWords &&
                        c.hpWords !== "Unhurt" && (
                          <span
                            className={`pill ${
                              c.hpWords === "Bloodied" ||
                              c.hpWords === "Near death" ||
                              c.hpWords === "Down"
                                ? "pill-danger"
                                : ""
                            }`}
                          >
                            {c.hpWords}
                          </span>
                        )}
                      {c.isHiddenFromPlayers && (
                        <span className="pill">Hidden</span>
                      )}
                    </div>
                    {!effectiveGmHubMode && (
                      <div className="btn-row">
                        {c.side === "npc" && (
                          <button
                            type="button"
                            className={`btn btn-xs ${
                              isPiloted || isTurn ? "btn-primary" : "btn-secondary"
                            }`}
                            onClick={() => onActAsCombatant(c)}
                            title="Pilot this NPC in the Combat panel"
                          >
                            {isPiloted ? "Playing" : "Act"}
                          </button>
                        )}
                        {c.side === "npc" && (
                          <button
                            type="button"
                            className="btn-icon btn-icon-xs"
                            onClick={() => void onToggleCombatantHidden(c.id)}
                            title={
                              c.isHiddenFromPlayers
                                ? "Reveal to players (and reveal token)"
                                : "Hide from players (and hide token)"
                            }
                          >
                            {c.isHiddenFromPlayers ? (
                              <EyeOff size={11} />
                            ) : (
                              <Eye size={11} />
                            )}
                          </button>
                        )}
                        {c.side === "npc" && (
                          <button
                            type="button"
                            className="btn-icon btn-icon-xs"
                            onClick={() => removeCombatant(c.id)}
                            title="Remove from battle"
                          >
                            <Trash2 size={10} />
                          </button>
                        )}
                      </div>
                    )}
                  </div>

                  {/* HP Display + Quick Inline Adjustments */}
                  <div className="battle-hp-row" style={{ flexWrap: "wrap" }}>
                    <span className="row-sub">
                      {c.ac !== undefined && (
                        <>
                          <Shield size={10} /> AC {c.ac}
                        </>
                      )}
                      {c.ac !== undefined && (hasExactHp || (c.hpWords && c.hpSteps === undefined))
                        ? " · "
                        : ""}
                      {hasExactHp ? (
                        <strong>
                          {c.currentHp}/{c.maxHp}
                          {c.tempHp ? ` (+${c.tempHp} temp)` : ""}
                        </strong>
                      ) : !hasExactHp && c.hpSteps === undefined && c.hpWords ? (
                        <strong>{c.hpWords}</strong>
                      ) : null}
                    </span>
                    {!effectiveGmHubMode && hasExactHp && (
                      <div className="btn-row">
                        <button
                          type="button"
                          className="math-pill"
                          onClick={() =>
                            updateCombatant(c.id, {
                              currentHp: c.currentHp! - 5,
                            })
                          }
                        >
                          −5
                        </button>
                        <button
                          type="button"
                          className="math-pill"
                          onClick={() =>
                            updateCombatant(c.id, {
                              currentHp: c.currentHp! - 1,
                            })
                          }
                        >
                          −1
                        </button>
                        <button
                          type="button"
                          className="math-pill"
                          onClick={() =>
                            updateCombatant(c.id, {
                              currentHp: c.currentHp! + 5,
                            })
                          }
                        >
                          +5
                        </button>
                        <button
                          type="button"
                          className="math-pill"
                          onClick={() =>
                            setEditingCondId((prev) =>
                              prev === c.id ? null : c.id
                            )
                          }
                          title="Add condition chip"
                        >
                          +Cond
                        </button>
                      </div>
                    )}
                    {canGmEditHubRow && (
                      <div className="btn-row" style={{ flexWrap: "wrap", gap: 4 }}>
                        {onApplyCombatantHpDelta && (
                          <>
                            <button
                              type="button"
                              className="math-pill"
                              onClick={() => onApplyCombatantHpDelta(c.id, -10)}
                            >
                              −10
                            </button>
                            <button
                              type="button"
                              className="math-pill"
                              onClick={() => onApplyCombatantHpDelta(c.id, -5)}
                            >
                              −5
                            </button>
                            <button
                              type="button"
                              className="math-pill"
                              onClick={() => onApplyCombatantHpDelta(c.id, -1)}
                            >
                              −1
                            </button>
                            <button
                              type="button"
                              className="math-pill"
                              onClick={() => onApplyCombatantHpDelta(c.id, 5)}
                            >
                              +5
                            </button>
                            <input
                              className="input input-xs"
                              style={{ width: 60, flex: "0 0 60px" }}
                              type="number"
                              placeholder="Δ"
                              aria-label={`HP delta for ${c.name}`}
                              value={hpDeltaDrafts[c.id] ?? ""}
                              onChange={(e) =>
                                setHpDeltaDrafts((prev) => ({
                                  ...prev,
                                  [c.id]: e.target.value,
                                }))
                              }
                              onKeyDown={(e) => {
                                if (e.key === "Enter") submitCustomHpDelta(c.id);
                              }}
                            />
                            <button
                              type="button"
                              className="btn btn-secondary btn-xs"
                              disabled={!(hpDeltaDrafts[c.id] ?? "").trim()}
                              onClick={() => submitCustomHpDelta(c.id)}
                            >
                              Apply
                            </button>
                          </>
                        )}
                        {onSetCombatantCondition && (
                          <button
                            type="button"
                            className="math-pill"
                            onClick={() =>
                              setEditingCondId((prev) =>
                                prev === c.id ? null : c.id
                              )
                            }
                            title="Add condition chip"
                          >
                            +Cond
                          </button>
                        )}
                      </div>
                    )}
                  </div>

                  {c.hpSteps !== undefined ? (
                    <HpStepBar steps={c.hpSteps} side={c.side} />
                  ) : hpPct !== undefined ? (
                    <div className="hp-bar-track">
                      <div
                        className={`hp-bar-fill ${
                          hpPct <= 25
                            ? "hp-bar-crit"
                            : hpPct <= 50
                            ? "hp-bar-bloodied"
                            : c.side === "pc"
                            ? "hp-bar-pc"
                            : "hp-bar-npc"
                        }`}
                        style={{ width: `${hpPct}%` }}
                      />
                    </div>
                  ) : null}

                  {/* Subtle GM-only IWR Defense Hint for NPCs */}
                  {c.side === "npc" &&
                    c.monsterTemplateId &&
                    (() => {
                      const tpl = allTemplates.find((t) => t.id === c.monsterTemplateId);
                      if (!tpl) return null;
                      const iwrParts: string[] = [];
                      if (tpl.immunities?.length)
                        iwrParts.push(`Imm: ${tpl.immunities.slice(0, 3).join(", ")}`);
                      if (tpl.weaknesses?.length)
                        iwrParts.push(`Weak: ${tpl.weaknesses.join(", ")}`);
                      if (tpl.resistances?.length)
                        iwrParts.push(`Res: ${tpl.resistances.join(", ")}`);
                      if (iwrParts.length === 0) return null;
                      return (
                        <div className="row-sub" style={{ marginTop: 3, fontSize: 10.5, color: "#fde68a" }}>
                          {iwrParts.join(" · ")}
                        </div>
                      );
                    })()}

                  {/* Token Link / Spawn Row (for unplaced NPCs) */}
                  {c.side === "npc" && !c.linkedTokenId && (
                    <div className="battle-token-row">
                      <span className="row-sub">Unplaced on map</span>
                      <div className="btn-row">
                        <button
                          type="button"
                          className="btn btn-secondary btn-xs"
                          onClick={() => void onSpawnCombatantToken(c)}
                          title="Spawn a token for this monster onto the OBR map"
                        >
                          <MapPin size={10} /> Spawn Token
                        </button>
                        {gmSceneTokens.length > 0 && (
                          <select
                            className="select select-compact"
                            value=""
                            onChange={(e) => {
                              if (e.target.value) {
                                updateCombatant(c.id, {
                                  linkedTokenId: e.target.value,
                                });
                              }
                            }}
                          >
                            <option value="">Link...</option>
                            {gmSceneTokens.map((t) => (
                              <option key={t.id} value={t.id}>
                                {t.name}
                              </option>
                            ))}
                          </select>
                        )}
                      </div>
                    </div>
                  )}

                  {/* Active Conditions */}
                  {c.activeConditions.length > 0 && (
                    <div className="condition-chip-row" style={{ marginTop: 4 }}>
                      {c.activeConditions.map((cond) =>
                        canEditConditions ? (
                          <button
                            key={cond.name}
                            type="button"
                            className="cond-chip cond-chip-active"
                            title="Click to remove condition"
                            onClick={() => {
                              if (effectiveGmHubMode && onRemoveCombatantCondition) {
                                onRemoveCombatantCondition(c.id, cond.name);
                              } else {
                                updateCombatant(c.id, {
                                  activeConditions: c.activeConditions.filter(
                                    (x) => x.name !== cond.name
                                  ),
                                });
                              }
                            }}
                          >
                            {formatCondition(cond)} ×
                          </button>
                        ) : (
                          <span
                            key={cond.name}
                            className="cond-chip cond-chip-active"
                          >
                            {formatCondition(cond)}
                          </span>
                        )
                      )}
                    </div>
                  )}

                  {canEditConditions && editingCondId === c.id && (
                    <div className="inline-add-row" style={{ marginTop: 4 }}>
                      <input
                        className="input input-xs"
                        placeholder="e.g. Prone, Frightened 2, Off-Guard"
                        value={quickCondText}
                        onChange={(e) => setQuickCondText(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") {
                            if (effectiveGmHubMode && onSetCombatantCondition) {
                              submitHubCondition(c.id);
                            } else {
                              handleAddConditionToCombatant(c);
                            }
                          }
                        }}
                        autoFocus
                      />
                      <button
                        type="button"
                        className="btn btn-primary btn-xs"
                        onClick={() => {
                          if (effectiveGmHubMode && onSetCombatantCondition) {
                            submitHubCondition(c.id);
                          } else {
                            handleAddConditionToCombatant(c);
                          }
                        }}
                      >
                        Add
                      </button>
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    );
  };

  if (isConsoleMode || effectiveGmHubMode) {
    return renderLiveBattle();
  }

  return (
    <div className="panel-stack">
      {/* Sub-mode switcher + Full-Screen Browser Tab Launcher */}
      <div className="card-header" style={{ gap: 6 }}>
        <div className="segmented" style={{ flex: 1 }}>
          <button
            type="button"
            className={`seg-btn ${subTab === "live" ? "seg-active" : ""}`}
            onClick={() => setSubTab("live")}
          >
            Live
          </button>
          <button
            type="button"
            className={`seg-btn ${subTab === "planner" ? "seg-active" : ""}`}
            onClick={() => setSubTab("planner")}
          >
            Planner
          </button>
          <button
            type="button"
            className={`seg-btn ${subTab === "library" ? "seg-active" : ""}`}
            onClick={() => setSubTab("library")}
          >
            Monsters
          </button>
        </div>

        {(onOpenBattleConsole || (hubRoomId && hubSecret)) && (
          <div className="btn-row">
            {hubRoomId && hubSecret && (
              <button
                type="button"
                className="btn btn-secondary btn-xs"
                onClick={() => setHubDrawerOpen(true)}
                title="Connect your external Django/React Campaign Hub in real time"
              >
                <Plug size={11} /> Hub
              </button>
            )}
            {onOpenBattleConsole && (
              <button
                type="button"
                className="btn btn-primary btn-xs"
                onClick={onOpenBattleConsole}
                title="Open full-screen GM Battle Console in a connected browser tab"
              >
                Console <ExternalLink size={11} />
              </button>
            )}
            {onRotateConsoleKey && (
              <button
                type="button"
                className="btn-icon btn-icon-xs"
                onClick={onRotateConsoleKey}
                title="Rotate GM Console secret key (disconnects old browser tabs)"
              >
                <KeyRound size={11} />
              </button>
            )}
          </div>
        )}
      </div>

      {subTab === "live" && renderLiveBattle()}

      {subTab === "planner" && (
        <EncounterPlannerPanel
          encounters={encounters}
          customTemplates={customTemplates}
          characters={characters}
          gmSceneTokens={gmSceneTokens}
          isObrAvailable={isObrAvailable}
          catalogVersion={catalogVersion}
          selectedEncounterId={selectedEncId}
          onSelectEncounter={setSelectedEncId}
          onSaveTemplate={onSaveTemplate}
          onSaveEncounter={onSaveEncounter}
          onDeleteEncounter={onDeleteEncounter}
          onStartEncounter={handleStartAndSwitch}
        />
      )}

      {subTab === "library" && (
        <MonsterLibraryPanel
          customTemplates={customTemplates}
          onSaveTemplate={onSaveTemplate}
          onDeleteTemplate={onDeleteTemplate}
          catalogVersion={catalogVersion}
          onAddToEncounter={(tpl, count) => {
            const target =
              encounters.find((e) => e.id === selectedEncId) ?? encounters[0];
            if (!target) {
              const fresh: PlannedEncounter = {
                id: `enc-${crypto.randomUUID().slice(0, 8)}`,
                name: "Planned Fight 1",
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
              onSaveEncounter(fresh);
              setSelectedEncId(fresh.id);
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
            onSaveEncounter({
              ...target,
              slots: [...target.slots, ...added],
              updatedAt: Date.now(),
            });
          }}
        />
      )}

      {hubDrawerOpen && hubRoomId && hubSecret && (
        <HubSyncDrawer
          roomId={hubRoomId}
          secret={hubSecret}
          onRotateSecret={onRotateConsoleKey}
          onClose={() => setHubDrawerOpen(false)}
        />
      )}
    </div>
  );
}

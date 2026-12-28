import { useEffect, useMemo, useState } from "react";
import {
  CheckCircle2,
  Crosshair,
  Flame,
  Plus,
  RotateCcw,
  Send,
  SlidersHorizontal,
  Sparkles,
  Swords,
  X,
} from "lucide-react";
import type {
  ActiveAoeConfig,
  AoeShape,
  CharacterSheet,
  CombatEvent,
  SaveRequestPayload,
  SaveType,
  TokenRef,
} from "../../core/types";
import type {
  ConnectorCommand,
  ConnectorCommandResult,
} from "../connector/types";
import {
  activateObrAoeTool,
  deactivateObrAoeTool,
  getAoeColor,
  type AoeAreaCapturedEvent,
} from "../aoe/aoeTool";
import { broadcastCastFlash, broadcastSaveRequested } from "../obr/broadcast";
import { lookupSpellMetadata } from "../pathbuilder/spellDict";
import {
  createFreshTurnEconomy,
  spendActionPips,
  toggleActionPip,
  type TurnEconomyState,
} from "./turnEconomy";
import {
  buildReportActionCommand,
  formatReportActionError,
  normalizeDamageDrafts,
  QUICK_DAMAGE_TYPES,
  splitCapturedTargets,
  type QuickDamageDraft,
  type QuickTargetOption,
} from "./quickActionHelpers";

export type QuickActionMode = "strike" | "spell" | "area";

export interface QuickActionsPanelProps {
  isGm: boolean;
  isHubMode: boolean;
  hubFightId?: string;
  actorId?: string | null;
  actorName: string;
  actorTokenId?: string | null;
  activeCharacter: CharacterSheet | null;
  combatants: QuickTargetOption[];
  selectedTarget: TokenRef | null;
  requestedMode?: { mode: QuickActionMode; nonce: number } | null;
  isObrAvailable: boolean;
  isAoeToolActive: boolean;
  lastCapturedArea: AoeAreaCapturedEvent | null;
  onConsumeCapturedArea: () => void;
  turnEconomy: TurnEconomyState;
  onUpdateTurnEconomy: (updater: (prev: TurnEconomyState) => TurnEconomyState) => void;
  onEndTurn?: () => void;
  endTurnDisabled?: boolean;
  endTurnDisabledReason?: string;
  onSendHubCommand?: (
    command: Extract<ConnectorCommand, { type: "REPORT_ACTION" }>
  ) => Promise<ConnectorCommandResult>;
  onLogStandaloneEvent?: (event: CombatEvent) => void;
  playerId: string;
  onSwitchToFullPanel?: () => void;
}

const SHAPE_OPTIONS: Array<{ id: AoeShape; label: string }> = [
  { id: "burst", label: "Burst" },
  { id: "cone", label: "Cone" },
  { id: "line", label: "Line" },
  { id: "emanation", label: "Emanation" },
  { id: "freehand", label: "Draw" },
];

const SAVE_OPTIONS: Array<{ id: "reflex" | "fortitude" | "will"; label: string }> = [
  { id: "reflex", label: "Reflex" },
  { id: "fortitude", label: "Fortitude" },
  { id: "will", label: "Will" },
];

function makeDamageRow(amount = "", type = "fire"): QuickDamageDraft {
  return {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    amount,
    type,
  };
}

function mapWeaponDamageType(code?: string): string {
  const c = (code ?? "").trim().toUpperCase();
  if (c === "S") return "slashing";
  if (c === "P") return "piercing";
  if (c === "B") return "bludgeoning";
  return (code ?? "slashing").toLowerCase() || "slashing";
}

function mapSaveTypeToTitle(t: "reflex" | "fortitude" | "will"): SaveType {
  if (t === "fortitude") return "Fortitude";
  if (t === "will") return "Will";
  return "Reflex";
}

export function QuickActionsPanel({
  isGm,
  isHubMode,
  hubFightId,
  actorId,
  actorName,
  actorTokenId,
  activeCharacter,
  combatants,
  selectedTarget,
  requestedMode,
  isObrAvailable,
  isAoeToolActive,
  lastCapturedArea,
  onConsumeCapturedArea,
  turnEconomy,
  onUpdateTurnEconomy,
  onEndTurn,
  endTurnDisabled,
  endTurnDisabledReason,
  onSendHubCommand,
  onLogStandaloneEvent,
  playerId,
  onSwitchToFullPanel,
}: QuickActionsPanelProps) {
  const [mode, setMode] = useState<QuickActionMode>("strike");

  // Strike fields
  const [strikeTargetId, setStrikeTargetId] = useState<string>("");
  const [strikeName, setStrikeName] = useState<string>("");
  const [attackDie, setAttackDie] = useState<string>("");
  const [attackTotal, setAttackTotal] = useState<string>("");
  const [strikeDamageRows, setStrikeDamageRows] = useState<QuickDamageDraft[]>([
    makeDamageRow("", "slashing"),
  ]);

  // Spell (single / multi-target Save or Spell Attack) fields
  const [spellName, setSpellName] = useState<string>("");
  const [spellResolution, setSpellResolution] = useState<"save" | "attack">("save");
  const [spellTargetIds, setSpellTargetIds] = useState<string[]>([]);
  const [spellAddTargetDraft, setSpellAddTargetDraft] = useState<string>("");
  const [spellDie, setSpellDie] = useState<string>("");
  const [spellTotal, setSpellTotal] = useState<string>("");
  const [spellSaveType, setSpellSaveType] = useState<
    "reflex" | "fortitude" | "will"
  >("reflex");
  const [spellSaveDc, setSpellSaveDc] = useState<string>("22");
  const [spellBasicSave, setSpellBasicSave] = useState<boolean>(true);
  const [spellDamageRows, setSpellDamageRows] = useState<QuickDamageDraft[]>([
    makeDamageRow("", "electricity"),
  ]);

  // Area (drawable AoE on Owlbear) fields
  const [areaName, setAreaName] = useState<string>("");
  const [areaShape, setAreaShape] = useState<AoeShape>("burst");
  const [areaSizeFt, setAreaSizeFt] = useState<number>(20);
  const [includeCaster, setIncludeCaster] = useState<boolean>(false);
  const [areaDamageRows, setAreaDamageRows] = useState<QuickDamageDraft[]>([
    makeDamageRow("", "fire"),
  ]);
  const [saveType, setSaveType] = useState<"reflex" | "fortitude" | "will">("reflex");
  const [saveDc, setSaveDc] = useState<string>("22");
  const [basicSave, setBasicSave] = useState<boolean>(true);
  const [areaTargetIds, setAreaTargetIds] = useState<string[]>([]);
  const [alsoInAreaAllies, setAlsoInAreaAllies] = useState<QuickTargetOption[]>([]);
  const [capturedSquares, setCapturedSquares] = useState<
    Array<{ x: number; y: number }>
  >([]);
  const [capturedSummaryText, setCapturedSummaryText] = useState<string>("");
  const [addTargetDraft, setAddTargetDraft] = useState<string>("");

  // Submission status
  const [sending, setSending] = useState<boolean>(false);
  const [sentNotice, setSentNotice] = useState<string | null>(null);
  const [errorNotice, setErrorNotice] = useState<string | null>(null);

  const combatantById = useMemo(
    () => new Map(combatants.map((c) => [c.id, c])),
    [combatants]
  );

  // Switch mode when user clicks Strike / Spell / Area from the map target action bar
  useEffect(() => {
    if (requestedMode) {
      setMode(requestedMode.mode);
      setErrorNotice(null);
    }
  }, [requestedMode]);

  // Sync map-clicked token (monster, NPC, or ally!) into Strike & Spell target automatically
  useEffect(() => {
    if (!selectedTarget) return;
    let resolvedId = "";
    const byToken = combatants.find((c) => c.linkedTokenId === selectedTarget.id);
    if (byToken) {
      resolvedId = byToken.id;
    } else {
      const lower = selectedTarget.name.trim().toLowerCase();
      const byName = combatants.find((c) => c.name.trim().toLowerCase() === lower);
      if (byName) {
        resolvedId = byName.id;
      } else if (!isHubMode) {
        resolvedId = selectedTarget.id;
      }
    }
    if (!resolvedId) return;
    setStrikeTargetId(resolvedId);
    setSpellTargetIds((prev) =>
      prev.length <= 1 ? [resolvedId] : prev.includes(resolvedId) ? prev : [...prev, resolvedId]
    );
  }, [selectedTarget, combatants, isHubMode]);

  // Default Strike & Spell target to first non-defeated enemy if none chosen yet
  useEffect(() => {
    const firstEnemy = combatants.find((c) => c.kind !== "pc" && !c.isDefeated);
    if (!firstEnemy) return;
    if (!strikeTargetId || !combatantById.has(strikeTargetId)) {
      setStrikeTargetId(firstEnemy.id);
    }
    if (spellTargetIds.length === 0) {
      setSpellTargetIds([firstEnemy.id]);
    }
  }, [combatants, strikeTargetId, spellTargetIds.length, combatantById]);

  // Consume newly drawn/placed AoE area captured from the Owlbear map
  useEffect(() => {
    if (!lastCapturedArea) return;
    setMode("area");
    setAreaShape(lastCapturedArea.shape);
    if (lastCapturedArea.shape !== "freehand" && lastCapturedArea.sizeFt > 0) {
      setAreaSizeFt(lastCapturedArea.sizeFt);
    }
    setCapturedSquares(lastCapturedArea.squares);
    setCapturedSummaryText(lastCapturedArea.spatialSummary.summaryText);

    const split = splitCapturedTargets({
      caughtTokens: lastCapturedArea.caughtTargets,
      combatants,
      actorId,
      actorTokenId,
    });
    const nextIds = split.enemies.map((e) => e.id);
    if (!isHubMode && split.unmatchedTokens.length > 0) {
      for (const u of split.unmatchedTokens) {
        if (!nextIds.includes(u.tokenId)) nextIds.push(u.tokenId);
      }
    }
    setAreaTargetIds(nextIds);
    setAlsoInAreaAllies(split.allies);
    setErrorNotice(null);
    onConsumeCapturedArea();
  }, [
    lastCapturedArea,
    combatants,
    actorId,
    actorTokenId,
    isHubMode,
    onConsumeCapturedArea,
  ]);

  // Optional 1-tap Quick-Fill options ONLY if local Pathbuilder sheet is loaded
  const quickWeapons = useMemo(
    () => (activeCharacter?.weapons ?? []).filter((w) => !w.isStowed),
    [activeCharacter]
  );
  const quickSpells = useMemo(() => {
    if (!activeCharacter) return [];
    const seen = new Set<string>();
    const out: Array<{ name: string; dc: number }> = [];
    for (const sc of activeCharacter.spellCasters ?? []) {
      for (const rankGroup of sc.spellsByRank ?? []) {
        for (const sName of rankGroup.spells) {
          const key = sName.trim().toLowerCase();
          if (seen.has(key)) continue;
          seen.add(key);
          out.push({ name: sName, dc: sc.spellDc || 20 });
        }
      }
    }
    for (const fg of activeCharacter.focusSpellGroups ?? []) {
      for (const sName of [
        ...(fg.focusSpells ?? []),
        ...(fg.focusCantrips ?? []),
      ]) {
        const key = sName.trim().toLowerCase();
        if (seen.has(key)) continue;
        seen.add(key);
        out.push({ name: sName, dc: fg.spellDc || 20 });
      }
    }
    return out;
  }, [activeCharacter]);

  const handleQuickFillWeapon = (weaponId: string) => {
    const w = quickWeapons.find((x) => x.id === weaponId);
    if (!w) return;
    setStrikeName(w.name);
    setStrikeDamageRows([makeDamageRow("", mapWeaponDamageType(w.damageType))]);
  };

  const handleQuickFillSpellInto = (targetMode: "spell" | "area", name: string) => {
    const entry = quickSpells.find((s) => s.name === name);
    if (!entry) return;
    const meta = lookupSpellMetadata(entry.name);
    if (targetMode === "spell") {
      setSpellName(entry.name);
      setSpellSaveDc(String(entry.dc));
      if (meta) {
        if (meta.save === "Spell Attack") {
          setSpellResolution("attack");
        } else {
          setSpellResolution("save");
          if (meta.save === "Fortitude") setSpellSaveType("fortitude");
          else if (meta.save === "Will") setSpellSaveType("will");
          else setSpellSaveType("reflex");
          if (typeof meta.isBasicSave === "boolean") {
            setSpellBasicSave(meta.isBasicSave);
          }
        }
        if (meta.damageType) {
          setSpellDamageRows([makeDamageRow("", meta.damageType.toLowerCase())]);
        }
      }
      return;
    }

    setAreaName(entry.name);
    setSaveDc(String(entry.dc));
    if (meta) {
      if (meta.area?.shape) setAreaShape(meta.area.shape);
      if (meta.area?.sizeFt) setAreaSizeFt(meta.area.sizeFt);
      if (meta.save === "Fortitude") setSaveType("fortitude");
      else if (meta.save === "Will") setSaveType("will");
      else setSaveType("reflex");
      if (typeof meta.isBasicSave === "boolean") {
        setBasicSave(meta.isBasicSave);
      }
      if (meta.damageType) {
        setAreaDamageRows([makeDamageRow("", meta.damageType.toLowerCase())]);
      }
    }
  };

  const handlePlaceOnMap = async () => {
    if (isAoeToolActive) {
      await deactivateObrAoeTool();
      return;
    }
    const primaryDmgType = areaDamageRows[0]?.type || "fire";
    const cfg: ActiveAoeConfig = {
      casterCharacterKey: activeCharacter?.characterKey ?? actorId ?? "freehand",
      casterName: actorName,
      casterTokenId: actorTokenId ?? activeCharacter?.linkedTokenId,
      spellName: areaName.trim() || "Area Effect",
      shape: areaShape,
      sizeFt: Math.max(5, Math.min(120, areaSizeFt || 20)),
      saveType: mapSaveTypeToTitle(saveType),
      saveDc: Number(saveDc) || undefined,
      damageType: primaryDmgType,
      rolledDamage: normalizeDamageDrafts(areaDamageRows)[0]?.amount,
      includeCaster,
      actionCost: 2,
      captureOnly: true,
    };
    await activateObrAoeTool(cfg);
  };

  const updateDamageRow = (
    setter: React.Dispatch<React.SetStateAction<QuickDamageDraft[]>>,
    id: string,
    patch: Partial<QuickDamageDraft>
  ) => {
    setter((prev) => prev.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  };

  const removeDamageRow = (
    setter: React.Dispatch<React.SetStateAction<QuickDamageDraft[]>>,
    id: string
  ) => {
    setter((prev) => (prev.length > 1 ? prev.filter((r) => r.id !== id) : prev));
  };

  const handleSubmit = async () => {
    setErrorNotice(null);
    setSentNotice(null);

    const activeTargets =
      mode === "strike"
        ? strikeTargetId
          ? [strikeTargetId]
          : []
        : mode === "spell"
        ? spellTargetIds
        : areaTargetIds;

    const activeDamageRows =
      mode === "strike"
        ? strikeDamageRows
        : mode === "spell"
        ? spellDamageRows
        : areaDamageRows;

    if (isHubMode && onSendHubCommand) {
      const built = buildReportActionCommand({
        mode,
        fightId: hubFightId ?? "",
        actorId: actorId ?? "",
        name:
          mode === "strike"
            ? strikeName
            : mode === "spell"
            ? spellName
            : areaName,
        damageRows: activeDamageRows,
        targets: activeTargets,
        spellResolution: mode === "spell" ? spellResolution : undefined,
        save:
          mode === "area"
            ? { type: saveType, dc: saveDc, basic: basicSave }
            : mode === "spell" && spellResolution === "save"
            ? {
                type: spellSaveType,
                dc: spellSaveDc,
                basic: spellBasicSave,
              }
            : undefined,
        attack:
          mode === "strike"
            ? { die: attackDie, total: attackTotal }
            : mode === "spell" && spellResolution === "attack"
            ? { die: spellDie, total: spellTotal }
            : undefined,
      });

      if (!built.ok) {
        setErrorNotice(built.error);
        return;
      }

      setSending(true);
      try {
        const res = await onSendHubCommand(built.command);
        if (!res.ok) {
          setErrorNotice(formatReportActionError(res));
          return;
        }
        if (mode === "area" && capturedSquares.length > 0) {
          void broadcastCastFlash({
            id: crypto.randomUUID(),
            squares: capturedSquares,
            color: getAoeColor(built.command.damage[0]?.type),
            durationMs: 1800,
            spellName: built.command.name,
          });
        }
        const cost: 1 | 2 = mode === "strike" ? 1 : 2;
        const isAttackRoll =
          mode === "strike" ||
          (mode === "spell" && spellResolution === "attack");
        onUpdateTurnEconomy((prev) => ({
          ...prev,
          actionsUsed: spendActionPips(prev.actionsUsed, cost),
          attacksThisTurn: isAttackRoll
            ? prev.attacksThisTurn + 1
            : prev.attacksThisTurn,
        }));
        setSentNotice(`Sent: ${built.command.name} to Hub`);
      } finally {
        setSending(false);
      }
      return;
    }

    // Standalone local fallback (no Hub connected)
    const cleanDamage = normalizeDamageDrafts(activeDamageRows);
    const totalDmg = cleanDamage.reduce((sum, d) => sum + d.amount, 0);
    const primaryType =
      cleanDamage[0]?.type ?? (mode === "strike" ? "slashing" : "fire");

    if (mode === "strike" || (mode === "spell" && spellResolution === "attack")) {
      const targetId = activeTargets[0];
      if (!targetId) {
        setErrorNotice("Pick a target on the map or from the list first.");
        return;
      }
      const target = combatantById.get(targetId);
      const label =
        mode === "strike"
          ? strikeName.trim() || "Strike"
          : spellName.trim() || "Spell Attack";
      const totalRoll = Number(mode === "strike" ? attackTotal : spellTotal);
      const dieRoll = mode === "strike" ? attackDie : spellDie;

      onLogStandaloneEvent?.({
        id: crypto.randomUUID(),
        timestamp: Date.now(),
        kind: mode === "strike" ? "weapon_strike" : "spell_attack",
        actorCharacterKey: activeCharacter?.characterKey ?? actorId ?? "freehand",
        actorName,
        actionName: label,
        targetName: target?.name ?? selectedTarget?.name ?? "Target",
        targetTokenId: target?.linkedTokenId ?? selectedTarget?.id,
        degree: "success",
        damage: totalDmg > 0 ? totalDmg : undefined,
        damageType: totalDmg > 0 ? primaryType : undefined,
        notes: Number.isFinite(totalRoll)
          ? `Roll total ${totalRoll}${dieRoll ? ` (d20: ${dieRoll})` : ""}`
          : undefined,
        isHighlight: totalDmg > 0,
      });
      onUpdateTurnEconomy((prev) => ({
        ...prev,
        actionsUsed: spendActionPips(prev.actionsUsed, mode === "strike" ? 1 : 2),
        attacksThisTurn: prev.attacksThisTurn + 1,
      }));
      setSentNotice(`Logged: ${label}`);
      return;
    }

    // Standalone Save Spell or Area -> broadcast to local GM Saves queue + cast flash
    if (activeTargets.length === 0) {
      setErrorNotice(
        mode === "area"
          ? "Draw the area on the map or add at least one target."
          : "Pick at least one target first."
      );
      return;
    }
    const label =
      mode === "area"
        ? areaName.trim() || "Area Effect"
        : spellName.trim() || "Spell";
    const chosenSave = mode === "area" ? saveType : spellSaveType;
    const chosenDc = Number(mode === "area" ? saveDc : spellSaveDc) || 20;

    const payload: SaveRequestPayload = {
      id: crypto.randomUUID(),
      timestamp: Date.now(),
      casterPlayerId: playerId,
      casterCharacterKey: activeCharacter?.characterKey ?? actorId ?? "freehand",
      casterName: actorName,
      spellName: label,
      saveType: mapSaveTypeToTitle(chosenSave),
      saveDc: chosenDc,
      damageType: primaryType,
      rolledDamage: totalDmg > 0 ? totalDmg : undefined,
      spatialSummary: {
        shape: mode === "area" ? areaShape : "burst",
        sizeFt: mode === "area" ? areaSizeFt : 5,
        originGrid: { x: 0, y: 0 },
        includeCaster,
        affectedSquaresCount: mode === "area" ? capturedSquares.length : activeTargets.length,
        caughtTargetNames: activeTargets.map(
          (id) => combatantById.get(id)?.name ?? id
        ),
        summaryText:
          mode === "area"
            ? capturedSummaryText || `${areaSizeFt} ft ${areaShape} (${label})`
            : `${label} targeting ${activeTargets.length} creature(s)`,
      },
      targets: activeTargets.map((id) => {
        const c = combatantById.get(id);
        return {
          tokenId: c?.linkedTokenId ?? id,
          tokenName: c?.name ?? id,
        };
      }),
    };
    await broadcastSaveRequested(payload);
    if (mode === "area" && capturedSquares.length > 0) {
      await broadcastCastFlash({
        id: crypto.randomUUID(),
        squares: capturedSquares,
        color: getAoeColor(primaryType),
        durationMs: 1800,
        spellName: label,
      });
    }
    onUpdateTurnEconomy((prev) => ({
      ...prev,
      actionsUsed: spendActionPips(prev.actionsUsed, 2),
    }));
    setSentNotice(
      `Sent ${label} (${activeTargets.length} target${activeTargets.length === 1 ? "" : "s"}) to GM Saves`
    );
  };

  const addableAreaCombatants = combatants.filter(
    (c) => !areaTargetIds.includes(c.id) && c.id !== actorId
  );
  const addableSpellCombatants = combatants.filter(
    (c) => !spellTargetIds.includes(c.id)
  );

  const mapHintText =
    turnEconomy.attacksThisTurn === 0
      ? "1st attack (no MAP)"
      : turnEconomy.attacksThisTurn === 1
      ? "2nd attack (-5 / -4 agile)"
      : "3rd+ attack (-10 / -8 agile)";

  const areaHelperText =
    areaShape === "freehand"
      ? "Click and drag across the grid to draw any custom area."
      : areaShape === "burst"
      ? "Click to place at Size, or click-drag outward from center to size visually."
      : "Originates from your token per PF2e rules. Aim & click (or drag) on the map.";

  const renderDamageEditor = (
    rows: QuickDamageDraft[],
    setter: React.Dispatch<React.SetStateAction<QuickDamageDraft[]>>,
    defaultExtraType: string
  ) => (
    <div className="stack-xs">
      <div className="btn-row-spread">
        <span className="field-label">Damage</span>
        <button
          type="button"
          className="btn btn-ghost btn-xs"
          onClick={() =>
            setter((prev) => [...prev, makeDamageRow("", defaultExtraType)])
          }
        >
          <Plus size={11} /> Damage type
        </button>
      </div>
      {rows.map((row) => (
        <div key={row.id} className="qa-damage-row">
          <input
            type="number"
            min={0}
            className="input input-xs"
            placeholder="Amt"
            value={row.amount}
            onChange={(e) =>
              updateDamageRow(setter, row.id, { amount: e.target.value })
            }
          />
          <select
            className="select input-xs"
            value={row.type}
            onChange={(e) =>
              updateDamageRow(setter, row.id, { type: e.target.value })
            }
          >
            {QUICK_DAMAGE_TYPES.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>
          {rows.length > 1 ? (
            <button
              type="button"
              className="btn-icon"
              aria-label="Remove damage row"
              onClick={() => removeDamageRow(setter, row.id)}
            >
              <X size={12} />
            </button>
          ) : (
            <span />
          )}
        </div>
      ))}
    </div>
  );

  return (
    <div className="panel-stack">
      {/* Compact Turn Economy Strip (3 Action Diamonds + Reaction + End Turn) */}
      <section className="card" style={{ padding: "8px 10px", gap: 6 }}>
        <div className="btn-row-spread">
          <div className="btn-row" style={{ gap: 4 }}>
            {([0, 1, 2] as const).map((idx) => {
              const used = turnEconomy.actionsUsed[idx];
              return (
                <button
                  key={idx}
                  type="button"
                  className={`btn btn-xs ${used ? "btn-ghost" : "btn-primary"}`}
                  style={{ minWidth: 26, padding: "3px 6px" }}
                  onClick={() =>
                    onUpdateTurnEconomy((prev) => ({
                      ...prev,
                      actionsUsed: toggleActionPip(prev.actionsUsed, idx),
                    }))
                  }
                  title={`Action ${idx + 1}: ${used ? "Spent" : "Available"} (click to toggle)`}
                  aria-pressed={!used}
                >
                  ◆
                </button>
              );
            })}
            <button
              type="button"
              className={`btn btn-xs ${
                turnEconomy.reactionUsed ? "btn-ghost" : "btn-secondary"
              }`}
              style={{ minWidth: 26, padding: "3px 6px" }}
              onClick={() =>
                onUpdateTurnEconomy((prev) => ({
                  ...prev,
                  reactionUsed: !prev.reactionUsed,
                }))
              }
              title={`Reaction: ${turnEconomy.reactionUsed ? "Spent" : "Available"}`}
              aria-pressed={!turnEconomy.reactionUsed}
            >
              ↺
            </button>
          </div>

          <button
            type="button"
            className="btn btn-secondary btn-xs"
            disabled={endTurnDisabled}
            title={endTurnDisabled ? endTurnDisabledReason : "End turn & reset actions"}
            onClick={() => {
              onUpdateTurnEconomy(() => createFreshTurnEconomy());
              onEndTurn?.();
            }}
          >
            <RotateCcw size={11} /> End Turn
          </button>
        </div>
      </section>

      {/* Freehand Strike | Spell | Area Segmented Toggle */}
      <div
        className="qa-segmented qa-segmented-3"
        role="tablist"
        aria-label="Action type"
      >
        <button
          type="button"
          role="tab"
          aria-selected={mode === "strike"}
          className={`qa-seg-btn ${mode === "strike" ? "qa-seg-btn-active" : ""}`}
          onClick={() => {
            setMode("strike");
            setErrorNotice(null);
          }}
        >
          <Swords size={13} /> Strike
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={mode === "spell"}
          className={`qa-seg-btn ${mode === "spell" ? "qa-seg-btn-active" : ""}`}
          onClick={() => {
            setMode("spell");
            setErrorNotice(null);
          }}
        >
          <Sparkles size={13} /> Spell
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={mode === "area"}
          className={`qa-seg-btn ${mode === "area" ? "qa-seg-btn-active" : ""}`}
          onClick={() => {
            setMode("area");
            setErrorNotice(null);
          }}
        >
          <Flame size={13} /> Area
        </button>
      </div>

      {/* Main Freehand Action Card */}
      <section className="card">
        {mode === "strike" && (
          <div className="stack-sm">
            {quickWeapons.length > 0 && (
              <div className="field-row">
                <label className="field-label" htmlFor="qa-weapon-fill">
                  Quick-fill from Sheet (optional)
                </label>
                <select
                  id="qa-weapon-fill"
                  className="select input-xs"
                  value=""
                  onChange={(e) => handleQuickFillWeapon(e.target.value)}
                >
                  <option value="">-- Pick a weapon to prefill --</option>
                  {quickWeapons.map((w) => (
                    <option key={w.id} value={w.id}>
                      {w.name} (+{w.attackBonus} · {w.damageDie})
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div className="field-row">
              <div className="btn-row-spread">
                <label className="field-label" htmlFor="qa-strike-target">
                  Target (click any token on map)
                </label>
                <span className="row-sub">{mapHintText}</span>
              </div>
              <select
                id="qa-strike-target"
                className="select"
                value={strikeTargetId}
                onChange={(e) => setStrikeTargetId(e.target.value)}
              >
                <option value="">-- Click token on map or pick here --</option>
                {combatants.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                    {c.kind === "pc" ? " (Ally)" : ""}
                    {c.isDefeated ? " (Down)" : ""}
                  </option>
                ))}
              </select>
            </div>

            <div className="field-row">
              <label className="field-label" htmlFor="qa-strike-name">
                Attack name (optional)
              </label>
              <input
                id="qa-strike-name"
                type="text"
                className="input"
                placeholder="e.g. Longsword, Fist, Shortbow"
                value={strikeName}
                onChange={(e) => setStrikeName(e.target.value)}
              />
            </div>

            <div className="two-col">
              <div className="field-row">
                <label className="field-label" htmlFor="qa-attack-die">
                  d20 die roll
                </label>
                <input
                  id="qa-attack-die"
                  type="number"
                  min={1}
                  max={20}
                  className="input"
                  placeholder="1-20"
                  value={attackDie}
                  onChange={(e) => setAttackDie(e.target.value)}
                />
              </div>
              <div className="field-row">
                <label className="field-label" htmlFor="qa-attack-total">
                  Attack total
                </label>
                <input
                  id="qa-attack-total"
                  type="number"
                  className="input"
                  placeholder="e.g. 26"
                  value={attackTotal}
                  onChange={(e) => setAttackTotal(e.target.value)}
                />
              </div>
            </div>

            {renderDamageEditor(strikeDamageRows, setStrikeDamageRows, "fire")}
          </div>
        )}

        {mode === "spell" && (
          <div className="stack-sm">
            {quickSpells.length > 0 && (
              <div className="field-row">
                <label className="field-label" htmlFor="qa-single-spell-fill">
                  Quick-fill from Sheet (optional)
                </label>
                <select
                  id="qa-single-spell-fill"
                  className="select input-xs"
                  value=""
                  onChange={(e) => handleQuickFillSpellInto("spell", e.target.value)}
                >
                  <option value="">-- Prefill a spell (or type freely below) --</option>
                  {quickSpells.map((s) => (
                    <option key={s.name} value={s.name}>
                      {s.name} (DC {s.dc})
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div className="field-row">
              <label className="field-label" htmlFor="qa-spell-name">
                Spell name
              </label>
              <input
                id="qa-spell-name"
                type="text"
                className="input"
                placeholder="e.g. Electric Arc, Telekinetic Projectile, Slow"
                value={spellName}
                onChange={(e) => setSpellName(e.target.value)}
              />
            </div>

            <div className="qa-segmented" role="group" aria-label="Spell resolution">
              <button
                type="button"
                className={`qa-seg-btn ${
                  spellResolution === "save" ? "qa-seg-btn-active" : ""
                }`}
                onClick={() => setSpellResolution("save")}
              >
                Save DC
              </button>
              <button
                type="button"
                className={`qa-seg-btn ${
                  spellResolution === "attack" ? "qa-seg-btn-active" : ""
                }`}
                onClick={() => setSpellResolution("attack")}
              >
                Spell Attack
              </button>
            </div>

            {/* Target chips (click any token on map OR add multiple targets like Electric Arc!) */}
            <div className="stack-xs">
              <div className="btn-row-spread">
                <span className="field-label">
                  Targets ({spellTargetIds.length}) · click token on map
                </span>
                {spellTargetIds.length > 0 && (
                  <button
                    type="button"
                    className="btn btn-ghost btn-xs"
                    onClick={() => setSpellTargetIds([])}
                  >
                    Clear
                  </button>
                )}
              </div>
              <div className="qa-chip-wrap">
                {spellTargetIds.length === 0 ? (
                  <span className="row-sub">
                    Click any token on the map or pick below.
                  </span>
                ) : (
                  spellTargetIds.map((id) => {
                    const label = combatantById.get(id)?.name ?? id;
                    return (
                      <span key={id} className="qa-target-chip">
                        <span>{label}</span>
                        <button
                          type="button"
                          aria-label={`Remove ${label}`}
                          onClick={() =>
                            setSpellTargetIds((prev) =>
                              prev.filter((tid) => tid !== id)
                            )
                          }
                        >
                          <X size={11} />
                        </button>
                      </span>
                    );
                  })
                )}
              </div>
              {addableSpellCombatants.length > 0 && (
                <select
                  className="select input-xs"
                  value={spellAddTargetDraft}
                  onChange={(e) => {
                    const val = e.target.value;
                    if (!val) return;
                    setSpellTargetIds((prev) =>
                      prev.includes(val) ? prev : [...prev, val]
                    );
                    setSpellAddTargetDraft("");
                  }}
                >
                  <option value="">+ Add target (monster / NPC / ally)...</option>
                  {addableSpellCombatants.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                      {c.kind === "pc" ? " (Ally)" : ""}
                    </option>
                  ))}
                </select>
              )}
            </div>

            {spellResolution === "save" ? (
              <>
                <div className="two-col">
                  <div className="field-row">
                    <label className="field-label" htmlFor="qa-spell-save-type">
                      Save
                    </label>
                    <select
                      id="qa-spell-save-type"
                      className="select"
                      value={spellSaveType}
                      onChange={(e) =>
                        setSpellSaveType(
                          e.target.value as "reflex" | "fortitude" | "will"
                        )
                      }
                    >
                      {SAVE_OPTIONS.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.label}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="field-row">
                    <label className="field-label" htmlFor="qa-spell-save-dc">
                      DC
                    </label>
                    <input
                      id="qa-spell-save-dc"
                      type="number"
                      min={1}
                      max={60}
                      className="input"
                      value={spellSaveDc}
                      onChange={(e) => setSpellSaveDc(e.target.value)}
                    />
                  </div>
                </div>
                <label className="checkbox-row">
                  <input
                    type="checkbox"
                    checked={spellBasicSave}
                    onChange={(e) => setSpellBasicSave(e.target.checked)}
                  />
                  <span>Basic save</span>
                </label>
              </>
            ) : (
              <div className="two-col">
                <div className="field-row">
                  <label className="field-label" htmlFor="qa-spell-die">
                    d20 die roll
                  </label>
                  <input
                    id="qa-spell-die"
                    type="number"
                    min={1}
                    max={20}
                    className="input"
                    placeholder="1-20"
                    value={spellDie}
                    onChange={(e) => setSpellDie(e.target.value)}
                  />
                </div>
                <div className="field-row">
                  <label className="field-label" htmlFor="qa-spell-total">
                    Spell attack total
                  </label>
                  <input
                    id="qa-spell-total"
                    type="number"
                    className="input"
                    placeholder="e.g. 25"
                    value={spellTotal}
                    onChange={(e) => setSpellTotal(e.target.value)}
                  />
                </div>
              </div>
            )}

            {renderDamageEditor(spellDamageRows, setSpellDamageRows, "force")}
          </div>
        )}

        {mode === "area" && (
          <div className="stack-sm">
            {quickSpells.length > 0 && (
              <div className="field-row">
                <label className="field-label" htmlFor="qa-spell-fill">
                  Quick-fill from Sheet (optional)
                </label>
                <select
                  id="qa-spell-fill"
                  className="select input-xs"
                  value=""
                  onChange={(e) => handleQuickFillSpellInto("area", e.target.value)}
                >
                  <option value="">-- Prefill a spell (or draw freely below) --</option>
                  {quickSpells.map((s) => (
                    <option key={s.name} value={s.name}>
                      {s.name} (DC {s.dc})
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div className="field-row">
              <label className="field-label" htmlFor="qa-area-name">
                Name (optional)
              </label>
              <input
                id="qa-area-name"
                type="text"
                className="input"
                placeholder="e.g. Fireball, Qi Blast, Breath Weapon"
                value={areaName}
                onChange={(e) => setAreaName(e.target.value)}
              />
            </div>

            <div className="field-row">
              <span className="field-label">Shape</span>
              <div className="qa-shape-grid qa-shape-grid-5">
                {SHAPE_OPTIONS.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    className={`qa-shape-btn ${
                      areaShape === opt.id ? "qa-shape-btn-active" : ""
                    }`}
                    onClick={() => setAreaShape(opt.id)}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
              <span className="row-sub">{areaHelperText}</span>
            </div>

            <div
              className={areaShape === "freehand" ? "stack-xs" : "two-col"}
              style={{ alignItems: "end" }}
            >
              {areaShape !== "freehand" && (
                <div className="field-row">
                  <label className="field-label" htmlFor="qa-area-size">
                    Size (ft)
                  </label>
                  <input
                    id="qa-area-size"
                    type="number"
                    min={5}
                    max={120}
                    step={5}
                    className="input"
                    value={areaSizeFt}
                    onChange={(e) =>
                      setAreaSizeFt(
                        Math.max(5, Math.min(120, Number(e.target.value) || 20))
                      )
                    }
                  />
                </div>
              )}
              <button
                type="button"
                className={`btn btn-sm ${
                  isAoeToolActive ? "btn-accent" : "btn-secondary"
                }`}
                disabled={!isObrAvailable}
                onClick={() => void handlePlaceOnMap()}
                title={
                  isObrAvailable
                    ? "Click or drag on the Owlbear map to draw the area and grab targets"
                    : "Available inside Owlbear Rodeo"
                }
              >
                <Crosshair size={13} />
                {isAoeToolActive
                  ? "Cancel drawing (Esc)"
                  : areaShape === "freehand"
                  ? "Draw area on map"
                  : "Place / Draw on map"}
              </button>
            </div>

            {areaShape === "emanation" && (
              <label className="checkbox-row">
                <input
                  type="checkbox"
                  checked={includeCaster}
                  onChange={(e) => setIncludeCaster(e.target.checked)}
                />
                <span>Include caster square</span>
              </label>
            )}

            {renderDamageEditor(areaDamageRows, setAreaDamageRows, "force")}

            <div className="two-col">
              <div className="field-row">
                <label className="field-label" htmlFor="qa-save-type">
                  Save
                </label>
                <select
                  id="qa-save-type"
                  className="select"
                  value={saveType}
                  onChange={(e) =>
                    setSaveType(
                      e.target.value as "reflex" | "fortitude" | "will"
                    )
                  }
                >
                  {SAVE_OPTIONS.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.label}
                    </option>
                  ))}
                </select>
              </div>
              <div className="field-row">
                <label className="field-label" htmlFor="qa-save-dc">
                  DC
                </label>
                <input
                  id="qa-save-dc"
                  type="number"
                  min={1}
                  max={60}
                  className="input"
                  value={saveDc}
                  onChange={(e) => setSaveDc(e.target.value)}
                />
              </div>
            </div>

            <label className="checkbox-row">
              <input
                type="checkbox"
                checked={basicSave}
                onChange={(e) => setBasicSave(e.target.checked)}
              />
              <span>Basic save (half on success, double on crit fail)</span>
            </label>

            {/* In the Area Target Chips + Manual +Add */}
            <div className="stack-xs">
              <div className="btn-row-spread">
                <span className="field-label">
                  In the area ({areaTargetIds.length})
                </span>
                {areaTargetIds.length > 0 && (
                  <button
                    type="button"
                    className="btn btn-ghost btn-xs"
                    onClick={() => {
                      setAreaTargetIds([]);
                      setAlsoInAreaAllies([]);
                      setCapturedSquares([]);
                    }}
                  >
                    Clear
                  </button>
                )}
              </div>

              <div className="qa-chip-wrap">
                {areaTargetIds.length === 0 ? (
                  <span className="row-sub">
                    Click <strong>Place / Draw on map</strong> or add targets below.
                  </span>
                ) : (
                  areaTargetIds.map((id) => {
                    const label = combatantById.get(id)?.name ?? id;
                    return (
                      <span key={id} className="qa-target-chip">
                        <span>{label}</span>
                        <button
                          type="button"
                          aria-label={`Remove ${label}`}
                          onClick={() =>
                            setAreaTargetIds((prev) =>
                              prev.filter((tid) => tid !== id)
                            )
                          }
                        >
                          <X size={11} />
                        </button>
                      </span>
                    );
                  })
                )}
              </div>

              {alsoInAreaAllies.length > 0 && (
                <div className="qa-ally-note">
                  <span>
                    Also in the area:{" "}
                    {alsoInAreaAllies.map((a) => a.name).join(", ")}
                  </span>
                  {alsoInAreaAllies.map((ally) => (
                    <button
                      key={ally.id}
                      type="button"
                      className="btn btn-ghost btn-xs"
                      onClick={() => {
                        setAreaTargetIds((prev) =>
                          prev.includes(ally.id) ? prev : [...prev, ally.id]
                        );
                        setAlsoInAreaAllies((prev) =>
                          prev.filter((a) => a.id !== ally.id)
                        );
                      }}
                    >
                      + Include {ally.name}
                    </button>
                  ))}
                </div>
              )}

              {addableAreaCombatants.length > 0 && (
                <div className="inline-add-row">
                  <select
                    className="select input-xs"
                    value={addTargetDraft}
                    onChange={(e) => {
                      const val = e.target.value;
                      if (!val) return;
                      setAreaTargetIds((prev) =>
                        prev.includes(val) ? prev : [...prev, val]
                      );
                      setAlsoInAreaAllies((prev) =>
                        prev.filter((a) => a.id !== val)
                      );
                      setAddTargetDraft("");
                    }}
                  >
                    <option value="">+ Add target manually...</option>
                    {addableAreaCombatants.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                        {c.kind === "pc" ? " (Ally)" : ""}
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>
          </div>
        )}

        {/* Primary Submit Button */}
        <button
          type="button"
          className="btn btn-primary qa-submit-btn"
          disabled={sending}
          onClick={() => void handleSubmit()}
        >
          <Send size={14} />
          {sending
            ? "Sending..."
            : isHubMode
            ? "Send to Hub"
            : mode === "strike" || (mode === "spell" && spellResolution === "attack")
            ? mode === "strike"
              ? "Log Strike"
              : "Log Spell Attack"
            : "Send to GM Saves"}
        </button>

        {sentNotice && (
          <div className="qa-sent-strip" role="status">
            <span className="btn-row">
              <CheckCircle2 size={13} /> {sentNotice}
            </span>
            <button
              type="button"
              className="btn btn-ghost btn-xs"
              onClick={() => setSentNotice(null)}
            >
              OK
            </button>
          </div>
        )}

        {errorNotice && (
          <div className="alert alert-error stack-xs" role="alert">
            <span>{errorNotice}</span>
            {isHubMode && (
              <button
                type="button"
                className="btn btn-secondary btn-xs"
                style={{ alignSelf: "flex-start" }}
                onClick={() => void handleSubmit()}
              >
                Send again
              </button>
            )}
          </div>
        )}
      </section>

      {onSwitchToFullPanel && (
        <button
          type="button"
          className="qa-mode-link"
          onClick={onSwitchToFullPanel}
        >
          <SlidersHorizontal
            size={11}
            style={{ verticalAlign: "middle", marginRight: 4 }}
          />
          {isGm
            ? "Open full PF2e sheet & monster actions"
            : "Open full PF2e sheet actions (tactical, shield block, spellbook)"}
        </button>
      )}
    </div>
  );
}

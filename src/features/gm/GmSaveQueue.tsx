import { useState } from "react";
import { ShieldAlert, Check, Trash2, Undo2, Sparkles } from "lucide-react";
import { DEGREE_META } from "../../core/constants";
import type {
  ActiveBattleState,
  BattleCombatant,
  DegreeOfSuccess,
  MonsterTemplate,
  PersistentDamageSpec,
  SaveRequestPayload,
  SaveTargetOutcome,
} from "../../core/types";
import { lookupSpellMetadata } from "../pathbuilder/spellDict";
import { calculateIwrDamage } from "../battle/damageAutomation";
import { HpMathBar } from "../combat/HpMathBar";

interface GmSaveQueueProps {
  pendingSaves: SaveRequestPayload[];
  activeBattle?: ActiveBattleState | null;
  monsterTemplates?: MonsterTemplate[];
  onResolveSave: (request: SaveRequestPayload, outcomes: SaveTargetOutcome[]) => void;
  onDismissSave: (requestId: string) => void;
  onApplyOutcomeToBattle?: (params: {
    tokenId?: string;
    targetName?: string;
    damage?: number;
    conditions?: string[];
  }) => void;
  canUndo?: boolean;
  undoLabel?: string;
  onUndo?: () => void;
}

const SAVE_DEGREES: DegreeOfSuccess[] = ["crit_success", "success", "fail", "crit_fail"];

interface DraftTargetState {
  degree?: DegreeOfSuccess;
  damage: string;
  rawDamage?: number;
  iwrNote?: string;
  condition: string;
  persistentDamage?: PersistentDamageSpec[];
}

function defaultBasicSaveDamage(
  baseDamage: number | undefined,
  degree: DegreeOfSuccess,
  isBasicSave: boolean
): number | undefined {
  if (baseDamage === undefined) return undefined;
  if (!isBasicSave) {
    return degree === "fail" || degree === "crit_fail" ? baseDamage : 0;
  }
  switch (degree) {
    case "crit_success":
      return 0;
    case "success":
      return Math.floor(baseDamage / 2);
    case "fail":
      return baseDamage;
    case "crit_fail":
      return baseDamage * 2;
  }
}

function findBattleCombatantForTarget(
  battle: ActiveBattleState | null | undefined,
  tokenId: string,
  tokenName: string
): BattleCombatant | undefined {
  if (!battle) return undefined;
  const byToken = battle.combatants.find((c) => c.linkedTokenId === tokenId);
  if (byToken) return byToken;
  const lower = tokenName.trim().toLowerCase();
  return battle.combatants.find((c) => c.name.trim().toLowerCase() === lower);
}

function formatIwrHint(tpl?: MonsterTemplate): string | null {
  if (!tpl) return null;
  const parts: string[] = [];
  if (tpl.immunities?.length) parts.push(`Imm: ${tpl.immunities.join(", ")}`);
  if (tpl.weaknesses?.length) parts.push(`Weak: ${tpl.weaknesses.join(", ")}`);
  if (tpl.resistances?.length) parts.push(`Res: ${tpl.resistances.join(", ")}`);
  return parts.length > 0 ? parts.join(" · ") : null;
}

export function GmSaveQueue({
  pendingSaves,
  activeBattle = null,
  monsterTemplates = [],
  onResolveSave,
  onDismissSave,
  canUndo = false,
  undoLabel,
  onUndo,
}: GmSaveQueueProps) {
  const [drafts, setDrafts] = useState<Record<string, Record<string, DraftTargetState>>>(
    {}
  );

  const tplById = new Map(monsterTemplates.map((t) => [t.id, t]));
  const autoApplyActive =
    activeBattle?.status === "active" &&
    activeBattle.visibility.autoApplyCombatOutcomes !== false;

  const getDraft = (
    requestId: string,
    tokenId: string,
    baseDamage?: number
  ): DraftTargetState => {
    return (
      drafts[requestId]?.[tokenId] ?? {
        degree: undefined,
        damage: baseDamage !== undefined ? String(baseDamage) : "",
        condition: "",
      }
    );
  };

  const updateDraft = (
    requestId: string,
    tokenId: string,
    patch: Partial<DraftTargetState>,
    baseDamage?: number
  ) => {
    setDrafts((prev) => {
      const reqDraft = prev[requestId] ?? {};
      const current = reqDraft[tokenId] ?? {
        degree: undefined,
        damage: baseDamage !== undefined ? String(baseDamage) : "",
        condition: "",
      };
      return {
        ...prev,
        [requestId]: {
          ...reqDraft,
          [tokenId]: { ...current, ...patch },
        },
      };
    });
  };

  const handlePickDegree = (
    req: SaveRequestPayload,
    target: { tokenId: string; tokenName: string },
    deg: DegreeOfSuccess,
    template?: MonsterTemplate
  ) => {
    const spellMeta = lookupSpellMetadata(req.spellName);
    const isBasic = spellMeta?.isBasicSave !== false;
    const scaledRaw = defaultBasicSaveDamage(req.rolledDamage, deg, isBasic);

    let damageStr = "";
    let iwrNote: string | undefined;
    if (scaledRaw !== undefined) {
      const iwr = calculateIwrDamage({
        rawDamage: scaledRaw,
        damageType: req.damageType ?? spellMeta?.damageType,
        traits: [...(spellMeta?.traits ?? []), "area"],
        immunities: template?.immunities,
        resistances: template?.resistances,
        weaknesses: template?.weaknesses,
      });
      damageStr = String(iwr.finalDamage);
      iwrNote = iwr.breakdown;
    }

    const autoConds = spellMeta?.conditionsByDegree?.[deg] ?? [];
    const autoPersistent = spellMeta?.persistentDamageByDegree?.[deg] ?? [];
    const persistentLabels = autoPersistent.map(
      (p) => `${p.formula} ${p.damageType} persistent`
    );
    const conditionText = autoConds.join(", ");

    updateDraft(
      req.id,
      target.tokenId,
      {
        degree: deg,
        damage: damageStr,
        rawDamage: scaledRaw,
        iwrNote:
          iwrNote ||
          (persistentLabels.length > 0
            ? `Auto-adds ${persistentLabels.join(", ")}`
            : undefined),
        condition: conditionText,
        persistentDamage: autoPersistent.length > 0 ? autoPersistent : undefined,
      },
      req.rolledDamage
    );
  };

  const handleFinalize = (req: SaveRequestPayload) => {
    const outcomes: SaveTargetOutcome[] = req.targets.map((target) => {
      const d = getDraft(req.id, target.tokenId, req.rolledDamage);
      const parsedDmg = d.damage.trim() ? Number(d.damage) : undefined;
      return {
        tokenId: target.tokenId,
        tokenName: target.tokenName,
        degree: d.degree ?? "fail",
        damage:
          parsedDmg !== undefined && !Number.isNaN(parsedDmg) ? parsedDmg : undefined,
        rawDamage: d.rawDamage,
        iwrNote: d.iwrNote,
        condition: d.condition.trim() || undefined,
        persistentDamage: d.persistentDamage,
      };
    });
    onResolveSave(req, outcomes);
    setDrafts((prev) => {
      const next = { ...prev };
      delete next[req.id];
      return next;
    });
  };

  if (pendingSaves.length === 0) {
    return (
      <div className="panel-stack">
        {canUndo && onUndo && (
          <div className="card-header">
            <span className="row-sub">Pending Saves Queue</span>
            <button
              type="button"
              className="btn btn-secondary btn-xs"
              onClick={onUndo}
              title={undoLabel ? `Undo: ${undoLabel} (Ctrl+Z)` : "Undo last action (Ctrl+Z)"}
            >
              <Undo2 size={11} /> Undo
            </button>
          </div>
        )}
        <div className="empty-state">
          <ShieldAlert size={20} style={{ marginBottom: 6, opacity: 0.7 }} />
          <div>No pending save requests.</div>
          <div className="row-sub" style={{ marginTop: 4 }}>
            When a player casts an AoE spell on the map, caught tokens appear here with
            automatic IWR damage &amp; spell conditions.
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="panel-stack">
      {canUndo && onUndo && (
        <div className="card-header">
          <span className="row-sub">
            {pendingSaves.length} pending save{pendingSaves.length === 1 ? "" : "s"}
          </span>
          <button
            type="button"
            className="btn btn-secondary btn-xs"
            onClick={onUndo}
            title={undoLabel ? `Undo: ${undoLabel} (Ctrl+Z)` : "Undo last action (Ctrl+Z)"}
          >
            <Undo2 size={11} /> Undo
          </button>
        </div>
      )}
      {pendingSaves.map((req) => {
        const allPicked =
          req.targets.length === 0 ||
          req.targets.every((t) => Boolean(drafts[req.id]?.[t.tokenId]?.degree));

        return (
          <section key={req.id} className="card card-highlight">
            <div className="card-header">
              <div>
                <h3 className="card-title">
                  {req.spellName}
                  {req.spellRank !== undefined ? ` (R${req.spellRank})` : ""}
                </h3>
                <div className="row-sub">
                  by {req.casterName} · {req.saveType}
                  {req.saveDc ? ` DC ${req.saveDc}` : ""}
                  {req.rolledDamage !== undefined
                    ? ` · ${req.rolledDamage} ${req.damageType ?? ""}`
                    : ""}
                </div>
              </div>
              <button
                type="button"
                className="btn-icon"
                onClick={() => onDismissSave(req.id)}
                title="Dismiss request"
              >
                <Trash2 size={13} />
              </button>
            </div>

            <p className="spatial-caption">{req.spatialSummary.summaryText}</p>

            {req.targets.length === 0 ? (
              <p className="row-sub">No CHARACTER tokens were inside this AoE.</p>
            ) : (
              <div className="save-target-list">
                {req.targets.map((target) => {
                  const state = getDraft(req.id, target.tokenId, req.rolledDamage);
                  const combatant = findBattleCombatantForTarget(
                    activeBattle,
                    target.tokenId,
                    target.tokenName
                  );
                  const template = combatant?.monsterTemplateId
                    ? tplById.get(combatant.monsterTemplateId)
                    : undefined;
                  const iwrHint = formatIwrHint(template);

                  return (
                    <div key={target.tokenId} className="save-target-card">
                      <div className="card-header">
                        <div className="row-title">
                          {target.tokenName}
                          {combatant &&
                            combatant.currentHp !== undefined &&
                            combatant.maxHp !== undefined && (
                              <span className="row-sub" style={{ marginLeft: 6 }}>
                                HP {combatant.currentHp}/{combatant.maxHp}
                              </span>
                            )}
                        </div>
                      </div>

                      {iwrHint && (
                        <div className="row-sub" style={{ color: "#fde68a", fontSize: 11 }}>
                          {iwrHint}
                        </div>
                      )}

                      <div className="save-degree-row">
                        {SAVE_DEGREES.map((deg) => (
                          <button
                            key={deg}
                            type="button"
                            className={`save-deg-btn degree-${deg} ${
                              state.degree === deg ? "is-selected" : ""
                            }`}
                            onClick={() =>
                              handlePickDegree(req, target, deg, template)
                            }
                          >
                            {DEGREE_META[deg].saveLabel}
                          </button>
                        ))}
                      </div>

                      {state.iwrNote && (
                        <div className="row-sub" style={{ color: "#86efac", fontSize: 11 }}>
                          <Sparkles size={10} /> {state.iwrNote}
                        </div>
                      )}

                      <div className="stack-xs">
                        <div className="two-col">
                          <input
                            className="input input-xs"
                            type="number"
                            min={0}
                            placeholder="Final damage"
                            value={state.damage}
                            onChange={(e) =>
                              updateDraft(
                                req.id,
                                target.tokenId,
                                { damage: e.target.value, iwrNote: undefined },
                                req.rolledDamage
                              )
                            }
                          />
                          <input
                            className="input input-xs"
                            type="text"
                            placeholder="Condition (auto-filled)"
                            value={state.condition}
                            onChange={(e) =>
                              updateDraft(
                                req.id,
                                target.tokenId,
                                { condition: e.target.value },
                                req.rolledDamage
                              )
                            }
                          />
                        </div>
                        <HpMathBar
                          value={state.damage}
                          onChange={(next) =>
                            updateDraft(
                              req.id,
                              target.tokenId,
                              { damage: next, iwrNote: undefined },
                              req.rolledDamage
                            )
                          }
                          compact
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            <button
              type="button"
              className="btn btn-primary btn-sm"
              disabled={!allPicked}
              onClick={() => handleFinalize(req)}
            >
              <Check size={14} />{" "}
              {autoApplyActive && req.targets.length > 0
                ? "Resolve & Auto-Apply All to Battle"
                : "Log Resolved Saves"}
            </button>
          </section>
        );
      })}
    </div>
  );
}

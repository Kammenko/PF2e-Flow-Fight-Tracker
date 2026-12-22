import { useState } from "react";
import { ShieldAlert, Check, Trash2, Undo2 } from "lucide-react";
import { DEGREE_META } from "../../core/constants";
import type {
  DegreeOfSuccess,
  SaveRequestPayload,
  SaveTargetOutcome,
} from "../../core/types";
import { HpMathBar } from "../combat/HpMathBar";

interface GmSaveQueueProps {
  pendingSaves: SaveRequestPayload[];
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
  condition: string;
}

function defaultDamageForDegree(
  baseDamage: number | undefined,
  degree: DegreeOfSuccess
): string {
  if (baseDamage === undefined) return "";
  switch (degree) {
    case "crit_success":
      return "0";
    case "success":
      return String(Math.floor(baseDamage / 2));
    case "fail":
      return String(baseDamage);
    case "crit_fail":
      return String(baseDamage * 2);
  }
}

export function GmSaveQueue({
  pendingSaves,
  onResolveSave,
  onDismissSave,
  onApplyOutcomeToBattle,
  canUndo = false,
  undoLabel,
  onUndo,
}: GmSaveQueueProps) {
  const [drafts, setDrafts] = useState<Record<string, Record<string, DraftTargetState>>>(
    {}
  );
  const [appliedTargets, setAppliedTargets] = useState<Record<string, boolean>>({});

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
        condition: d.condition.trim() || undefined,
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
            When a player casts an AoE spell on the map, caught tokens appear here for IRL
            GM save resolution.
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
                  return (
                    <div key={target.tokenId} className="save-target-card">
                      <div className="card-header">
                        <div className="row-title">{target.tokenName}</div>
                        {onApplyOutcomeToBattle &&
                          (state.damage.trim() || state.condition.trim()) && (() => {
                            const applyKey = `${req.id}:${target.tokenId}`;
                            const isApplied = Boolean(appliedTargets[applyKey]);
                            const parsedDmg = state.damage.trim()
                              ? Number(state.damage)
                              : undefined;
                            const safeDmg =
                              parsedDmg !== undefined && Number.isFinite(parsedDmg)
                                ? parsedDmg
                                : undefined;
                            const conds = state.condition
                              .split(",")
                              .map((s) => s.trim())
                              .filter(Boolean);
                            return (
                              <button
                                type="button"
                                className={`btn btn-xs ${
                                  isApplied ? "btn-ghost" : "btn-secondary"
                                }`}
                                disabled={isApplied}
                                onClick={() => {
                                  onApplyOutcomeToBattle({
                                    tokenId: target.tokenId,
                                    targetName: target.tokenName,
                                    damage: safeDmg,
                                    conditions: conds.length > 0 ? conds : undefined,
                                  });
                                  setAppliedTargets((prev) => ({
                                    ...prev,
                                    [applyKey]: true,
                                  }));
                                }}
                                title="Apply damage & condition to this target in the Battle Tracker"
                              >
                                {isApplied ? "Applied ✓" : "Apply"}
                              </button>
                            );
                          })()}
                      </div>
                      <div className="save-degree-row">
                        {SAVE_DEGREES.map((deg) => (
                          <button
                            key={deg}
                            type="button"
                            className={`save-deg-btn degree-${deg} ${
                              state.degree === deg ? "is-selected" : ""
                            }`}
                            onClick={() =>
                              updateDraft(
                                req.id,
                                target.tokenId,
                                {
                                  degree: deg,
                                  damage: defaultDamageForDegree(req.rolledDamage, deg),
                                },
                                req.rolledDamage
                              )
                            }
                          >
                            {DEGREE_META[deg].saveLabel}
                          </button>
                        ))}
                      </div>
                      <div className="stack-xs">
                        <div className="two-col">
                          <input
                            className="input input-xs"
                            type="number"
                            min={0}
                            placeholder="Damage taken"
                            value={state.damage}
                            onChange={(e) =>
                              updateDraft(
                                req.id,
                                target.tokenId,
                                { damage: e.target.value },
                                req.rolledDamage
                              )
                            }
                          />
                          <input
                            className="input input-xs"
                            type="text"
                            placeholder="Condition (e.g. Frightened 2)"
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
                              { damage: next },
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
              <Check size={14} /> Log Resolved Saves
            </button>
          </section>
        );
      })}
    </div>
  );
}

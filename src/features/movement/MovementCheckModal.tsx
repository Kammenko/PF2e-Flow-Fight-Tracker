import { useState } from "react";
import { AlertTriangle, CheckCircle2, Feather, Hand, X } from "lucide-react";
import type {
  CharacterSheet,
  DegreeOfSuccess,
} from "../../core/types";
import { DEGREE_META } from "../../core/constants";
import {
  calculateFallOutcome,
  getClimbDistanceFt,
  resolveHighJumpOutcome,
  resolveLongJumpOutcome,
} from "./pf2eMovementEngine";
import type { RequiredMovementCheck } from "./types";

export interface MovementCheckResolution {
  check: RequiredMovementCheck;
  degree: DegreeOfSuccess;
  succeededMove: boolean;
  damageToApply: number;
  conditionsToAdd: string[];
  actionCostSpent: number;
  summary: string;
}

interface MovementCheckModalProps {
  check: RequiredMovementCheck;
  character: CharacterSheet | null;
  onResolve: (resolution: MovementCheckResolution) => void;
  onCancel: () => void;
}

const DEGREES: DegreeOfSuccess[] = [
  "crit_success",
  "success",
  "fail",
  "crit_fail",
];

export function MovementCheckModal({
  check,
  character,
  onResolve,
  onCancel,
}: MovementCheckModalProps) {
  const [longJumpRoll, setLongJumpRoll] = useState<string>(
    String(Math.max(15, check.distanceFt))
  );
  const speeds = character?.speeds ?? { land: 25 };
  const feats = character?.movementFeats;

  const resolveFall = (opts: {
    grabEdgeDegree?: DegreeOfSuccess;
    arrestFallSuccess?: boolean;
  }) => {
    const out = calculateFallOutcome({
      fallDistanceFt: check.distanceFt,
      catFall: feats?.catFall,
      grabEdgeDegree: opts.grabEdgeDegree,
      arrestFallSuccess: opts.arrestFallSuccess,
    });
    onResolve({
      check,
      degree:
        opts.arrestFallSuccess || opts.grabEdgeDegree === "crit_success"
          ? "crit_success"
          : opts.grabEdgeDegree === "success"
          ? "success"
          : "fail",
      succeededMove: true,
      damageToApply: out.damage,
      conditionsToAdd: out.knockedProne ? ["Prone"] : [],
      actionCostSpent: 0,
      summary: out.note,
    });
  };

  const resolveDegree = (degree: DegreeOfSuccess) => {
    if (check.kind === "long_jump") {
      const out = resolveLongJumpOutcome({
        degree,
        checkResult: Number(longJumpRoll) || check.distanceFt,
        landSpeedFt: speeds.land,
        feats,
      });
      const cleared = out.jumpDistanceFt >= check.distanceFt;
      onResolve({
        check,
        degree,
        succeededMove: cleared,
        damageToApply: 0,
        conditionsToAdd: out.landedProne ? ["Prone"] : [],
        actionCostSpent: check.actionCost,
        summary: cleared
          ? out.note
          : `${out.note} Short of ${check.distanceFt} ft gap!`,
      });
      return;
    }

    if (check.kind === "high_jump") {
      const out = resolveHighJumpOutcome({ degree, feats });
      const cleared = out.verticalFt >= check.distanceFt;
      onResolve({
        check,
        degree,
        succeededMove: cleared,
        damageToApply: 0,
        conditionsToAdd: out.landedProne ? ["Prone"] : [],
        actionCostSpent: check.actionCost,
        summary: out.note,
      });
      return;
    }

    if (check.kind === "climb") {
      const out = getClimbDistanceFt({
        landSpeedFt: speeds.land,
        climbSpeedFt: speeds.climb,
        degree,
      });
      const conds: string[] = [];
      if (!speeds.climb && !feats?.combatClimber && !out.fell && out.distanceFt > 0) {
        conds.push("Off-Guard");
      }
      if (out.fell) {
        const fall = calculateFallOutcome({
          fallDistanceFt: Math.max(5, check.distanceFt),
          catFall: feats?.catFall,
        });
        onResolve({
          check,
          degree,
          succeededMove: false,
          damageToApply: fall.damage,
          conditionsToAdd: fall.knockedProne ? ["Prone"] : [],
          actionCostSpent: check.actionCost,
          summary: `${out.note} ${fall.note}`,
        });
        return;
      }
      onResolve({
        check,
        degree,
        succeededMove: out.distanceFt > 0,
        damageToApply: 0,
        conditionsToAdd: conds,
        actionCostSpent: check.actionCost,
        summary: out.note,
      });
      return;
    }

    if (check.kind === "balance") {
      const fell = degree === "crit_fail";
      onResolve({
        check,
        degree,
        succeededMove: degree === "crit_success" || degree === "success",
        damageToApply: 0,
        conditionsToAdd: fell ? ["Prone"] : ["Off-Guard"],
        actionCostSpent: check.actionCost,
        summary:
          degree === "crit_success"
            ? "Balance Crit Success: moved full Speed across narrow/slippery surface (Off-Guard)."
            : degree === "success"
            ? "Balance Success: moved through difficult terrain (Off-Guard)."
            : degree === "fail"
            ? "Balance Fail: lost balance and stopped moving."
            : "Balance Crit Fail: fell Prone!",
      });
      return;
    }

    // Swim
    onResolve({
      check,
      degree,
      succeededMove: degree === "crit_success" || degree === "success",
      damageToApply: 0,
      conditionsToAdd: [],
      actionCostSpent: check.actionCost,
      summary:
        degree === "crit_success"
          ? "Swim Crit Success: moved 10 ft (+5 ft per 20 ft Speed)."
          : degree === "success"
          ? "Swim Success: moved 5 ft (+5 ft per 20 ft Speed)."
          : degree === "fail"
          ? "Swim Fail: made no progress."
          : "Swim Crit Fail: lost 1 round of air & made no progress!",
    });
  };

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={check.title}
    >
      <div className="modal-card" style={{ maxWidth: 420 }}>
        <div className="card-header">
          <h3 className="card-title">
            <AlertTriangle size={14} /> {check.title}
          </h3>
          <button
            type="button"
            className="btn-icon"
            onClick={onCancel}
            aria-label="Cancel movement check"
          >
            <X size={14} />
          </button>
        </div>

        <div className="row-sub" style={{ marginBottom: 10 }}>
          {check.summary}
        </div>

        {check.kind === "fall" ? (
          <div className="stack-xs">
            <button
              type="button"
              className="btn btn-primary btn-xs"
              onClick={() => resolveFall({})}
            >
              Take Fall ({calculateFallOutcome({
                fallDistanceFt: check.distanceFt,
                catFall: feats?.catFall,
              }).damage}{" "}
              Bludgeoning)
            </button>

            {check.canGrabEdge && (
              <div
                style={{
                  borderTop:
                    "1px solid var(--border-subtle, rgba(255,255,255,0.08))",
                  paddingTop: 6,
                }}
              >
                <div className="field-label">
                  <Hand size={11} /> Reaction: Grab an Edge (Reflex DC {check.dc})
                </div>
                <div className="btn-row" style={{ gap: 6 }}>
                  <button
                    type="button"
                    className="btn btn-secondary btn-xs"
                    onClick={() =>
                      resolveFall({ grabEdgeDegree: "crit_success" })
                    }
                  >
                    Crit Pass (-30 ft)
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary btn-xs"
                    onClick={() => resolveFall({ grabEdgeDegree: "success" })}
                  >
                    Pass (-20 ft)
                  </button>
                </div>
              </div>
            )}

            {check.canArrestFall && (
              <div
                style={{
                  borderTop:
                    "1px solid var(--border-subtle, rgba(255,255,255,0.08))",
                  paddingTop: 6,
                }}
              >
                <div className="field-label">
                  <Feather size={11} /> Reaction: Arrest a Fall (Acrobatics DC 15)
                </div>
                <button
                  type="button"
                  className="btn btn-secondary btn-xs"
                  onClick={() => resolveFall({ arrestFallSuccess: true })}
                >
                  <CheckCircle2 size={11} /> Arrest Fall (0 Damage, Land Safely)
                </button>
              </div>
            )}
          </div>
        ) : (
          <div className="stack-xs">
            <div className="pill-badge">
              Roll {check.skillLabel} DC {check.dc} · Cost: {check.actionCost}A
            </div>

            {check.kind === "long_jump" && (
              <div>
                <label className="field-label" htmlFor="long-jump-roll">
                  Total Athletics Roll Result (determines ft cleared)
                </label>
                <input
                  id="long-jump-roll"
                  type="number"
                  min={1}
                  max={60}
                  className="input input-xs"
                  value={longJumpRoll}
                  onChange={(e) => setLongJumpRoll(e.target.value)}
                />
              </div>
            )}

            <div className="degree-grid">
              {DEGREES.map((d) => (
                <button
                  key={d}
                  type="button"
                  className="btn btn-secondary btn-xs"
                  style={{ borderColor: DEGREE_META[d].color }}
                  onClick={() => resolveDegree(d)}
                >
                  {DEGREE_META[d].label}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

import { useState } from "react";
import { Coffee, X, Shield, Heart, Sparkles } from "lucide-react";
import type { CharacterSheet, SessionResources } from "../../core/types";
import { applyTenMinuteRest } from "./restUtils";

interface TenMinRestModalProps {
  character: CharacterSheet;
  resources: SessionResources;
  onApply: (
    nextSheet: CharacterSheet,
    nextResources: SessionResources,
    summary: string
  ) => void;
  onClose: () => void;
}

export function TenMinRestModal({
  character,
  resources,
  onApply,
  onClose,
}: TenMinRestModalProps) {
  const canRefocus =
    character.focusPointsMax > 0 && resources.expendedFocusPoints > 0;
  const shieldDamaged = Boolean(
    character.shield && character.shield.currentHp < character.shield.maxHp
  );

  const [refocus, setRefocus] = useState<boolean>(canRefocus);
  const [clearCombatState, setClearCombatState] = useState<boolean>(true);
  const [healInput, setHealInput] = useState<string>("");
  const [clearWounded, setClearWounded] = useState<boolean>(
    (character.wounded ?? 0) > 0
  );
  const [repairInput, setRepairInput] = useState<string>(
    shieldDamaged && character.shield
      ? String(character.shield.maxHp - character.shield.currentHp)
      : ""
  );

  const rollQuick2d8 = (bonus = 0) => {
    const r =
      Math.floor(Math.random() * 8) + 1 + Math.floor(Math.random() * 8) + 1 + bonus;
    setHealInput(String(r));
  };

  const handleConfirm = () => {
    const res = applyTenMinuteRest({
      sheet: character,
      resources,
      refocus,
      clearCombatState,
      healAmount: healInput.trim() ? Number(healInput) : 0,
      clearWounded,
      repairShieldAmount: repairInput.trim() ? Number(repairInput) : 0,
    });
    onApply(res.sheet, res.resources, res.summary);
    onClose();
  };

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="10-Minute Rest">
      <div className="modal-card">
        <div className="card-header">
          <h3 className="card-title">
            <Coffee size={15} /> 10-Minute Rest — {character.name}
          </h3>
          <button
            type="button"
            className="btn-icon"
            onClick={onClose}
            aria-label="Close rest checklist"
          >
            <X size={14} />
          </button>
        </div>

        <div className="stack-xs">
          {character.focusPointsMax > 0 && (
            <label className="checkbox-row">
              <input
                type="checkbox"
                checked={refocus}
                disabled={!canRefocus}
                onChange={(e) => setRefocus(e.target.checked)}
              />
              <span>
                <Sparkles size={11} /> <strong>Refocus:</strong> Restore +1 Focus Point (
                {character.focusPointsMax - resources.expendedFocusPoints}/
                {character.focusPointsMax})
              </span>
            </label>
          )}

          <label className="checkbox-row">
            <input
              type="checkbox"
              checked={clearCombatState}
              onChange={(e) => setClearCombatState(e.target.checked)}
            />
            <span>
              <strong>Clear Combat State:</strong> Frightened, Off-Guard, Shield Raised,
              Grabbed, Prone, Persistent Damage &amp; reset turn pips/MAP
            </span>
          </label>

          <div className="rest-section">
            <div className="card-header">
              <span className="field-label">
                <Heart size={11} /> Treat Wounds (HP {character.currentHp}/{character.maxHp})
              </span>
              <div className="btn-row">
                <button
                  type="button"
                  className="math-pill"
                  onClick={() => rollQuick2d8(0)}
                  title="Roll 2d8 (Trained Medicine DC 15)"
                >
                  +2d8
                </button>
                <button
                  type="button"
                  className="math-pill"
                  onClick={() => rollQuick2d8(10)}
                  title="Roll 2d8+10 (Expert Medicine DC 20)"
                >
                  +2d8+10
                </button>
                <button
                  type="button"
                  className="math-pill"
                  onClick={() =>
                    setHealInput(String(Math.max(0, character.maxHp - character.currentHp)))
                  }
                  title="Fill to max HP"
                >
                  Full
                </button>
              </div>
            </div>
            <input
              className="input input-xs"
              type="number"
              min={0}
              placeholder="Manual rolled HP heal (optional)"
              value={healInput}
              onChange={(e) => setHealInput(e.target.value)}
            />
            {(character.wounded ?? 0) > 0 && (
              <label className="checkbox-row">
                <input
                  type="checkbox"
                  checked={clearWounded}
                  onChange={(e) => setClearWounded(e.target.checked)}
                />
                <span>Clear Wounded {character.wounded} (auto-clears at full HP)</span>
              </label>
            )}
          </div>

          {shieldDamaged && character.shield && (
            <div className="rest-section">
              <span className="field-label">
                <Shield size={11} /> Repair {character.shield.name} (
                {character.shield.currentHp}/{character.shield.maxHp} HP)
              </span>
              <input
                className="input input-xs"
                type="number"
                min={0}
                placeholder="Shield HP restored"
                value={repairInput}
                onChange={(e) => setRepairInput(e.target.value)}
              />
            </div>
          )}
        </div>

        <div className="two-col" style={{ marginTop: 8 }}>
          <button type="button" className="btn btn-secondary btn-sm" onClick={onClose}>
            Cancel
          </button>
          <button type="button" className="btn btn-primary btn-sm" onClick={handleConfirm}>
            Apply 10-Min Rest
          </button>
        </div>
      </div>
    </div>
  );
}

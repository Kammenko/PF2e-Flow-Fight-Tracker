import { Droplets } from "lucide-react";
import type { CharacterSheet } from "../../core/types";
import {
  isBloodied,
  TOGGLEABLE_CONDITIONS,
  toggleSheetCondition,
  type ToggleableCondition,
} from "./conditions";

interface ConditionChipsProps {
  character: CharacterSheet;
  onUpdateCharacter: (sheet: CharacterSheet) => void;
  compact?: boolean;
}

export function ConditionChips({
  character,
  onUpdateCharacter,
  compact = false,
}: ConditionChipsProps) {
  const activeSet = new Set(character.activeConditions ?? []);
  const bloodied = isBloodied(character);

  const handleToggle = (cond: ToggleableCondition) => {
    onUpdateCharacter(toggleSheetCondition(character, cond));
  };

  return (
    <div className={`condition-chip-row ${compact ? "condition-chip-row-compact" : ""}`}>
      {bloodied && (
        <span
          className="cond-chip cond-chip-bloodied"
          title={`Auto-derived: HP ${character.currentHp}/${character.maxHp} (<= 50%)`}
        >
          <Droplets size={10} /> Bloodied
        </span>
      )}
      {TOGGLEABLE_CONDITIONS.map((cond) => {
        const isActive = activeSet.has(cond);
        return (
          <button
            key={cond}
            type="button"
            className={`cond-chip ${isActive ? "cond-chip-active" : ""} ${
              cond === "Dying" && isActive ? "cond-chip-danger" : ""
            }`}
            aria-pressed={isActive}
            onClick={() => handleToggle(cond)}
          >
            {cond}
          </button>
        );
      })}
    </div>
  );
}

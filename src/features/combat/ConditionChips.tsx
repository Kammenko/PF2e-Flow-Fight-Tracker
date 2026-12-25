import { useState } from "react";
import { Droplets, Flame, Plus, X, Clock } from "lucide-react";
import type { CharacterSheet, PersistentDamageEntry } from "../../core/types";
import {
  formatCondition,
  isBloodied,
  isValuedCondition,
  normalizeConditions,
  removeCondition,
  stepConditionValue,
  TOGGLEABLE_CONDITIONS,
  toggleSheetCondition,
  upsertCondition,
  VALUED_CONDITIONS,
  type ToggleableCondition,
} from "./conditions";

interface ConditionChipsProps {
  character: CharacterSheet;
  onUpdateCharacter: (sheet: CharacterSheet) => void;
  compact?: boolean;
}

const PERSISTENT_TYPES = ["Fire", "Bleed", "Acid", "Poison", "Cold", "Electricity", "Mental", "Vitality", "Void"];
const TIMED_PRESETS = [
  { name: "Bless", rounds: 10 },
  { name: "Haste", rounds: 10 },
  { name: "Bane", rounds: 10 },
  { name: "Courageous Anthem", rounds: 1 },
];

export function ConditionChips({
  character,
  onUpdateCharacter,
  compact = false,
}: ConditionChipsProps) {
  const [trayOpen, setTrayOpen] = useState(false);
  const [addMode, setAddMode] = useState<"none" | "cond" | "persistent">("none");
  const [condName, setCondName] = useState<string>("Sickened");
  const [condVal, setCondVal] = useState<string>("1");
  const [condRounds, setCondRounds] = useState<string>("");

  const [pdFormula, setPdFormula] = useState<string>("1d6");
  const [pdType, setPdType] = useState<string>("Fire");
  const [pdDc, setPdDc] = useState<string>("15");

  const normalized = normalizeConditions(character.activeConditions);
  const byLower = new Map(normalized.map((c) => [c.name.toLowerCase(), c]));
  const bloodied = isBloodied(character);
  const persistentList = character.persistentDamage ?? [];

  const handleToggle = (cond: ToggleableCondition) => {
    if (cond === "Dying") {
      const nextDying = (character.dying ?? 0) > 0 ? 0 : Math.min(4, 1 + (character.wounded ?? 0));
      onUpdateCharacter({ ...character, dying: nextDying });
      return;
    }
    onUpdateCharacter(toggleSheetCondition(character, cond));
  };

  const handleAddCondition = () => {
    const clean = condName.trim();
    if (!clean) return;
    const parsedVal = condVal.trim() ? Number(condVal) : undefined;
    const parsedRounds = condRounds.trim() ? Number(condRounds) : undefined;
    onUpdateCharacter(
      upsertCondition(character, {
        name: clean,
        ...(parsedVal && parsedVal > 0 ? { value: Math.floor(parsedVal) } : {}),
        ...(parsedRounds && parsedRounds > 0 ? { roundsRemaining: Math.floor(parsedRounds) } : {}),
      })
    );
    setCondRounds("");
    setAddMode("none");
  };

  const handleAddPersistent = () => {
    const formula = pdFormula.trim() || "1d6";
    const damageType = pdType.trim() || "Fire";
    const parsedDc = Number(pdDc);
    const flatCheckDc =
      Number.isFinite(parsedDc) && parsedDc > 0 ? Math.floor(parsedDc) : 15;
    const entry: PersistentDamageEntry = {
      id: crypto.randomUUID(),
      formula,
      damageType,
      flatCheckDc,
    };
    onUpdateCharacter({
      ...character,
      persistentDamage: [...persistentList, entry],
    });
    setAddMode("none");
  };

  const handleRemovePersistent = (id: string) => {
    onUpdateCharacter({
      ...character,
      persistentDamage: persistentList.filter((p) => p.id !== id),
    });
  };

  // Extra custom/valued/timed conditions not in the quick 6-chip toggle bar
  const baseLowerSet = new Set(TOGGLEABLE_CONDITIONS.map((c) => c.toLowerCase()));
  const extraConditions = normalized.filter(
    (c) => !baseLowerSet.has(c.name.toLowerCase())
  );

  const activeToggleables = TOGGLEABLE_CONDITIONS.filter((cond) =>
    cond === "Dying" ? (character.dying ?? 0) > 0 : byLower.has(cond.toLowerCase())
  );
  const hasAnyActive =
    bloodied ||
    activeToggleables.length > 0 ||
    extraConditions.length > 0 ||
    persistentList.length > 0;
  const showFullPicker = !compact || trayOpen;

  return (
    <div className="stack-xs">
      <div
        className={
          compact
            ? "compact-status-bar"
            : "condition-chip-row"
        }
      >
        {bloodied && (
          <span
            className="cond-chip cond-chip-bloodied"
            title={`Auto-derived: HP ${character.currentHp}/${character.maxHp} (<= 50%)`}
          >
            <Droplets size={10} /> Bloodied
          </span>
        )}

        {(showFullPicker ? TOGGLEABLE_CONDITIONS : activeToggleables).map((cond) => {
          if (cond === "Dying") {
            const dyingVal = character.dying ?? 0;
            const isActive = dyingVal > 0;
            return (
              <button
                key={cond}
                type="button"
                className={`cond-chip ${isActive ? "cond-chip-danger" : ""}`}
                aria-pressed={isActive}
                onClick={() => handleToggle(cond)}
                title="Toggle Dying condition"
              >
                {isActive ? `Dying ${dyingVal}` : "Dying"}
              </button>
            );
          }

          const entry = byLower.get(cond.toLowerCase());
          const isActive = Boolean(entry);
          const valued = isValuedCondition(cond);

          if (isActive && valued) {
            return (
              <span key={cond} className="cond-chip cond-chip-active cond-chip-stepper">
                <button
                  type="button"
                  className="cond-step-btn"
                  aria-label={`Decrease ${cond}`}
                  onClick={() =>
                    onUpdateCharacter(stepConditionValue(character, cond, -1))
                  }
                >
                  −
                </button>
                <span>{formatCondition(entry!)}</span>
                <button
                  type="button"
                  className="cond-step-btn"
                  aria-label={`Increase ${cond}`}
                  onClick={() =>
                    onUpdateCharacter(stepConditionValue(character, cond, 1))
                  }
                >
                  +
                </button>
              </span>
            );
          }

          return (
            <button
              key={cond}
              type="button"
              className={`cond-chip ${isActive ? "cond-chip-active" : ""}`}
              aria-pressed={isActive}
              onClick={() => handleToggle(cond)}
            >
              {isActive && entry ? formatCondition(entry) : cond}
            </button>
          );
        })}

        {extraConditions.map((entry) => {
          const valued = isValuedCondition(entry.name) || entry.value !== undefined;
          return (
            <span
              key={entry.name}
              className="cond-chip cond-chip-active cond-chip-stepper"
            >
              {valued && (
                <button
                  type="button"
                  className="cond-step-btn"
                  aria-label={`Decrease ${entry.name}`}
                  onClick={() =>
                    onUpdateCharacter(stepConditionValue(character, entry.name, -1))
                  }
                >
                  −
                </button>
              )}
              <span>{formatCondition(entry)}</span>
              {valued && (
                <button
                  type="button"
                  className="cond-step-btn"
                  aria-label={`Increase ${entry.name}`}
                  onClick={() =>
                    onUpdateCharacter(stepConditionValue(character, entry.name, 1))
                  }
                >
                  +
                </button>
              )}
              <button
                type="button"
                className="cond-step-btn"
                aria-label={`Remove ${entry.name}`}
                onClick={() =>
                  onUpdateCharacter(removeCondition(character, entry.name))
                }
              >
                <X size={9} />
              </button>
            </span>
          );
        })}

        {persistentList.map((pd) => (
          <span
            key={pd.id}
            className="cond-chip cond-chip-persistent cond-chip-stepper"
            title={`Persistent Damage · Roll ${pd.formula} ${pd.damageType} at end of turn, then DC ${pd.flatCheckDc} flat check`}
          >
            <Flame size={10} />
            <span>
              {pd.formula} {pd.damageType} (DC {pd.flatCheckDc})
            </span>
            <button
              type="button"
              className="cond-step-btn"
              aria-label={`Remove persistent ${pd.damageType}`}
              onClick={() => handleRemovePersistent(pd.id)}
            >
              <X size={9} />
            </button>
          </span>
        ))}

        {compact && !trayOpen && !hasAnyActive && (
          <span className="compact-status-muted">No active conditions</span>
        )}

        {showFullPicker && (
          <>
            <button
              type="button"
              className={`cond-chip ${addMode === "cond" ? "cond-chip-active" : ""}`}
              onClick={() => setAddMode((m) => (m === "cond" ? "none" : "cond"))}
              title="Add valued condition (Sickened, Slowed, Drained...) or timed buff (Bless 10 rds)"
            >
              <Clock size={10} /> + Buff / Cond
            </button>

            <button
              type="button"
              className={`cond-chip ${addMode === "persistent" ? "cond-chip-persistent" : ""}`}
              onClick={() =>
                setAddMode((m) => (m === "persistent" ? "none" : "persistent"))
              }
              title="Add Persistent Damage (e.g. 1d6 Fire, DC 15)"
            >
              <Flame size={10} /> + Persistent
            </button>
          </>
        )}

        {compact && (
          <button
            type="button"
            className={`link-toggle-btn ${trayOpen ? "link-toggle-btn-active" : ""}`}
            style={{ marginLeft: "auto" }}
            aria-expanded={trayOpen}
            onClick={() => {
              setTrayOpen((v) => {
                if (v) setAddMode("none");
                return !v;
              });
            }}
          >
            {trayOpen ? "Done" : "+ Conditions"}
          </button>
        )}
      </div>

      {addMode === "cond" && (
        <div className="inline-mini-drawer">
          <div className="btn-row" style={{ flexWrap: "wrap", gap: 4 }}>
            {VALUED_CONDITIONS.filter((v) => v !== "Frightened").map((v) => (
              <button
                key={v}
                type="button"
                className="cond-chip"
                onClick={() => {
                  setCondName(v);
                  setCondVal("1");
                }}
              >
                {v}
              </button>
            ))}
            {TIMED_PRESETS.map((p) => (
              <button
                key={p.name}
                type="button"
                className="cond-chip"
                onClick={() => {
                  setCondName(p.name);
                  setCondVal("");
                  setCondRounds(String(p.rounds));
                }}
              >
                {p.name} ({p.rounds}r)
              </button>
            ))}
          </div>
          <div className="inline-mini-grid">
            <input
              className="input input-xs"
              type="text"
              placeholder="Name (e.g. Bless, Slowed)"
              value={condName}
              onChange={(e) => setCondName(e.target.value)}
            />
            <input
              className="input input-xs"
              type="number"
              min={0}
              max={4}
              placeholder="Val"
              title="Condition value (e.g. 1-4)"
              value={condVal}
              onChange={(e) => setCondVal(e.target.value)}
            />
            <input
              className="input input-xs"
              type="number"
              min={0}
              max={99}
              placeholder="Rds"
              title="Rounds remaining (optional)"
              value={condRounds}
              onChange={(e) => setCondRounds(e.target.value)}
            />
            <button
              type="button"
              className="btn btn-primary btn-xs"
              onClick={handleAddCondition}
            >
              <Plus size={11} /> Add
            </button>
          </div>
        </div>
      )}

      {addMode === "persistent" && (
        <div className="inline-mini-drawer">
          <div className="inline-mini-grid">
            <input
              className="input input-xs"
              type="text"
              placeholder="1d6"
              title="Damage formula"
              value={pdFormula}
              onChange={(e) => setPdFormula(e.target.value)}
            />
            <select
              className="select input-xs"
              value={pdType}
              onChange={(e) => setPdType(e.target.value)}
            >
              {PERSISTENT_TYPES.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
            <input
              className="input input-xs"
              type="number"
              min={5}
              max={20}
              placeholder="DC 15"
              title="Flat check DC (default 15, Assisted 10)"
              value={pdDc}
              onChange={(e) => setPdDc(e.target.value)}
            />
            <button
              type="button"
              className="btn btn-primary btn-xs"
              onClick={handleAddPersistent}
            >
              <Flame size={11} /> Add
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

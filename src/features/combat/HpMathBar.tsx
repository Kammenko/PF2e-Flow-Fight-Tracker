import { useState } from "react";
import { applyDamageModifier } from "./hpMath";

interface HpMathBarProps {
  value: string;
  onChange: (next: string) => void;
  compact?: boolean;
}

export function HpMathBar({ value, onChange, compact = false }: HpMathBarProps) {
  const [showRes, setShowRes] = useState(false);
  const [resInput, setResInput] = useState("5");

  const parsed = Number(value);
  const hasNum = value.trim() !== "" && Number.isFinite(parsed) && parsed >= 0;

  const apply = (mod: "half" | "double" | { offset: number }) => {
    if (!hasNum) return;
    onChange(String(applyDamageModifier(parsed, mod)));
  };

  const applyCustomRes = (sign: -1 | 1) => {
    const r = Number(resInput);
    if (!hasNum || !Number.isFinite(r) || r <= 0) return;
    onChange(String(applyDamageModifier(parsed, { offset: sign * r })));
  };

  return (
    <div className={`hp-math-bar ${compact ? "hp-math-bar-compact" : ""}`}>
      <button
        type="button"
        className="math-pill"
        disabled={!hasNum}
        title="Half damage (floor) for resistance or successful basic save"
        onClick={() => apply("half")}
      >
        ½
      </button>
      <button
        type="button"
        className="math-pill"
        disabled={!hasNum}
        title="Double damage for crit or weakness"
        onClick={() => apply("double")}
      >
        2×
      </button>
      <button
        type="button"
        className="math-pill"
        disabled={!hasNum}
        title="Subtract 5 (quick Resistance 5)"
        onClick={() => apply({ offset: -5 })}
      >
        −5
      </button>
      <button
        type="button"
        className="math-pill"
        disabled={!hasNum}
        title="Add 5 (quick Weakness 5)"
        onClick={() => apply({ offset: 5 })}
      >
        +5
      </button>
      <button
        type="button"
        className={`math-pill ${showRes ? "math-pill-active" : ""}`}
        title="Custom Resistance (−R) or Weakness (+W) offset"
        onClick={() => setShowRes((v) => !v)}
      >
        −R
      </button>
      {showRes && (
        <span className="math-res-inline">
          <input
            className="input input-xs math-res-input"
            type="number"
            min={1}
            max={99}
            value={resInput}
            onChange={(e) => setResInput(e.target.value)}
            aria-label="Resistance or weakness amount"
          />
          <button
            type="button"
            className="math-pill"
            disabled={!hasNum}
            title="Subtract Resistance"
            onClick={() => applyCustomRes(-1)}
          >
            −
          </button>
          <button
            type="button"
            className="math-pill"
            disabled={!hasNum}
            title="Add Weakness"
            onClick={() => applyCustomRes(1)}
          >
            +
          </button>
        </span>
      )}
    </div>
  );
}

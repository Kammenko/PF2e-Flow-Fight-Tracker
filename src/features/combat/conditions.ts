import type {
  CharacterSheet,
  ConditionEntry,
  DegreeOfSuccess,
} from "../../core/types";

export const TOGGLEABLE_CONDITIONS = [
  "Prone",
  "Frightened",
  "Off-Guard",
  "Grabbed",
  "Shield Raised",
  "Dying",
] as const;

export type ToggleableCondition = (typeof TOGGLEABLE_CONDITIONS)[number];

export const VALUED_CONDITIONS = [
  "Frightened",
  "Sickened",
  "Slowed",
  "Stunned",
  "Drained",
  "Clumsy",
  "Enfeebled",
] as const;

export type ValuedConditionName = (typeof VALUED_CONDITIONS)[number];

export const MAX_CONDITION_VALUE: Record<string, number> = {
  Frightened: 4,
  Sickened: 4,
  Slowed: 3,
  Stunned: 4,
  Drained: 4,
  Clumsy: 4,
  Enfeebled: 4,
};

export function isValuedCondition(name: string): boolean {
  return (VALUED_CONDITIONS as readonly string[]).some(
    (v) => v.toLowerCase() === name.trim().toLowerCase()
  );
}

/**
 * Parses a legacy string condition like "Frightened 2", "Bless (10 rds)",
 * or "Frightened 2 (3 rds)" into a structured ConditionEntry.
 */
export function parseConditionString(raw: string): ConditionEntry | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  let working = trimmed;
  let roundsRemaining: number | undefined;

  const roundsMatch = working.match(/\(\s*(\d+)\s*(?:rds?|rounds?)\s*\)\s*$/i);
  if (roundsMatch) {
    const parsedRounds = Number(roundsMatch[1]);
    if (Number.isFinite(parsedRounds) && parsedRounds > 0) {
      roundsRemaining = parsedRounds;
    }
    working = working.slice(0, roundsMatch.index).trim();
  }

  let value: number | undefined;
  const valMatch = working.match(/^(.+?)\s+(\d+)$/);
  if (valMatch) {
    const parsedVal = Number(valMatch[2]);
    if (Number.isFinite(parsedVal) && parsedVal > 0) {
      working = valMatch[1].trim();
      value = parsedVal;
    }
  }

  if (!working) return null;

  const entry: ConditionEntry = { name: working };
  if (value !== undefined) entry.value = value;
  if (roundsRemaining !== undefined) entry.roundsRemaining = roundsRemaining;
  return entry;
}

/**
 * Normalizes legacy string[] and structured ConditionEntry[] into deduplicated
 * structured entries (matching case-insensitively by name).
 */
export function normalizeConditions(
  raw?: Array<string | ConditionEntry>
): ConditionEntry[] {
  if (!raw || raw.length === 0) return [];
  const byKey = new Map<string, ConditionEntry>();

  for (const item of raw) {
    const parsed =
      typeof item === "string"
        ? parseConditionString(item)
        : item && typeof item.name === "string" && item.name.trim()
        ? {
            name: item.name.trim(),
            ...(item.value !== undefined && item.value > 0
              ? { value: Math.floor(item.value) }
              : {}),
            ...(item.roundsRemaining !== undefined && item.roundsRemaining > 0
              ? { roundsRemaining: Math.floor(item.roundsRemaining) }
              : {}),
          }
        : null;
    if (!parsed) continue;
    const key = parsed.name.toLowerCase();
    const existing = byKey.get(key);
    if (!existing) {
      byKey.set(key, parsed);
    } else {
      const merged: ConditionEntry = { name: existing.name };
      const nextVal = Math.max(existing.value ?? 0, parsed.value ?? 0);
      if (nextVal > 0) merged.value = nextVal;
      const nextRounds =
        parsed.roundsRemaining !== undefined
          ? parsed.roundsRemaining
          : existing.roundsRemaining;
      if (nextRounds !== undefined && nextRounds > 0) {
        merged.roundsRemaining = nextRounds;
      }
      byKey.set(key, merged);
    }
  }

  return Array.from(byKey.values());
}

export function formatCondition(entry: ConditionEntry): string {
  const parts: string[] = [entry.name];
  if (entry.value !== undefined && entry.value > 0) {
    parts.push(String(entry.value));
  }
  const base = parts.join(" ");
  if (entry.roundsRemaining !== undefined && entry.roundsRemaining > 0) {
    return `${base} (${entry.roundsRemaining} ${
      entry.roundsRemaining === 1 ? "rd" : "rds"
    })`;
  }
  return base;
}

export function isBloodied(
  sheet: Pick<CharacterSheet, "currentHp" | "maxHp">
): boolean {
  return (
    sheet.maxHp > 0 &&
    sheet.currentHp > 0 &&
    sheet.currentHp <= Math.floor(sheet.maxHp / 2)
  );
}

/**
 * Returns the full formatted string snapshot of active conditions for Flow / logs,
 * including auto-derived "Bloodied" when HP <= floor(maxHp / 2) and HP > 0.
 */
export function getEffectiveConditions(
  sheet: Pick<
    CharacterSheet,
    "currentHp" | "maxHp" | "activeConditions" | "dying" | "wounded"
  > | null
): string[] {
  if (!sheet) return [];
  const normalized = normalizeConditions(sheet.activeConditions);
  const formatted = new Set<string>(normalized.map(formatCondition));

  if ((sheet.dying ?? 0) > 0) {
    for (const f of Array.from(formatted)) {
      if (f.toLowerCase() === "dying" || f.toLowerCase().startsWith("dying ")) {
        formatted.delete(f);
      }
    }
    formatted.add(`Dying ${sheet.dying}`);
  }
  if ((sheet.wounded ?? 0) > 0) {
    formatted.add(`Wounded ${sheet.wounded}`);
  }
  if (isBloodied(sheet)) {
    formatted.add("Bloodied");
  } else {
    formatted.delete("Bloodied");
  }
  return Array.from(formatted);
}

export function upsertCondition(
  sheet: CharacterSheet,
  entry: ConditionEntry
): CharacterSheet {
  const list = normalizeConditions(sheet.activeConditions);
  const key = entry.name.trim().toLowerCase();
  if (!key) return sheet;

  const clean: ConditionEntry = {
    name: entry.name.trim(),
    ...(entry.value !== undefined && entry.value > 0
      ? { value: Math.floor(entry.value) }
      : {}),
    ...(entry.roundsRemaining !== undefined && entry.roundsRemaining > 0
      ? { roundsRemaining: Math.floor(entry.roundsRemaining) }
      : {}),
  };

  const idx = list.findIndex((c) => c.name.toLowerCase() === key);
  if (idx >= 0) {
    list[idx] = clean;
  } else {
    list.push(clean);
  }
  return { ...sheet, activeConditions: list };
}

export function removeCondition(
  sheet: CharacterSheet,
  name: string
): CharacterSheet {
  const key = name.trim().toLowerCase();
  const next = normalizeConditions(sheet.activeConditions).filter(
    (c) => c.name.toLowerCase() !== key
  );
  return { ...sheet, activeConditions: next };
}

export function stepConditionValue(
  sheet: CharacterSheet,
  name: string,
  delta: 1 | -1
): CharacterSheet {
  const list = normalizeConditions(sheet.activeConditions);
  const key = name.trim().toLowerCase();
  const idx = list.findIndex((c) => c.name.toLowerCase() === key);
  const maxVal = MAX_CONDITION_VALUE[name] ?? 4;

  if (idx < 0) {
    if (delta > 0) {
      return upsertCondition(sheet, { name: name.trim(), value: 1 });
    }
    return sheet;
  }

  const current = list[idx];
  const nextVal = Math.min(maxVal, (current.value ?? 1) + delta);
  if (nextVal <= 0) {
    return removeCondition(sheet, name);
  }

  list[idx] = { ...current, value: nextVal };
  return { ...sheet, activeConditions: list };
}

export function toggleSheetCondition(
  sheet: CharacterSheet,
  condition: ToggleableCondition | string
): CharacterSheet {
  const list = normalizeConditions(sheet.activeConditions);
  const key = condition.trim().toLowerCase();
  const exists = list.some((c) => c.name.toLowerCase() === key);
  if (exists) {
    return removeCondition(sheet, condition);
  }
  const initial: ConditionEntry = isValuedCondition(condition)
    ? { name: condition, value: 1 }
    : { name: condition };
  return upsertCondition(sheet, initial);
}

export function ensureSheetCondition(
  sheet: CharacterSheet,
  condition: ToggleableCondition | string
): CharacterSheet {
  const list = normalizeConditions(sheet.activeConditions);
  const key = condition.trim().toLowerCase();
  if (list.some((c) => c.name.toLowerCase() === key)) return sheet;
  const initial: ConditionEntry = isValuedCondition(condition)
    ? { name: condition, value: 1 }
    : { name: condition };
  return upsertCondition(sheet, initial);
}

/**
 * PF2e End-of-Turn condition ticking:
 * - Decrements Frightened value by 1 (removes at 0).
 * - Decrements any roundsRemaining duration by 1 (removes at 0).
 */
export function tickConditionsOnEndTurn(
  sheet: CharacterSheet,
  opts?: { skipFrightenedTick?: boolean }
): {
  sheet: CharacterSheet;
  expired: string[];
  decremented: string[];
} {
  const list = normalizeConditions(sheet.activeConditions);
  const next: ConditionEntry[] = [];
  const expired: string[] = [];
  const decremented: string[] = [];

  for (const cond of list) {
    let working: ConditionEntry = { ...cond };
    let removed = false;

    if (
      !opts?.skipFrightenedTick &&
      working.name.toLowerCase() === "frightened"
    ) {
      const nextVal = (working.value ?? 1) - 1;
      if (nextVal <= 0) {
        expired.push(working.name);
        removed = true;
      } else {
        working = { ...working, value: nextVal };
        decremented.push(`${working.name} ${nextVal}`);
      }
    }

    if (!removed && working.roundsRemaining !== undefined) {
      const nextRounds = working.roundsRemaining - 1;
      if (nextRounds <= 0) {
        expired.push(working.name);
        removed = true;
      } else {
        working = { ...working, roundsRemaining: nextRounds };
        decremented.push(`${working.name} (${nextRounds} rd${nextRounds === 1 ? "" : "s"})`);
      }
    }

    if (!removed) {
      next.push(working);
    }
  }

  return {
    sheet: { ...sheet, activeConditions: next },
    expired,
    decremented,
  };
}

/**
 * PF2e Start-of-Turn cleanup: clears Shield Raised automatically.
 */
export function clearStartOfTurnConditions(sheet: CharacterSheet): CharacterSheet {
  return removeCondition(sheet, "Shield Raised");
}

/**
 * Applies an HP change and handles PF2e Dying/Wounded transitions:
 * - Dropping to 0 HP (from >0, or when dying is 0): sets Dying = min(4, 1 + Wounded + (wasCrit ? 1 : 0))
 *   and ensures Unconscious & Prone.
 * - Healing from 0 HP (with dying > 0) to >0 HP: sets Dying = 0, Wounded = min(3, Wounded + 1),
 *   and removes Unconscious.
 */
export function applyHpChangeWithDying(
  sheet: CharacterSheet,
  rawNextHp: number,
  opts?: { wasCrit?: boolean }
): {
  sheet: CharacterSheet;
  triggeredDying: boolean;
  incrementedWounded: boolean;
} {
  const nextHp = Math.max(0, Math.min(sheet.maxHp, Math.round(rawNextHp)));
  const prevHp = sheet.currentHp;
  const prevDying = Math.max(0, Math.min(4, sheet.dying ?? 0));
  const prevWounded = Math.max(0, Math.min(3, sheet.wounded ?? 0));

  let updated: CharacterSheet = { ...sheet, currentHp: nextHp };
  let triggeredDying = false;
  let incrementedWounded = false;

  if (nextHp === 0 && (prevHp > 0 || prevDying === 0)) {
    const critAdd = opts?.wasCrit ? 1 : 0;
    const nextDying = Math.min(4, 1 + prevWounded + critAdd);
    updated = { ...updated, dying: nextDying };
    updated = ensureSheetCondition(updated, "Unconscious");
    updated = ensureSheetCondition(updated, "Prone");
    triggeredDying = true;
  } else if (nextHp > 0 && prevDying > 0) {
    updated = {
      ...updated,
      dying: 0,
      wounded: Math.min(3, prevWounded + 1),
    };
    updated = removeCondition(updated, "Unconscious");
    updated = removeCondition(updated, "Dying");
    incrementedWounded = true;
  }

  return { sheet: updated, triggeredDying, incrementedWounded };
}

/**
 * Resolves a PF2e Recovery Check (flat check DC 10 + Dying) or Heroic Recovery.
 */
export function resolveDyingRecovery(
  sheet: CharacterSheet,
  outcome:
    | "crit_success"
    | "success"
    | "fail"
    | "crit_fail"
    | "stabilize_hero_point"
): CharacterSheet {
  const prevDying = Math.max(0, Math.min(4, sheet.dying ?? 0));
  const prevWounded = Math.max(0, Math.min(3, sheet.wounded ?? 0));
  const prevHeroPoints = Math.max(0, Math.min(3, sheet.heroPoints ?? 1));

  if (outcome === "stabilize_hero_point") {
    if (prevHeroPoints <= 0) return sheet;
    const cleaned = removeCondition(sheet, "Dying");
    return {
      ...cleaned,
      dying: 0,
      heroPoints: 0,
      wounded: prevWounded,
    };
  }

  const deltaMap: Record<"crit_success" | "success" | "fail" | "crit_fail", number> = {
    crit_success: -2,
    success: -1,
    fail: 1,
    crit_fail: 2,
  };
  const nextDying = Math.max(0, Math.min(4, prevDying + deltaMap[outcome]));

  if (prevDying > 0 && nextDying === 0) {
    const cleaned = removeCondition(sheet, "Dying");
    return {
      ...cleaned,
      dying: 0,
      wounded: Math.min(3, prevWounded + 1),
    };
  }

  return {
    ...sheet,
    dying: nextDying,
  };
}

export const REACTION_PRESETS = [
  "Reactive Strike",
  "Shield Block",
  "Nimble Dodge",
  "Custom",
] as const;

export type ReactionPreset = (typeof REACTION_PRESETS)[number];

export interface TacticalActionSpec {
  id: string;
  label: string;
  skillHint: string;
  selfConditionOnSuccess?: ToggleableCondition;
  targetConditionsByDegree: Partial<Record<DegreeOfSuccess, string[]>>;
  selfNoteByDegree?: Partial<Record<DegreeOfSuccess, string>>;
}

export const TACTICAL_ACTIONS: TacticalActionSpec[] = [
  {
    id: "trip",
    label: "Trip",
    skillHint: "Athletics vs Reflex DC",
    targetConditionsByDegree: {
      crit_success: ["Prone"],
      success: ["Prone"],
    },
    selfNoteByDegree: {
      crit_success: "Target falls Prone and takes 1d6 bludgeoning",
      crit_fail: "Actor loses balance and falls Prone",
    },
  },
  {
    id: "grapple",
    label: "Grapple",
    skillHint: "Athletics vs Fortitude DC",
    targetConditionsByDegree: {
      crit_success: ["Restrained"],
      success: ["Grabbed"],
    },
    selfNoteByDegree: {
      crit_fail: "Target breaks free or forces actor Prone",
    },
  },
  {
    id: "shove",
    label: "Shove",
    skillHint: "Athletics vs Fortitude DC",
    targetConditionsByDegree: {
      crit_success: ["Pushed 10 ft"],
      success: ["Pushed 5 ft"],
    },
    selfNoteByDegree: {
      crit_fail: "Actor loses balance and falls Prone",
    },
  },
  {
    id: "demoralize",
    label: "Demoralize",
    skillHint: "Intimidation vs Will DC",
    targetConditionsByDegree: {
      crit_success: ["Frightened 2"],
      success: ["Frightened 1"],
    },
  },
  {
    id: "tumble_through",
    label: "Tumble Through",
    skillHint: "Acrobatics vs Reflex DC",
    targetConditionsByDegree: {
      crit_success: ["Tumbled Through"],
      success: ["Tumbled Through"],
    },
  },
  {
    id: "raise_shield",
    label: "Raise a Shield",
    skillHint: "1 Action (+2 circumstance AC)",
    selfConditionOnSuccess: "Shield Raised",
    targetConditionsByDegree: {
      crit_success: ["Shield Raised"],
      success: ["Shield Raised"],
    },
  },
  {
    id: "battle_medicine",
    label: "Battle Medicine",
    skillHint: "Medicine DC 15/20/30",
    targetConditionsByDegree: {
      crit_success: ["Healed (Crit)"],
      success: ["Healed"],
      crit_fail: ["1d8 self/target damage"],
    },
  },
];

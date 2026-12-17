import type { CharacterSheet, DegreeOfSuccess } from "../../core/types";

export const TOGGLEABLE_CONDITIONS = [
  "Prone",
  "Frightened",
  "Off-Guard",
  "Grabbed",
  "Shield Raised",
  "Dying",
] as const;

export type ToggleableCondition = (typeof TOGGLEABLE_CONDITIONS)[number];

export function isBloodied(sheet: Pick<CharacterSheet, "currentHp" | "maxHp">): boolean {
  return sheet.maxHp > 0 && sheet.currentHp > 0 && sheet.currentHp <= Math.floor(sheet.maxHp / 2);
}

/**
 * Returns the full snapshot of active conditions for an actor,
 * including auto-derived "Bloodied" when HP <= floor(maxHp / 2) and HP > 0.
 */
export function getEffectiveConditions(
  sheet: Pick<CharacterSheet, "currentHp" | "maxHp" | "activeConditions"> | null
): string[] {
  if (!sheet) return [];
  const list = new Set<string>(sheet.activeConditions ?? []);
  if (isBloodied(sheet)) {
    list.add("Bloodied");
  } else {
    list.delete("Bloodied");
  }
  return Array.from(list);
}

export function toggleSheetCondition(
  sheet: CharacterSheet,
  condition: ToggleableCondition
): CharacterSheet {
  const current = new Set(sheet.activeConditions ?? []);
  if (current.has(condition)) {
    current.delete(condition);
  } else {
    current.add(condition);
  }
  return {
    ...sheet,
    activeConditions: Array.from(current),
  };
}

export function ensureSheetCondition(
  sheet: CharacterSheet,
  condition: ToggleableCondition
): CharacterSheet {
  const current = new Set(sheet.activeConditions ?? []);
  if (current.has(condition)) return sheet;
  current.add(condition);
  return {
    ...sheet,
    activeConditions: Array.from(current),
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

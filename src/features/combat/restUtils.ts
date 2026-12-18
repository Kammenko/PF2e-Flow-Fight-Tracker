import type { CharacterSheet, SessionResources } from "../../core/types";
import { normalizeConditions } from "./conditions.ts";

export const COMBAT_ONLY_CONDITIONS = new Set([
  "frightened",
  "off-guard",
  "shield raised",
  "grabbed",
  "prone",
  "restrained",
  "unconscious",
  "dying",
]);

export interface TenMinuteRestParams {
  sheet: CharacterSheet;
  resources: SessionResources;
  refocus: boolean;
  clearCombatState: boolean;
  healAmount?: number;
  clearWounded?: boolean;
  repairShieldAmount?: number;
}

export function applyTenMinuteRest(params: TenMinuteRestParams): {
  sheet: CharacterSheet;
  resources: SessionResources;
  summary: string;
} {
  const {
    sheet,
    resources,
    refocus,
    clearCombatState,
    healAmount = 0,
    clearWounded = false,
    repairShieldAmount = 0,
  } = params;

  let nextSheet: CharacterSheet = { ...sheet };
  let nextResources: SessionResources = {
    ...resources,
    expendedSlots: { ...resources.expendedSlots },
  };
  const notes: string[] = [];

  if (refocus && nextResources.expendedFocusPoints > 0) {
    nextResources = {
      ...nextResources,
      expendedFocusPoints: Math.max(0, nextResources.expendedFocusPoints - 1),
    };
    notes.push("+1 Focus");
  }

  if (clearCombatState) {
    const normalized = normalizeConditions(nextSheet.activeConditions);
    const clearedNames: string[] = [];
    const kept = normalized.filter((c) => {
      if (COMBAT_ONLY_CONDITIONS.has(c.name.toLowerCase())) {
        clearedNames.push(c.name);
        return false;
      }
      return true;
    });
    const hadPersistent = (nextSheet.persistentDamage ?? []).length > 0;
    nextSheet = {
      ...nextSheet,
      activeConditions: kept,
      persistentDamage: [],
    };
    if (clearedNames.length > 0) {
      notes.push(`cleared ${clearedNames.join(", ")}`);
    }
    if (hadPersistent) {
      notes.push("cleared Persistent Damage");
    }
  }

  const safeHeal = Number.isFinite(healAmount) ? Math.max(0, Math.round(healAmount)) : 0;
  if (safeHeal > 0) {
    const prevHp = nextSheet.currentHp;
    const nextHp = Math.min(nextSheet.maxHp, prevHp + safeHeal);
    const actualHealed = nextHp - prevHp;
    nextSheet = { ...nextSheet, currentHp: nextHp };
    if (actualHealed > 0) {
      notes.push(`+${actualHealed} HP`);
    }
  }

  if (
    (nextSheet.wounded ?? 0) > 0 &&
    (clearWounded || nextSheet.currentHp >= nextSheet.maxHp)
  ) {
    nextSheet = { ...nextSheet, wounded: 0 };
    notes.push("cleared Wounded");
  }

  const safeRepair = Number.isFinite(repairShieldAmount)
    ? Math.max(0, Math.round(repairShieldAmount))
    : 0;
  if (safeRepair > 0 && nextSheet.shield) {
    const prevSh = nextSheet.shield.currentHp;
    const nextSh = Math.min(nextSheet.shield.maxHp, prevSh + safeRepair);
    const repaired = nextSh - prevSh;
    nextSheet = {
      ...nextSheet,
      shield: { ...nextSheet.shield, currentHp: nextSh },
    };
    if (repaired > 0) {
      notes.push(`repaired Shield +${repaired}`);
    }
  }

  const summary =
    notes.length > 0
      ? `Rested 10 min: ${notes.join(", ")}`
      : "Rested 10 min (turn economy reset)";

  return { sheet: nextSheet, resources: nextResources, summary };
}

export function applyDailyPrep(
  sheet: CharacterSheet,
  resources: SessionResources
): {
  sheet: CharacterSheet;
  resources: SessionResources;
} {
  const keptConditions = normalizeConditions(sheet.activeConditions).filter(
    (c) => !COMBAT_ONLY_CONDITIONS.has(c.name.toLowerCase())
  );

  return {
    sheet: {
      ...sheet,
      currentHp: sheet.maxHp,
      dying: 0,
      wounded: 0,
      heroPoints: 1,
      activeConditions: keptConditions,
      persistentDamage: [],
    },
    resources: {
      characterKey: resources.characterKey,
      expendedSlots: {},
      expendedFocusPoints: 0,
    },
  };
}

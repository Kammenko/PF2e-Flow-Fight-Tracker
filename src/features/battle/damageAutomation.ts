import type {
  BattleCombatant,
  ConditionEntry,
  DegreeOfSuccess,
  MonsterTemplate,
  PersistentDamageEntry,
  PersistentDamageSpec,
} from "../../core/types";
import { parseConditionString } from "../combat/conditions.ts";

const PHYSICAL_TYPES = new Set(["bludgeoning", "piercing", "slashing"]);

/**
 * Conditions that describe a single attack's context rather than a persistent
 * status that should stick onto the target combatant.
 */
const NON_STICKY_TARGET_CONDITIONS = new Set(["flanked"]);

export interface IwrCalculationResult {
  rawDamage: number;
  finalDamage: number;
  immune: boolean;
  weaknessAdded: number;
  resistanceSubtracted: number;
  matchedNotes: string[];
  breakdown?: string;
}

export function normalizeDamageType(raw?: string): string {
  const clean = (raw ?? "").trim().toLowerCase();
  if (!clean) return "";
  if (clean === "s" || clean === "slash" || clean === "slashing") return "slashing";
  if (clean === "p" || clean === "pierce" || clean === "piercing") return "piercing";
  if (clean === "b" || clean === "bludgeon" || clean === "bludgeoning") return "bludgeoning";
  if (clean === "positive" || clean === "vitality") return "vitality";
  if (clean === "negative" || clean === "void") return "void";
  if (clean === "elec" || clean === "electric" || clean === "electricity") return "electricity";
  if (clean === "good" || clean === "evil" || clean === "law" || clean === "chaos" || clean === "spirit") {
    return "spirit";
  }
  return clean;
}

interface ParsedRule {
  label: string;
  key: string;
  value: number;
  exceptions: string[];
}

function parseNumericIwrEntry(raw: string): ParsedRule | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  let mainPart = trimmed;
  const exceptions: string[] = [];

  const exceptMatch = /\(\s*except\s+([^)]+)\)/i.exec(trimmed);
  if (exceptMatch) {
    mainPart = trimmed.replace(exceptMatch[0], "").trim();
    const rawExcepts = exceptMatch[1]
      .replace(/\bor\b/gi, ",")
      .replace(/\band\b/gi, ",")
      .split(",")
      .map((s) => normalizeDamageType(s))
      .filter(Boolean);
    exceptions.push(...rawExcepts);
  }

  // Matches "fire 5", "all damage 5", "cold iron 10", or "5 fire"
  let keyPart = "";
  let val = NaN;
  const trailingNum = /^(.+?)\s+(\d+)$/.exec(mainPart);
  const leadingNum = /^(\d+)\s+(.+)$/.exec(mainPart);
  if (trailingNum) {
    keyPart = trailingNum[1].trim();
    val = Number(trailingNum[2]);
  } else if (leadingNum) {
    val = Number(leadingNum[1]);
    keyPart = leadingNum[2].trim();
  }

  if (!keyPart || !Number.isFinite(val) || val <= 0) return null;

  const key = normalizeDamageType(keyPart);
  return {
    label: keyPart,
    key,
    value: Math.round(val),
    exceptions,
  };
}

function matchesDamageKey(
  ruleKey: string,
  normDmgType: string,
  normTraits: Set<string>
): boolean {
  if (!ruleKey) return false;
  if (ruleKey === "all" || ruleKey === "all damage") {
    return Boolean(normDmgType);
  }
  if (ruleKey === "physical" || ruleKey === "physical damage") {
    return PHYSICAL_TYPES.has(normDmgType);
  }
  if (ruleKey === "area" || ruleKey === "area damage") {
    return normTraits.has("area");
  }
  if (ruleKey === "splash" || ruleKey === "splash damage") {
    return normTraits.has("splash");
  }
  if (ruleKey === normDmgType) {
    return true;
  }
  if (normTraits.has(ruleKey)) {
    return true;
  }
  return false;
}

function isBypassedByExceptions(
  exceptions: string[],
  normDmgType: string,
  normTraits: Set<string>
): boolean {
  if (exceptions.length === 0) return false;
  for (const ex of exceptions) {
    if (ex === normDmgType) return true;
    if (normTraits.has(ex)) return true;
    if (ex === "magical" && normTraits.has("magic")) return true;
    if (ex === "non-magical" && !normTraits.has("magical") && !normTraits.has("magic")) {
      return true;
    }
    if (ex === "physical" && PHYSICAL_TYPES.has(normDmgType)) return true;
  }
  return false;
}

/**
 * Computes exact PF2e damage adjustment following Player Core order:
 * 1. Immunity (if matched, damage becomes 0)
 * 2. Weakness (if damage > 0, apply the single highest matching weakness)
 * 3. Resistance (apply the single highest matching resistance, floored at 0)
 */
export function calculateIwrDamage(params: {
  rawDamage: number;
  damageType?: string;
  traits?: string[];
  immunities?: string[];
  resistances?: string[];
  weaknesses?: string[];
}): IwrCalculationResult {
  const rawDamage =
    Number.isFinite(params.rawDamage) && params.rawDamage > 0
      ? Math.round(params.rawDamage)
      : 0;
  const normDmgType = normalizeDamageType(params.damageType);
  const normTraits = new Set(
    (params.traits ?? [])
      .map((t) => normalizeDamageType(t))
      .filter(Boolean)
  );

  if (rawDamage <= 0 || !normDmgType || normDmgType === "status") {
    return {
      rawDamage,
      finalDamage: rawDamage,
      immune: false,
      weaknessAdded: 0,
      resistanceSubtracted: 0,
      matchedNotes: [],
    };
  }

  // 1. Check Immunities
  for (const rawImm of params.immunities ?? []) {
    const immKey = normalizeDamageType(rawImm);
    if (!immKey) continue;
    if (matchesDamageKey(immKey, normDmgType, normTraits)) {
      const note = `Immune to ${rawImm.trim()}`;
      return {
        rawDamage,
        finalDamage: 0,
        immune: true,
        weaknessAdded: 0,
        resistanceSubtracted: 0,
        matchedNotes: [note],
        breakdown: `${rawDamage} ${normDmgType} → 0 (${note})`,
      };
    }
  }

  // 2. Highest matching Weakness (triggers only when incoming damage > 0)
  let bestWeakness: ParsedRule | null = null;
  for (const rawWeak of params.weaknesses ?? []) {
    const parsed = parseNumericIwrEntry(rawWeak);
    if (!parsed) continue;
    if (
      matchesDamageKey(parsed.key, normDmgType, normTraits) &&
      !isBypassedByExceptions(parsed.exceptions, normDmgType, normTraits)
    ) {
      if (!bestWeakness || parsed.value > bestWeakness.value) {
        bestWeakness = parsed;
      }
    }
  }

  // 3. Highest matching Resistance
  let bestResistance: ParsedRule | null = null;
  for (const rawRes of params.resistances ?? []) {
    const parsed = parseNumericIwrEntry(rawRes);
    if (!parsed) continue;
    if (
      matchesDamageKey(parsed.key, normDmgType, normTraits) &&
      !isBypassedByExceptions(parsed.exceptions, normDmgType, normTraits)
    ) {
      if (!bestResistance || parsed.value > bestResistance.value) {
        bestResistance = parsed;
      }
    }
  }

  const weaknessAdded = bestWeakness?.value ?? 0;
  const resistanceSubtracted = bestResistance?.value ?? 0;
  const finalDamage = Math.max(0, rawDamage + weaknessAdded - resistanceSubtracted);

  const matchedNotes: string[] = [];
  if (bestWeakness) {
    matchedNotes.push(`+${bestWeakness.value} ${bestWeakness.label} Weakness`);
  }
  if (bestResistance) {
    matchedNotes.push(`−${bestResistance.value} ${bestResistance.label} Res`);
  }

  const breakdown =
    matchedNotes.length > 0
      ? `${rawDamage} ${normDmgType} → ${finalDamage} (${matchedNotes.join(", ")})`
      : undefined;

  return {
    rawDamage,
    finalDamage,
    immune: false,
    weaknessAdded,
    resistanceSubtracted,
    matchedNotes,
    breakdown,
  };
}

const KNOWN_EFFECT_CONDITIONS = [
  "Frightened",
  "Sickened",
  "Slowed",
  "Stunned",
  "Drained",
  "Clumsy",
  "Enfeebled",
  "Doomed",
  "Dazzled",
  "Blinded",
  "Deafened",
  "Off-Guard",
  "Prone",
  "Grabbed",
  "Restrained",
  "Immobilized",
  "Paralyzed",
  "Confused",
  "Fleeing",
  "Fatigued",
];

/**
 * Extracts automatic conditions and persistent damage from a PF2e monster attack's
 * `effectNote` (e.g. "plus Grab and 1d6 persistent bleed", "plus Knockdown").
 */
export function parseAttackEffectNote(effectNote?: string): {
  conditions: string[];
  persistentDamage: PersistentDamageSpec[];
} {
  const text = (effectNote ?? "").trim();
  if (!text) return { conditions: [], persistentDamage: [] };

  const conditions: string[] = [];
  const seenCond = new Set<string>();
  const addCond = (c: string) => {
    const key = c.toLowerCase();
    if (!seenCond.has(key)) {
      seenCond.add(key);
      conditions.push(c);
    }
  };

  if (/\bgrab\b/i.test(text) && !/\bgrabbed\b/i.test(text)) {
    addCond("Grabbed");
  }
  if (/\bknockdown\b/i.test(text) || /\btrip\b/i.test(text)) {
    addCond("Prone");
  }

  for (const condName of KNOWN_EFFECT_CONDITIONS) {
    const escaped = condName.replace("-", "[-\\s]");
    const rx = new RegExp(`\\b(${escaped})(?:\\s+(\\d+))?\\b`, "i");
    const m = rx.exec(text);
    if (m) {
      addCond(m[2] ? `${condName} ${m[2]}` : condName);
    }
  }

  const persistentDamage: PersistentDamageSpec[] = [];
  const pdRegex =
    /(\d+(?:d\d+)?(?:\s*[+-]\s*\d+)?)\s+persistent\s+([a-zA-Z]+)/gi;
  let pdMatch: RegExpExecArray | null;
  while ((pdMatch = pdRegex.exec(text)) !== null) {
    const formula = pdMatch[1].replace(/\s+/g, "");
    const rawType = pdMatch[2].trim();
    const damageType = rawType.charAt(0).toUpperCase() + rawType.slice(1).toLowerCase();
    persistentDamage.push({ formula, damageType, flatCheckDc: 15 });
  }

  return { conditions, persistentDamage };
}

/**
 * Determines whether a logged strike/spell/tactical action should apply damage
 * to its target (e.g. missed weapon strikes do NOT apply damage, whereas
 * hit strikes and failed/partially-saved spells do).
 */
export function shouldAutoApplyDamage(params: {
  kind: "weapon_strike" | "spell_attack" | "aoe_save_resolved" | "tactical_action" | "stride";
  degree?: DegreeOfSuccess;
  isSaveBased?: boolean;
}): boolean {
  if (params.kind === "stride") return false;
  if (params.kind === "aoe_save_resolved") return true;
  if (!params.degree) return true;
  if (params.isSaveBased) {
    return params.degree !== "crit_success";
  }
  // Attack roll or tactical action: only hits apply damage
  return params.degree === "success" || params.degree === "crit_success";
}

function mergeCombatantConditions(
  existing: ConditionEntry[],
  incomingRaw: string[]
): { next: ConditionEntry[]; addedLabels: string[] } {
  let next = [...existing];
  const addedLabels: string[] = [];

  for (const raw of incomingRaw) {
    for (const piece of raw.split(",")) {
      const parsed = parseConditionString(piece);
      if (!parsed) continue;
      if (NON_STICKY_TARGET_CONDITIONS.has(parsed.name.toLowerCase())) continue;

      const prevMatch = next.find(
        (x) => x.name.toLowerCase() === parsed.name.toLowerCase()
      );
      // PF2e rule: valued conditions don't stack, take the higher value
      const merged: ConditionEntry =
        prevMatch &&
        prevMatch.value !== undefined &&
        parsed.value !== undefined
          ? {
              ...parsed,
              value: Math.max(prevMatch.value, parsed.value),
              roundsRemaining:
                parsed.roundsRemaining !== undefined && prevMatch.roundsRemaining !== undefined
                  ? Math.max(prevMatch.roundsRemaining, parsed.roundsRemaining)
                  : parsed.roundsRemaining ?? prevMatch.roundsRemaining,
            }
          : parsed;

      next = next.filter((x) => x.name.toLowerCase() !== parsed.name.toLowerCase());
      next.push(merged);
      addedLabels.push(
        merged.value !== undefined ? `${merged.name} ${merged.value}` : merged.name
      );
    }
  }

  return { next, addedLabels };
}

function mergeCombatantPersistentDamage(
  existing: PersistentDamageEntry[],
  incoming: PersistentDamageSpec[]
): { next: PersistentDamageEntry[]; addedLabels: string[] } {
  const next = [...existing];
  const addedLabels: string[] = [];

  for (const spec of incoming) {
    const formula = spec.formula.trim();
    const damageType = spec.damageType.trim();
    if (!formula || !damageType) continue;
    const exists = next.some(
      (p) =>
        p.damageType.toLowerCase() === damageType.toLowerCase() &&
        p.formula.toLowerCase() === formula.toLowerCase()
    );
    if (!exists) {
      next.push({
        id: crypto.randomUUID(),
        formula,
        damageType,
        flatCheckDc: spec.flatCheckDc ?? 15,
      });
      addedLabels.push(`${formula} ${damageType} persistent`);
    }
  }

  return { next, addedLabels };
}

/**
 * Applies typed damage (with automatic PF2e IWR math), sticky conditions,
 * and persistent damage onto a single BattleCombatant.
 */
export function resolveAutoOutcomeForCombatant(params: {
  combatant: BattleCombatant;
  template?: MonsterTemplate;
  rawDamage?: number;
  damageType?: string;
  traits?: string[];
  conditions?: string[];
  persistentDamage?: PersistentDamageSpec[];
  skipIwr?: boolean;
}): {
  updatedCombatant: BattleCombatant;
  iwr: IwrCalculationResult;
  addedConditions: string[];
  addedPersistent: string[];
  summaryText: string;
} {
  const { combatant, template } = params;
  const hasRawDmg =
    params.rawDamage !== undefined &&
    Number.isFinite(params.rawDamage) &&
    params.rawDamage >= 0;

  const iwr: IwrCalculationResult = hasRawDmg
    ? params.skipIwr
      ? {
          rawDamage: Math.round(params.rawDamage!),
          finalDamage: Math.round(params.rawDamage!),
          immune: false,
          weaknessAdded: 0,
          resistanceSubtracted: 0,
          matchedNotes: [],
        }
      : calculateIwrDamage({
          rawDamage: params.rawDamage!,
          damageType: params.damageType,
          traits: params.traits,
          immunities: template?.immunities,
          resistances: template?.resistances,
          weaknesses: template?.weaknesses,
        })
    : {
        rawDamage: 0,
        finalDamage: 0,
        immune: false,
        weaknessAdded: 0,
        resistanceSubtracted: 0,
        matchedNotes: [],
      };

  const nextHp =
    hasRawDmg && combatant.currentHp !== undefined
      ? Math.max(0, combatant.currentHp - iwr.finalDamage)
      : combatant.currentHp;

  const { next: nextConds, addedLabels: addedConditions } =
    mergeCombatantConditions(combatant.activeConditions, params.conditions ?? []);

  const { next: nextPersistent, addedLabels: addedPersistent } =
    mergeCombatantPersistentDamage(
      combatant.persistentDamage ?? [],
      params.persistentDamage ?? []
    );

  const updatedCombatant: BattleCombatant = {
    ...combatant,
    currentHp: nextHp,
    isDefeated:
      combatant.side === "npc" && nextHp !== undefined
        ? nextHp <= 0
        : combatant.isDefeated,
    activeConditions: nextConds,
    persistentDamage: nextPersistent,
  };

  const summaryParts: string[] = [];
  if (hasRawDmg) {
    if (iwr.breakdown) {
      summaryParts.push(iwr.breakdown);
    } else if (iwr.finalDamage > 0) {
      summaryParts.push(
        `-${iwr.finalDamage}${params.damageType ? ` ${normalizeDamageType(params.damageType)}` : ""} HP`
      );
    }
  }
  if (addedConditions.length > 0) {
    summaryParts.push(addedConditions.join(", "));
  }
  if (addedPersistent.length > 0) {
    summaryParts.push(addedPersistent.join(", "));
  }

  return {
    updatedCombatant,
    iwr,
    addedConditions,
    addedPersistent,
    summaryText:
      summaryParts.length > 0
        ? `${combatant.name}: ${summaryParts.join(" · ")}`
        : `${combatant.name}: no change`,
  };
}

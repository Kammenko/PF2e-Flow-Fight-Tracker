import type { DegreeOfSuccess, ShieldState } from "../../core/types";

export interface TurnEconomyState {
  actionsUsed: [boolean, boolean, boolean];
  reactionUsed: boolean;
  attacksThisTurn: number;
}

export function createFreshTurnEconomy(): TurnEconomyState {
  return {
    actionsUsed: [false, false, false],
    reactionUsed: false,
    attacksThisTurn: 0,
  };
}

export function spendActionPips(
  actionsUsed: [boolean, boolean, boolean],
  count: number
): [boolean, boolean, boolean] {
  const next: [boolean, boolean, boolean] = [...actionsUsed];
  let remaining = Math.max(0, count);
  for (let i = 0; i < 3 && remaining > 0; i++) {
    if (!next[i]) {
      next[i] = true;
      remaining -= 1;
    }
  }
  return next;
}

export function toggleActionPip(
  actionsUsed: [boolean, boolean, boolean],
  index: 0 | 1 | 2
): [boolean, boolean, boolean] {
  const next: [boolean, boolean, boolean] = [...actionsUsed];
  next[index] = !next[index];
  return next;
}

export interface MapOptions {
  hasFlurryEdge?: boolean;
  level?: number;
}

/**
 * Returns [1st, 2nd, 3rd+] Strike attack bonuses accounting for Agile (-4/-8),
 * Standard (-5/-10), and Ranger Flurry Edge (-3/-6 or -2/-4 Agile; Lv 17+ -2/-4 or -1/-2).
 */
export function computeMapTiers(
  attackBonus: number,
  isAgile = false,
  options?: MapOptions
): [number, number, number] {
  let step = isAgile ? 4 : 5;
  if (options?.hasFlurryEdge) {
    const masterful = (options.level ?? 1) >= 17;
    if (masterful) {
      step = isAgile ? 1 : 2;
    } else {
      step = isAgile ? 2 : 3;
    }
  }
  return [attackBonus, attackBonus - step, attackBonus - step * 2];
}

export function getMapStepLabel(isAgile = false, options?: MapOptions): string {
  const [first, second, third] = computeMapTiers(0, isAgile, options);
  const d1 = second - first;
  const d2 = third - first;
  if (options?.hasFlurryEdge) {
    return isAgile ? `Flurry Agile (${d1}/${d2})` : `Flurry (${d1}/${d2})`;
  }
  return isAgile ? `Agile (${d1}/${d2})` : `MAP (${d1}/${d2})`;
}

/**
 * Computes the next attacksThisTurn count, honoring:
 * - Reactions never increment MAP
 * - Non-attack actions never increment MAP
 * - Exacting Strike / skipMapOnMiss: Fail / Crit Fail does NOT increment MAP
 * - Multi-attack feats (e.g. Vicious Swing / Double Slice): increment by mapIncrement (e.g. +2)
 */
export function computeNextAttacksThisTurn(params: {
  currentAttacks: number;
  degree: DegreeOfSuccess;
  isReaction: boolean;
  hasAttackTrait: boolean;
  skipMapOnMiss?: boolean;
  mapIncrement?: number;
}): number {
  const {
    currentAttacks,
    degree,
    isReaction,
    hasAttackTrait,
    skipMapOnMiss = false,
    mapIncrement = 1,
  } = params;

  if (isReaction || !hasAttackTrait) return currentAttacks;
  if (skipMapOnMiss && (degree === "fail" || degree === "crit_fail")) {
    return currentAttacks;
  }
  return currentAttacks + Math.max(0, mapIncrement);
}

export function getActiveMapTierIndex(attacksThisTurn: number): 0 | 1 | 2 {
  if (attacksThisTurn <= 0) return 0;
  if (attacksThisTurn === 1) return 1;
  return 2;
}

export function formatSignedBonus(bonus: number): string {
  return bonus >= 0 ? `+${bonus}` : String(bonus);
}

export function computeShieldBlock(
  incomingDamage: number,
  hardness: number
): { prevented: number; overflow: number } {
  const safeIncoming = Math.max(0, Math.floor(incomingDamage));
  const safeHardness = Math.max(0, Math.floor(hardness));
  const prevented = Math.min(safeIncoming, safeHardness);
  const overflow = Math.max(0, safeIncoming - safeHardness);
  return { prevented, overflow };
}

export function isShieldBroken(shield: ShieldState): boolean {
  return shield.currentHp <= shield.brokenThreshold;
}

export function parseSpellActionCost(
  spellActions?: string,
  variantActions?: string
): 1 | 2 | 3 {
  const source = (variantActions ?? spellActions ?? "").trim();
  if (source.startsWith("1") && !source.includes("to")) return 1;
  if (source.startsWith("3")) return 3;
  if (source.startsWith("2")) return 2;
  // Variable-action spells default to 2 unless a variant is explicitly picked
  return 2;
}

export const ATTACK_TRAIT_TACTICAL_IDS = new Set(["trip", "grapple", "shove"]);

export const SHIELD_PRESETS: ShieldState[] = [
  { name: "Steel Shield", hardness: 5, maxHp: 20, currentHp: 20, brokenThreshold: 10 },
  { name: "Wooden Shield", hardness: 3, maxHp: 12, currentHp: 12, brokenThreshold: 6 },
  { name: "Buckler", hardness: 3, maxHp: 6, currentHp: 6, brokenThreshold: 3 },
  { name: "Sturdy Shield (Minor)", hardness: 8, maxHp: 64, currentHp: 64, brokenThreshold: 32 },
];

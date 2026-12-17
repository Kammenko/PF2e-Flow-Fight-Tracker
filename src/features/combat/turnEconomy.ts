import type { ShieldState } from "../../core/types";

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

/**
 * Returns [1st, 2nd, 3rd+] Strike attack bonuses accounting for Agile (-4/-8)
 * vs Standard (-5/-10) Multiple Attack Penalty.
 */
export function computeMapTiers(
  attackBonus: number,
  isAgile = false
): [number, number, number] {
  const step = isAgile ? 4 : 5;
  return [attackBonus, attackBonus - step, attackBonus - step * 2];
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

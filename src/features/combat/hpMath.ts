export type DamageModifier = "half" | "double" | { offset: number };

/**
 * Applies PF2e quick HP / damage math modifiers:
 * - "half": floor(base / 2) for resistances or successful basic saves
 * - "double": base * 2 for crits or weaknesses
 * - { offset }: adds/subtracts resistance (-R) or weakness (+W), clamped to >= 0
 */
export function applyDamageModifier(base: number, mod: DamageModifier): number {
  const safeBase = Number.isFinite(base) ? Math.max(0, Math.round(base)) : 0;
  if (mod === "half") {
    return Math.floor(safeBase / 2);
  }
  if (mod === "double") {
    return safeBase * 2;
  }
  return Math.max(0, Math.round(safeBase + mod.offset));
}

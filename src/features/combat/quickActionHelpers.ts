import type { TokenRef } from "../../core/types";
import type {
  ConnectorActionAttackSpec,
  ConnectorActionSaveSpec,
  ConnectorCommand,
  ConnectorCommandResult,
  ConnectorDamageEntry,
} from "../connector/types.ts";

export const QUICK_DAMAGE_TYPES = [
  "slashing",
  "piercing",
  "bludgeoning",
  "fire",
  "cold",
  "electricity",
  "acid",
  "sonic",
  "force",
  "mental",
  "poison",
  "vitality",
  "void",
  "spirit",
  "bleed",
] as const;

export interface QuickDamageDraft {
  id: string;
  amount: string;
  type: string;
}

export interface QuickTargetOption {
  /** Hub combatantId (in Hub mode) or tokenId/combatantId (in standalone mode). */
  id: string;
  name: string;
  kind: "pc" | "creature" | "hazard";
  linkedTokenId?: string;
  isOwnedByMe?: boolean;
  isDefeated?: boolean;
}

export interface CapturedAreaTargetSplit {
  enemies: QuickTargetOption[];
  allies: QuickTargetOption[];
  unmatchedTokens: Array<{ tokenId: string; name: string }>;
}

/**
 * Maps OBR tokens caught inside a placed AoE shape to fight combatants,
 * separating enemies (auto-added to "In the area") from allies/PCs
 * (shown in the subtle "Also in the area" note with 1-tap Include).
 */
export function splitCapturedTargets(params: {
  caughtTokens: TokenRef[];
  combatants: QuickTargetOption[];
  actorId?: string | null;
  actorTokenId?: string | null;
}): CapturedAreaTargetSplit {
  const { caughtTokens, combatants, actorId, actorTokenId } = params;
  const byTokenId = new Map<string, QuickTargetOption>();
  const byLowerName = new Map<string, QuickTargetOption[]>();

  for (const c of combatants) {
    if (c.linkedTokenId) {
      byTokenId.set(c.linkedTokenId, c);
    }
    const key = c.name.trim().toLowerCase();
    const bucket = byLowerName.get(key) ?? [];
    bucket.push(c);
    byLowerName.set(key, bucket);
  }

  const enemies: QuickTargetOption[] = [];
  const allies: QuickTargetOption[] = [];
  const unmatchedTokens: Array<{ tokenId: string; name: string }> = [];
  const seenCombatantIds = new Set<string>();

  for (const tok of caughtTokens) {
    if (actorTokenId && tok.id === actorTokenId) {
      continue;
    }
    let matched = byTokenId.get(tok.id);
    if (!matched) {
      const candidates = byLowerName.get(tok.name.trim().toLowerCase()) ?? [];
      matched = candidates.find((c) => !seenCombatantIds.has(c.id)) ?? candidates[0];
    }

    if (!matched) {
      unmatchedTokens.push({ tokenId: tok.id, name: tok.name });
      continue;
    }
    if (actorId && matched.id === actorId) {
      continue;
    }
    if (seenCombatantIds.has(matched.id)) {
      continue;
    }
    seenCombatantIds.add(matched.id);

    if (matched.kind === "pc") {
      allies.push(matched);
    } else {
      enemies.push(matched);
    }
  }

  return { enemies, allies, unmatchedTokens };
}

export function normalizeDamageDrafts(
  rows: Array<{ amount: string | number; type: string }>
): ConnectorDamageEntry[] {
  const out: ConnectorDamageEntry[] = [];
  for (const row of rows) {
    const num =
      typeof row.amount === "number"
        ? row.amount
        : Number(String(row.amount).trim());
    if (!Number.isFinite(num) || num <= 0) continue;
    const type = String(row.type || "untyped").trim().toLowerCase() || "untyped";
    out.push({ amount: Math.round(num), type });
  }
  return out;
}

export interface BuildReportActionInput {
  mode: "strike" | "spell" | "area";
  fightId: string;
  actorId: string;
  name: string;
  damageRows: Array<{ amount: string | number; type: string }>;
  targets: string[];
  /** For `spell` mode: choose whether the spell resolves via a Save or a Spell Attack roll. */
  spellResolution?: "save" | "attack";
  save?: {
    type: "reflex" | "fortitude" | "will";
    dc: string | number;
    basic: boolean;
  };
  attack?: {
    die: string | number;
    total: string | number;
  };
}

export type BuildReportActionResult =
  | {
      ok: true;
      command: Extract<ConnectorCommand, { type: "REPORT_ACTION" }>;
    }
  | {
      ok: false;
      error: string;
    };

/**
 * Validates and constructs a Hub-compliant `REPORT_ACTION` command matching
 * `Hub/docs/owlbear-integration.md` (lines 243-258).
 */
export function buildReportActionCommand(
  input: BuildReportActionInput
): BuildReportActionResult {
  const fightId = input.fightId.trim();
  const actorId = input.actorId.trim();
  if (!fightId) {
    return { ok: false, error: "No active Hub fight selected." };
  }
  if (!actorId) {
    return { ok: false, error: "Could not determine your acting combatant." };
  }

  const targets = Array.from(
    new Set(input.targets.map((t) => t.trim()).filter(Boolean))
  );
  if (targets.length === 0) {
    return {
      ok: false,
      error:
        input.mode === "area"
          ? "Draw the area on the map or add at least one target."
          : "Pick a target on the map or from the list first.",
    };
  }

  const damage = normalizeDamageDrafts(input.damageRows);
  const name =
    input.name.trim() ||
    (input.mode === "strike"
      ? "Strike"
      : input.mode === "spell"
      ? "Spell"
      : "Area Effect");

  const usesSave =
    input.mode === "area" ||
    (input.mode === "spell" && (input.spellResolution ?? "save") === "save");

  if (usesSave) {
    const dcNum = Number(input.save?.dc);
    if (!Number.isFinite(dcNum) || dcNum <= 0) {
      return { ok: false, error: "Enter a valid Save DC." };
    }
    const save: ConnectorActionSaveSpec = {
      type: input.save?.type ?? "reflex",
      dc: Math.round(dcNum),
      basic: input.save?.basic !== false,
    };
    return {
      ok: true,
      command: {
        type: "REPORT_ACTION",
        fightId,
        actorId,
        name,
        damage,
        save,
        targets,
      },
    };
  }

  const dieNum = Number(input.attack?.die);
  const totalNum = Number(input.attack?.total);
  if (!Number.isFinite(totalNum)) {
    return { ok: false, error: "Enter your Attack total." };
  }
  const safeDie =
    Number.isFinite(dieNum) && dieNum >= 1 && dieNum <= 20
      ? Math.round(dieNum)
      : 10;
  const attack: ConnectorActionAttackSpec = {
    die: safeDie,
    total: Math.round(totalNum),
  };

  return {
    ok: true,
    command: {
      type: "REPORT_ACTION",
      fightId,
      actorId,
      name,
      damage,
      attack,
      targets: input.mode === "strike" ? [targets[0]] : targets,
    },
  };
}

export function formatReportActionError(result: ConnectorCommandResult): string {
  if (result.code === "UNSUPPORTED_COMMAND") {
    return "Hub hasn't enabled REPORT_ACTION yet (coming in Hub Step 6-7). Your action is still filled in here.";
  }
  if (result.code === "NETWORK_ERROR") {
    return "Couldn't reach Hub — your action is still here. Try sending again.";
  }
  return result.error || result.code || "Unable to send action to Hub.";
}

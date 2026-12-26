import type {
  ActiveBattleState,
  BattleCombatant,
  HubCombatantInput,
  HubSyncBattlePayload,
  HubUpdateCombatantPayload,
} from "../../core/types";
import { normalizeConditions } from "../combat/conditions.ts";
import { DEFAULT_BATTLE_VISIBILITY } from "./battleEngine.ts";

function findMatchingExisting(
  existing: BattleCombatant[],
  incoming: Pick<HubCombatantInput, "externalId" | "id" | "linkedTokenId" | "name">,
  usedIds: Set<string>
): BattleCombatant | undefined {
  if (incoming.externalId) {
    const m = existing.find(
      (c) => !usedIds.has(c.id) && c.externalId === incoming.externalId
    );
    if (m) return m;
  }
  if (incoming.id) {
    const m = existing.find((c) => !usedIds.has(c.id) && c.id === incoming.id);
    if (m) return m;
  }
  if (incoming.linkedTokenId) {
    const m = existing.find(
      (c) => !usedIds.has(c.id) && c.linkedTokenId === incoming.linkedTokenId
    );
    if (m) return m;
  }
  if (incoming.name) {
    const lower = incoming.name.trim().toLowerCase();
    const m = existing.find(
      (c) => !usedIds.has(c.id) && c.name.trim().toLowerCase() === lower
    );
    if (m) return m;
  }
  return undefined;
}

function safeFiniteInt(value: unknown, fallback: number): number {
  if (value === null || value === undefined || value === "") return fallback;
  const n = Number(value);
  return Number.isFinite(n) ? Math.round(n) : fallback;
}

/**
 * Syncs full live battle state pushed from an external Campaign Hub (Django/React)
 * while preserving existing OBR map links (`linkedTokenId`, `plannedPosition`,
 * `tokenSnapshot`, `expendedAbilityUses`, and visibility toggles).
 */
export function applyHubSyncBattleState(
  existingBattle: ActiveBattleState | null,
  payload: HubSyncBattlePayload,
  fallbackSessionId = "hub-session"
): ActiveBattleState {
  const prevCombatants = existingBattle?.combatants ?? [];
  const usedIds = new Set<string>();

  const nextCombatants: BattleCombatant[] = payload.combatants.map((inc, idx) => {
    const matched = findMatchingExisting(prevCombatants, inc, usedIds);
    if (matched) usedIds.add(matched.id);

    const maxHp = Math.max(
      1,
      safeFiniteInt(inc.maxHp, matched?.maxHp ?? 20)
    );
    const currentHp = Math.max(
      0,
      Math.min(maxHp, safeFiniteInt(inc.currentHp, matched?.currentHp ?? maxHp))
    );
    const ac = Math.max(1, safeFiniteInt(inc.ac, matched?.ac ?? 15));
    const initiative =
      inc.initiative === undefined
        ? matched?.initiative ?? null
        : inc.initiative === null
        ? null
        : Number.isFinite(Number(inc.initiative))
        ? Math.round(Number(inc.initiative))
        : matched?.initiative ?? null;

    const side = inc.side ?? matched?.side ?? "npc";

    return {
      id: matched?.id ?? inc.id ?? `hub-${idx}-${crypto.randomUUID().slice(0, 6)}`,
      externalId: inc.externalId ?? matched?.externalId,
      side,
      name: inc.name?.trim() || matched?.name || `Combatant ${idx + 1}`,
      characterKey: inc.characterKey ?? matched?.characterKey,
      monsterTemplateId: inc.monsterTemplateId ?? matched?.monsterTemplateId,
      linkedTokenId: inc.linkedTokenId ?? matched?.linkedTokenId,
      plannedPosition: matched?.plannedPosition,
      tokenSnapshot: matched?.tokenSnapshot,
      initiative,
      initiativeBonus: safeFiniteInt(
        inc.initiativeBonus,
        matched?.initiativeBonus ?? 0
      ),
      ac,
      maxHp,
      currentHp,
      fortitude:
        inc.fortitude !== undefined
          ? safeFiniteInt(inc.fortitude, 0)
          : matched?.fortitude,
      reflex:
        inc.reflex !== undefined ? safeFiniteInt(inc.reflex, 0) : matched?.reflex,
      will: inc.will !== undefined ? safeFiniteInt(inc.will, 0) : matched?.will,
      activeConditions:
        inc.conditions !== undefined
          ? normalizeConditions(inc.conditions)
          : matched?.activeConditions ?? [],
      persistentDamage: matched?.persistentDamage ?? [],
      isHiddenFromPlayers:
        inc.isHidden !== undefined
          ? Boolean(inc.isHidden)
          : matched?.isHiddenFromPlayers ?? false,
      isDefeated:
        inc.isDefeated !== undefined
          ? Boolean(inc.isDefeated)
          : side === "npc"
          ? currentHp <= 0
          : matched?.isDefeated ?? false,
      expendedAbilityUses: matched?.expendedAbilityUses ?? {},
    };
  });

  let activeTurnIndex = existingBattle?.activeTurnIndex ?? 0;
  if (payload.activeTurnExternalId) {
    const idx = nextCombatants.findIndex(
      (c) => c.externalId === payload.activeTurnExternalId
    );
    if (idx >= 0) activeTurnIndex = idx;
  } else if (payload.activeTurnName) {
    const lower = payload.activeTurnName.trim().toLowerCase();
    const idx = nextCombatants.findIndex(
      (c) => c.name.trim().toLowerCase() === lower
    );
    if (idx >= 0) activeTurnIndex = idx;
  } else if (
    payload.activeTurnIndex !== undefined &&
    Number.isFinite(payload.activeTurnIndex)
  ) {
    activeTurnIndex = Math.round(payload.activeTurnIndex);
  }

  activeTurnIndex =
    nextCombatants.length > 0
      ? Math.max(0, Math.min(nextCombatants.length - 1, activeTurnIndex))
      : 0;

  return {
    id: "current",
    encounterId: existingBattle?.encounterId,
    fightSessionId: existingBattle?.fightSessionId ?? fallbackSessionId,
    name: payload.name?.trim() || existingBattle?.name || "Hub Encounter",
    status: "active",
    round: Math.max(1, safeFiniteInt(payload.round, existingBattle?.round ?? 1)),
    activeTurnIndex,
    combatants: nextCombatants,
    visibility: existingBattle?.visibility ?? { ...DEFAULT_BATTLE_VISIBILITY },
    updatedAt: Date.now(),
  };
}

/**
 * Patches a single combatant in real time from an external Hub update.
 */
export function applyHubUpdateCombatant(
  battle: ActiveBattleState,
  patch: HubUpdateCombatantPayload
): ActiveBattleState {
  const used = new Set<string>();
  const target = findMatchingExisting(
    battle.combatants,
    {
      externalId: patch.externalId,
      id: patch.id,
      linkedTokenId: patch.linkedTokenId,
      name: patch.name ?? "",
    },
    used
  );
  if (!target) return battle;

  const nextCombatants = battle.combatants.map((c) => {
    if (c.id !== target.id) return c;
    const maxHp =
      patch.maxHp !== undefined
        ? Math.max(1, safeFiniteInt(patch.maxHp, c.maxHp ?? 20))
        : c.maxHp;
    const currentHp =
      patch.currentHp !== undefined && maxHp !== undefined
        ? Math.max(0, Math.min(maxHp, safeFiniteInt(patch.currentHp, c.currentHp ?? maxHp)))
        : patch.currentHp !== undefined
        ? Math.max(0, safeFiniteInt(patch.currentHp, c.currentHp ?? 0))
        : maxHp !== undefined && c.currentHp !== undefined
        ? Math.min(maxHp, c.currentHp)
        : c.currentHp;
    const ac =
      patch.ac !== undefined ? Math.max(1, safeFiniteInt(patch.ac, c.ac ?? 15)) : c.ac;
    const initiative =
      patch.initiative === undefined
        ? c.initiative
        : patch.initiative === null
        ? null
        : Number.isFinite(Number(patch.initiative))
        ? Math.round(Number(patch.initiative))
        : c.initiative;

    return {
      ...c,
      ac,
      maxHp,
      currentHp,
      initiative,
      activeConditions:
        patch.conditions !== undefined
          ? normalizeConditions(patch.conditions)
          : c.activeConditions,
      isHiddenFromPlayers:
        patch.isHidden !== undefined
          ? Boolean(patch.isHidden)
          : c.isHiddenFromPlayers,
      isDefeated:
        patch.isDefeated !== undefined
          ? Boolean(patch.isDefeated)
          : c.side === "npc" && currentHp !== undefined
          ? currentHp <= 0
          : c.isDefeated,
    };
  });

  return {
    ...battle,
    combatants: nextCombatants,
    updatedAt: Date.now(),
  };
}

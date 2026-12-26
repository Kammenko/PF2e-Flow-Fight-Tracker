import type { BattleCombatant, TokenRef } from "./types";
import { parseConditionString } from "../features/combat/conditions.ts";

export interface RealtimeChunkEnvelope {
  batchId: string;
  index: number;
  total: number;
  data: string;
}

/**
 * Applies damage & conditions to a single matched combatant:
 * - Matches by linkedTokenId first (exact).
 * - Only falls back to the first matching targetName when tokenId is absent or unmatched.
 * - Ignores non-finite / NaN damage so HP can never become NaN.
 */
export function applyBattleOutcomeToCombatants(
  combatants: BattleCombatant[],
  params: {
    tokenId?: string;
    targetName?: string;
    damage?: number;
    conditions?: string[];
  }
): { combatants: BattleCombatant[]; matchedCombatant: BattleCombatant | null } {
  let targetIndex = -1;
  if (params.tokenId) {
    targetIndex = combatants.findIndex((c) => c.linkedTokenId === params.tokenId);
  }
  if (targetIndex < 0 && params.targetName) {
    const lower = params.targetName.trim().toLowerCase();
    targetIndex = combatants.findIndex(
      (c) => c.name.trim().toLowerCase() === lower
    );
  }
  if (targetIndex < 0) {
    return { combatants, matchedCombatant: null };
  }

  const validDamage =
    params.damage !== undefined &&
    Number.isFinite(params.damage) &&
    params.damage >= 0
      ? Math.round(params.damage)
      : undefined;

  let updatedCombatant: BattleCombatant | null = null;
  const nextCombatants = combatants.map((c, idx) => {
    if (idx !== targetIndex) return c;
    const nextHp =
      validDamage !== undefined && c.currentHp !== undefined
        ? Math.max(0, c.currentHp - validDamage)
        : c.currentHp;
    let nextConds = [...c.activeConditions];
    for (const raw of params.conditions ?? []) {
      for (const piece of raw.split(",")) {
        const parsed = parseConditionString(piece);
        if (!parsed) continue;
        nextConds = nextConds.filter(
          (x) => x.name.toLowerCase() !== parsed.name.toLowerCase()
        );
        nextConds.push(parsed);
      }
    }
    updatedCombatant = {
      ...c,
      currentHp: nextHp,
      isDefeated:
        c.side === "npc" && nextHp !== undefined ? nextHp <= 0 : c.isDefeated,
      activeConditions: nextConds,
    };
    return updatedCombatant;
  });

  return { combatants: nextCombatants, matchedCombatant: updatedCombatant };
}

/**
 * Strips oversized inline data:image/* URIs (> 2 KB) before Realtime broadcast
 * so TOKENS_STATE never blows past Supabase's 250 KB Free-tier broadcast limit.
 */
export function sanitizeTokensForRealtime(tokens: TokenRef[]): TokenRef[] {
  const cleanUrl = (url?: string): string | undefined => {
    if (!url) return undefined;
    if (url.startsWith("data:") && url.length > 2048) return undefined;
    return url;
  };
  return tokens.map((t) => ({
    ...t,
    imageUrl: cleanUrl(t.imageUrl),
    tokenSnapshot: t.tokenSnapshot
      ? {
          ...t.tokenSnapshot,
          imageUrl: cleanUrl(t.tokenSnapshot.imageUrl),
        }
      : undefined,
  }));
}

export function chunkPayloadForRealtime(
  batchId: string,
  payload: unknown,
  maxChunkChars = 140_000
): RealtimeChunkEnvelope[] {
  const serialized = JSON.stringify(payload);
  const safeSize = Math.max(512, maxChunkChars);
  const total = Math.max(1, Math.ceil(serialized.length / safeSize));
  const chunks: RealtimeChunkEnvelope[] = [];
  for (let i = 0; i < total; i++) {
    chunks.push({
      batchId,
      index: i,
      total,
      data: serialized.slice(i * safeSize, (i + 1) * safeSize),
    });
  }
  return chunks;
}

export function reassembleRealtimeChunks<T>(
  buffer: Map<string, string[]>,
  envelope: RealtimeChunkEnvelope
): T | null {
  if (!envelope || typeof envelope.batchId !== "string" || envelope.total < 1) {
    return null;
  }
  if (envelope.total === 1) {
    try {
      return JSON.parse(envelope.data) as T;
    } catch {
      return null;
    }
  }
  const arr = buffer.get(envelope.batchId) ?? new Array<string>(envelope.total);
  arr[envelope.index] = envelope.data;
  buffer.set(envelope.batchId, arr);

  // Evict stale incomplete batches if map grows
  if (buffer.size > 16) {
    const oldest = buffer.keys().next().value;
    if (oldest && oldest !== envelope.batchId) buffer.delete(oldest);
  }

  let received = 0;
  for (let i = 0; i < envelope.total; i++) {
    if (typeof arr[i] === "string") received++;
  }
  if (received < envelope.total) return null;

  buffer.delete(envelope.batchId);
  try {
    return JSON.parse(arr.join("")) as T;
  } catch {
    return null;
  }
}

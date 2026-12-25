import type {
  ActiveBattleState,
  BattleCombatant,
  BattleVisibilitySettings,
  CharacterSheet,
  ConditionEntry,
  CreatureSize,
  MonsterAttackEntry,
  MonsterTemplate,
  PlayerBattleCombatantView,
  PlayerBattleSnapshot,
} from "../../core/types";
import { normalizeConditions } from "../combat/conditions.ts";
import { DEFAULT_BATTLE_VISIBILITY } from "../battle/battleEngine.ts";
import type {
  ConnectorCombatant,
  ConnectorCommand,
  ConnectorFightState,
  ConnectorMapPlacement,
  ConnectorStatblock,
  ConnectorStatblockIwrEntry,
} from "./types.ts";

const SPECIAL_CONDITION_LABELS: Record<string, string> = {
  "off-guard": "Off-Guard",
  "shield raised": "Shield Raised",
  "persistent damage": "Persistent Damage",
};

export function toConnectorConditionKey(name: string): string {
  return name.trim().toLowerCase();
}

export function fromConnectorConditionKey(key: string): string {
  const lower = key.trim().toLowerCase();
  if (SPECIAL_CONDITION_LABELS[lower]) return SPECIAL_CONDITION_LABELS[lower];
  return lower
    .split(/(\s|-)/)
    .map((part) =>
      part === " " || part === "-" || !part
        ? part
        : part[0].toUpperCase() + part.slice(1)
    )
    .join("");
}

export function connectorConditionsToEntries(
  dict: Record<string, number | null> | undefined
): ConditionEntry[] {
  if (!dict || typeof dict !== "object") return [];
  const entries: ConditionEntry[] = [];
  for (const [rawKey, rawVal] of Object.entries(dict)) {
    const cleanKey = rawKey.trim();
    if (!cleanKey) continue;
    const entry: ConditionEntry = {
      name: fromConnectorConditionKey(cleanKey),
    };
    if (typeof rawVal === "number" && Number.isFinite(rawVal)) {
      entry.value = Math.round(rawVal);
    }
    entries.push(entry);
  }
  return entries;
}

export function entriesToConnectorConditions(
  entries: Array<string | ConditionEntry> | undefined
): Record<string, number | null> {
  const normalized = normalizeConditions(entries);
  const out: Record<string, number | null> = {};
  for (const entry of normalized) {
    const key = toConnectorConditionKey(entry.name);
    if (!key) continue;
    out[key] =
      typeof entry.value === "number" && Number.isFinite(entry.value)
        ? Math.round(entry.value)
        : null;
  }
  return out;
}

export function diffConditionCommands(
  fightId: string,
  combatantId: string,
  prevEntries: Array<string | ConditionEntry> | undefined,
  nextEntries: Array<string | ConditionEntry> | undefined
): ConnectorCommand[] {
  const prevMap = entriesToConnectorConditions(prevEntries);
  const nextMap = entriesToConnectorConditions(nextEntries);
  const cmds: ConnectorCommand[] = [];

  for (const [key, nextVal] of Object.entries(nextMap)) {
    if (!(key in prevMap) || prevMap[key] !== nextVal) {
      cmds.push({
        type: "SET_CONDITION",
        fightId,
        combatantId,
        name: key,
        value: nextVal,
      });
    }
  }

  for (const key of Object.keys(prevMap)) {
    if (!(key in nextMap)) {
      cmds.push({
        type: "REMOVE_CONDITION",
        fightId,
        combatantId,
        name: key,
      });
    }
  }

  return cmds;
}

function formatIwrEntryForDamageEngine(entry: ConnectorStatblockIwrEntry): string {
  const typeLabel = entry.type.replace(/-/g, " ").trim();
  const base = `${typeLabel} ${Math.round(entry.value)}`;
  const exceptions = (entry.exceptions ?? [])
    .map((e) => e.replace(/-/g, " ").trim())
    .filter(Boolean);
  if (exceptions.length > 0) {
    return `${base} (except ${exceptions.join(", ")})`;
  }
  return base;
}

function inferSizeFromTraits(traits: string[]): CreatureSize {
  const lower = new Set(traits.map((t) => t.trim().toLowerCase()));
  if (lower.has("tiny")) return "tiny";
  if (lower.has("small")) return "small";
  if (lower.has("large")) return "large";
  if (lower.has("huge")) return "huge";
  if (lower.has("gargantuan")) return "gargantuan";
  return "medium";
}

export function connectorStatblockTemplateId(combatantId: string): string {
  return `connector-sb:${combatantId}`;
}

/**
 * Converts a GM-only `pf2e-battle-connector/v1` statblock JSON (with structured
 * Foundry IWR) into PF2e Flow's `MonsterTemplate` so automatic IWR damage math
 * and GM NPC piloting work out of the box with zero regex parsing.
 */
export function connectorStatblockToMonsterTemplate(
  sb: ConnectorStatblock
): MonsterTemplate {
  const id = connectorStatblockTemplateId(sb.combatantId);
  const traits = Array.isArray(sb.traits) ? sb.traits : [];

  const attacks: MonsterAttackEntry[] = (sb.strikes ?? []).map((st, idx) => {
    const stTraits = (st.traits ?? []).map((t) => String(t));
    const lowerTraits = stTraits.map((t) => t.toLowerCase());
    return {
      id: `${id}-atk-${idx}`,
      name: st.name,
      attackBonus: Math.round(st.attackBonus ?? 0),
      damageFormula: st.damageFormula || "1d6",
      damageType: st.damageType || "bludgeoning",
      isRanged: lowerTraits.some(
        (t) => t.includes("range") || t.includes("thrown") || t.includes("reload")
      ),
      isAgile: lowerTraits.includes("agile"),
      traits: stTraits,
      effectNote: st.effectNote ?? undefined,
    };
  });

  const immunities = (sb.iwr?.immunities ?? [])
    .map((i) => i.replace(/-/g, " ").trim())
    .filter(Boolean);
  const weaknesses = (sb.iwr?.weaknesses ?? [])
    .filter((w) => w && typeof w.value === "number" && w.value > 0)
    .map(formatIwrEntryForDamageEngine);
  const resistances = (sb.iwr?.resistances ?? [])
    .filter((r) => r && typeof r.value === "number" && r.value > 0)
    .map(formatIwrEntryForDamageEngine);

  // Hazards may have hardness: model as "all damage <hardness>" resistance if not already present
  if (
    typeof sb.hardness === "number" &&
    sb.hardness > 0 &&
    !resistances.some((r) => r.toLowerCase().startsWith("all damage"))
  ) {
    resistances.unshift(`all damage ${Math.round(sb.hardness)}`);
  }

  const firstSpellWithDc = (sb.spells ?? []).find(
    (s) => typeof s.dc === "number" && s.dc > 0
  );
  const firstSpellWithAtk = (sb.spells ?? []).find(
    (s) => typeof s.attackBonus === "number"
  );

  return {
    id,
    slug: `connector-${sb.combatantId}`,
    name: sb.name,
    level: Math.round(sb.level ?? 0),
    size: inferSizeFromTraits(traits),
    traits,
    ac: Math.round(sb.ac ?? 10),
    maxHp: Math.max(0, Math.round(sb.hpMax ?? 0)),
    fortitude: Math.round(sb.saves?.fortitude ?? 0),
    reflex: Math.round(sb.saves?.reflex ?? 0),
    will: Math.round(sb.saves?.will ?? 0),
    perception: Math.round(sb.perception ?? 0),
    speed: sb.speed || "25 feet",
    immunities,
    weaknesses,
    resistances,
    attacks,
    spellDc: firstSpellWithDc?.dc ?? undefined,
    spellAttack: firstSpellWithAtk?.attackBonus ?? undefined,
    spells: (sb.spells ?? []).map((s) => ({
      name: s.name,
      rank: typeof s.rank === "number" ? s.rank : 1,
      notes: s.description ?? undefined,
    })),
    abilities: (sb.abilities ?? []).map((ab) => ({
      name: ab.name,
      actions: ab.actions ?? undefined,
      description: ab.description ?? "",
    })),
    source: "imported",
    updatedAt: Date.now(),
  };
}

function findMatchingCharacter(
  c: ConnectorCombatant,
  characters: CharacterSheet[]
): CharacterSheet | undefined {
  if (c.kind !== "pc") return undefined;
  if (c.characterId) {
    const byKey = characters.find(
      (ch) =>
        ch.characterKey === c.characterId ||
        ch.id === c.characterId ||
        (ch.sourceUrl && ch.sourceUrl.includes(`id=${c.characterId}`))
    );
    if (byKey) return byKey;
  }
  const lowerName = c.name.trim().toLowerCase();
  return characters.find((ch) => ch.name.trim().toLowerCase() === lowerName);
}

/**
 * Adapts a GM `ConnectorFightState` into PF2e Flow's `ActiveBattleState`,
 * preserving local OBR token links, saved map placements, and statblock templates.
 */
export function connectorStateToGmActiveBattle(
  state: ConnectorFightState,
  ctx: {
    existingBattle: ActiveBattleState | null;
    placements: Record<string, ConnectorMapPlacement>;
    characters: CharacterSheet[];
    statblockTemplates: Record<string, MonsterTemplate>;
    fightSessionId: string;
    visibility?: BattleVisibilitySettings;
  }
): ActiveBattleState | null {
  if (state.phase === "free_roam") {
    return null;
  }

  const existingByExternal = new Map<string, BattleCombatant>();
  if (ctx.existingBattle) {
    for (const c of ctx.existingBattle.combatants) {
      existingByExternal.set(c.externalId ?? c.id, c);
    }
  }

  const combatants: BattleCombatant[] = state.combatants.map((cc) => {
    const prev = existingByExternal.get(cc.id);
    const placement = ctx.placements[`${state.fightId}:${cc.id}`];
    const matchedPc = findMatchingCharacter(cc, ctx.characters);
    const sbTpl = ctx.statblockTemplates[cc.id];

    const linkedTokenId =
      prev?.linkedTokenId ??
      placement?.linkedTokenId ??
      matchedPc?.linkedTokenId;

    const tokenSnapshot =
      prev?.tokenSnapshot ??
      placement?.tokenSnapshot ??
      (cc.tokenImageUrl
        ? {
            imageUrl: cc.tokenImageUrl,
            gridSize: { width: 1, height: 1 },
          }
        : undefined);

    return {
      id: cc.id,
      externalId: cc.id,
      side: cc.kind === "pc" ? "pc" : "npc",
      combatantKind: cc.kind,
      name: cc.name,
      characterKey: matchedPc?.characterKey ?? prev?.characterKey,
      monsterTemplateId:
        sbTpl?.id ?? prev?.monsterTemplateId,
      linkedTokenId,
      plannedPosition: placement?.position ?? prev?.plannedPosition,
      tokenSnapshot,
      initiative:
        typeof cc.initiative === "number" ? cc.initiative : null,
      initiativeBonus: sbTpl?.perception ?? prev?.initiativeBonus ?? 0,
      ac:
        typeof cc.ac === "number"
          ? cc.ac
          : sbTpl?.ac ?? matchedPc?.ac ?? prev?.ac ?? 10,
      maxHp:
        typeof cc.hpMax === "number"
          ? cc.hpMax
          : sbTpl?.maxHp ?? matchedPc?.maxHp ?? prev?.maxHp ?? 0,
      currentHp:
        typeof cc.hp === "number"
          ? cc.hp
          : prev?.currentHp ?? 0,
      tempHp: typeof cc.tempHp === "number" ? cc.tempHp : 0,
      fortitude: sbTpl?.fortitude ?? prev?.fortitude,
      reflex: sbTpl?.reflex ?? prev?.reflex,
      will: sbTpl?.will ?? prev?.will,
      activeConditions: connectorConditionsToEntries(cc.conditions),
      persistentDamage: prev?.persistentDamage ?? [],
      isHiddenFromPlayers: Boolean(cc.hidden),
      revealName: cc.revealName,
      revealAc: cc.revealAc,
      hpView: cc.hpView,
      isDefeated: Boolean(cc.isDefeated),
      expendedAbilityUses: prev?.expendedAbilityUses ?? {},
    };
  });

  const activeTurnIndex = state.currentCombatantId
    ? Math.max(
        0,
        combatants.findIndex((c) => c.id === state.currentCombatantId)
      )
    : 0;

  return {
    id: `connector:${state.fightId}`,
    encounterId: `connector:${state.fightId}`,
    fightSessionId: ctx.existingBattle?.fightSessionId ?? ctx.fightSessionId,
    name: state.name || "Connected Fight",
    status: state.phase === "combat" ? "active" : "prep",
    round: state.round,
    activeTurnIndex,
    combatants,
    visibility:
      ctx.visibility ??
      ctx.existingBattle?.visibility ?? { ...DEFAULT_BATTLE_VISIBILITY },
    updatedAt: Date.now(),
  };
}

function normalizeStatusLabel(
  hpWords?: string
): PlayerBattleCombatantView["statusLabel"] {
  if (!hpWords) return undefined;
  const trimmed = hpWords.trim();
  const valid = new Set([
    "Healthy",
    "Wounded",
    "Bloodied",
    "Critical",
    "Defeated",
    "Unhurt",
    "Hurt",
    "Near death",
    "Down",
  ]);
  return valid.has(trimmed)
    ? (trimmed as PlayerBattleCombatantView["statusLabel"])
    : undefined;
}

/**
 * Adapts a server-filtered player `ConnectorFightState` into PF2e Flow's
 * `PlayerBattleSnapshot`. Strictly preserves server omissions—never invents
 * fallback defaults for omitted `name`, `initiative`, `hp`, `hpMax`, `ac`, etc.
 */
export function connectorStateToPlayerSnapshot(
  state: ConnectorFightState | null,
  ctx?: {
    placements?: Record<string, ConnectorMapPlacement>;
    characters?: CharacterSheet[];
  }
): PlayerBattleSnapshot {
  if (!state || state.phase === "free_roam") {
    return {
      visible: false,
      phase: "free_roam",
      combatants: [],
      updatedAt: Date.now(),
    };
  }

  const placements = ctx?.placements ?? {};
  const characters = ctx?.characters ?? [];

  const combatants: PlayerBattleCombatantView[] = state.combatants.map((cc) => {
    const matchedPc = findMatchingCharacter(cc, characters);
    const placement = placements[`${state.fightId}:${cc.id}`];

    const view: PlayerBattleCombatantView = {
      id: cc.id,
      side: cc.kind === "pc" ? "pc" : "npc",
      combatantKind: cc.kind,
      name: cc.name,
      characterKey: matchedPc?.characterKey,
      isOwnedByMe: cc.isOwnedByMe,
      linkedTokenId: placement?.linkedTokenId ?? matchedPc?.linkedTokenId,
      initiative: typeof cc.initiative === "number" ? cc.initiative : null,
      activeConditions: connectorConditionsToEntries(cc.conditions),
      isDefeated: Boolean(cc.isDefeated),
    };

    // Only copy numeric/status fields when explicitly provided by the server!
    if (typeof cc.ac === "number") view.ac = cc.ac;
    if (typeof cc.hp === "number") view.currentHp = cc.hp;
    if (typeof cc.hpMax === "number") view.maxHp = cc.hpMax;
    if (typeof cc.tempHp === "number") view.tempHp = cc.tempHp;
    if (typeof cc.hpPercent === "number") view.hpPercent = cc.hpPercent;
    const statusLabel = normalizeStatusLabel(cc.hpWords);
    if (statusLabel) view.statusLabel = statusLabel;

    return view;
  });

  return {
    visible: true,
    phase: state.phase,
    battleId: `connector:${state.fightId}`,
    // Omit encounter title if server omitted it!
    name: state.name,
    round: state.round,
    activeTurnCombatantId: state.currentCombatantId ?? undefined,
    showMapOverlays: true,
    combatants,
    updatedAt: Date.now(),
  };
}

/**
 * Computes the exact minimal list of allowlisted `pf2e-battle-connector/v1`
 * commands needed to mirror local Battle Tracker edits back to the connected server.
 */
export function computeBattleDiffCommands(
  prev: ActiveBattleState,
  next: ActiveBattleState,
  fightId: string
): ConnectorCommand[] {
  const prevById = new Map(
    prev.combatants.map((c) => [c.externalId ?? c.id, c])
  );
  const commands: ConnectorCommand[] = [];

  for (const nextC of next.combatants) {
    const cid = nextC.externalId ?? nextC.id;
    const prevC = prevById.get(cid);
    if (!prevC) continue;

    // 1. Initiative change
    if (
      nextC.initiative !== prevC.initiative &&
      typeof nextC.initiative === "number" &&
      Number.isFinite(nextC.initiative)
    ) {
      commands.push({
        type: "SUBMIT_INITIATIVE",
        fightId,
        combatantId: cid,
        value: nextC.initiative,
      });
    }

    // 2. Temp HP change (distinct command from APPLY_HP_DELTA!)
    const prevTemp = prevC.tempHp ?? 0;
    const nextTemp = nextC.tempHp ?? 0;
    if (nextTemp !== prevTemp && nextTemp >= 0) {
      commands.push({
        type: "SET_TEMP_HP",
        fightId,
        combatantId: cid,
        tempHp: Math.max(0, Math.round(nextTemp)),
      });
    }

    // 3. Relative HP delta
    const hpDelta = Math.round(nextC.currentHp - prevC.currentHp);
    if (hpDelta !== 0) {
      commands.push({
        type: "APPLY_HP_DELTA",
        fightId,
        combatantId: cid,
        delta: hpDelta,
      });
    }

    // 4. Conditions diff (SET_CONDITION / REMOVE_CONDITION)
    commands.push(
      ...diffConditionCommands(
        fightId,
        cid,
        prevC.activeConditions,
        nextC.activeConditions
      )
    );

    // 5. Visibility toggles (GM)
    const hiddenChanged = nextC.isHiddenFromPlayers !== prevC.isHiddenFromPlayers;
    const revealNameChanged = nextC.revealName !== prevC.revealName;
    const revealAcChanged = nextC.revealAc !== prevC.revealAc;
    const hpViewChanged = nextC.hpView !== prevC.hpView;
    if (hiddenChanged || revealNameChanged || revealAcChanged || hpViewChanged) {
      const visCmd: Extract<ConnectorCommand, { type: "TOGGLE_VISIBILITY" }> = {
        type: "TOGGLE_VISIBILITY",
        fightId,
        combatantId: cid,
      };
      if (hiddenChanged) visCmd.hidden = nextC.isHiddenFromPlayers;
      if (revealNameChanged && nextC.revealName !== undefined) {
        visCmd.revealName = nextC.revealName;
      }
      if (revealAcChanged && nextC.revealAc !== undefined) {
        visCmd.revealAc = nextC.revealAc;
      }
      if (hpViewChanged && nextC.hpView !== undefined) {
        visCmd.hpView = nextC.hpView;
      }
      commands.push(visCmd);
    }
  }

  return commands;
}

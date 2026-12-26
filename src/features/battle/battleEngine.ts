import type {
  ActiveBattleState,
  BattleCombatant,
  BattleVisibilitySettings,
  CharacterSheet,
  ConditionEntry,
  MonsterTemplate,
  PersistentDamageEntry,
  PlannedEncounter,
  PlannedMonsterSlot,
  PlayerBattleCombatantView,
  PlayerBattleSnapshot,
  SpellCasterEntry,
  WeaponEntry,
} from "../../core/types";
import {
  clearStartOfTurnConditions,
  normalizeConditions,
  tickConditionsOnEndTurn,
} from "../combat/conditions.ts";

export const DEFAULT_BATTLE_VISIBILITY: BattleVisibilitySettings = {
  showInitiativeToPlayers: true,
  playerMonsterHp: "status_bar",
  showMapOverlaysToPlayers: true,
  showGmMapOverlays: true,
};

export function createBattleFromEncounter(params: {
  encounter: PlannedEncounter;
  templates: MonsterTemplate[];
  pcs: CharacterSheet[];
  fightSessionId: string;
  initialStatus?: "prep" | "active";
}): ActiveBattleState {
  const { encounter, templates, pcs, fightSessionId, initialStatus = "active" } = params;
  const tplById = new Map(templates.map((t) => [t.id, t]));
  const combatants: BattleCombatant[] = [];

  if (encounter.includePartyPcs) {
    for (const pc of pcs) {
      combatants.push({
        id: `pc-${pc.characterKey}`,
        side: "pc",
        name: pc.name,
        characterKey: pc.characterKey,
        linkedTokenId: pc.linkedTokenId,
        initiative: null,
        initiativeBonus: 0,
        ac: pc.ac,
        maxHp: pc.maxHp,
        currentHp: pc.currentHp,
        activeConditions: normalizeConditions(pc.activeConditions),
        persistentDamage: pc.persistentDamage ? [...pc.persistentDamage] : [],
        isHiddenFromPlayers: false,
        isDefeated: pc.currentHp <= 0 && (pc.dying ?? 0) >= 4,
      });
    }
  }

  for (const slot of encounter.slots) {
    const tpl = tplById.get(slot.templateId);
    const maxHp = tpl?.maxHp ?? 15;
    combatants.push({
      id: `npc-${slot.id}-${crypto.randomUUID().slice(0, 6)}`,
      externalId: slot.externalId,
      side: "npc",
      name: slot.displayName || tpl?.name || "Monster",
      monsterTemplateId: slot.templateId,
      linkedTokenId: slot.linkedTokenId,
      plannedPosition: slot.plannedPosition ? { ...slot.plannedPosition } : undefined,
      tokenSnapshot: slot.tokenSnapshot ?? tpl?.defaultToken,
      initiative:
        slot.initiativeOverride !== undefined ? slot.initiativeOverride : null,
      initiativeBonus: tpl?.perception ?? 0,
      ac: tpl?.ac ?? 15,
      maxHp,
      currentHp: maxHp,
      fortitude: tpl?.fortitude,
      reflex: tpl?.reflex,
      will: tpl?.will,
      activeConditions: [],
      persistentDamage: [],
      isHiddenFromPlayers: Boolean(slot.startHidden),
      isDefeated: false,
      expendedAbilityUses: {},
    });
  }

  return {
    id: "current",
    encounterId: encounter.id,
    fightSessionId,
    name: encounter.name,
    status: initialStatus,
    round: 1,
    activeTurnIndex: 0,
    combatants,
    visibility: { ...DEFAULT_BATTLE_VISIBILITY },
    updatedAt: Date.now(),
  };
}

/**
 * Transitions a battle from Stage 1 (Initiative / "prep") into Stage 2 (Live Combat / "active"),
 * sorting all combatants descending by Initiative and starting Round 1, Turn 1.
 */
export function beginActiveCombat(battle: ActiveBattleState): ActiveBattleState {
  return {
    ...battle,
    status: "active",
    round: 1,
    activeTurnIndex: 0,
    combatants: sortCombatantsByInitiative(battle.combatants),
    updatedAt: Date.now(),
  };
}

export function sortCombatantsByInitiative(
  combatants: BattleCombatant[]
): BattleCombatant[] {
  return [...combatants].sort((a, b) => {
    const initA = a.initiative ?? -999;
    const initB = b.initiative ?? -999;
    if (initB !== initA) return initB - initA;
    if (b.initiativeBonus !== a.initiativeBonus) {
      return b.initiativeBonus - a.initiativeBonus;
    }
    if (a.side !== b.side) return a.side === "pc" ? -1 : 1;
    return a.name.localeCompare(b.name);
  });
}

export function rollNpcInitiatives(
  battle: ActiveBattleState,
  rng: () => number = Math.random
): ActiveBattleState {
  const rolled = battle.combatants.map((c) => {
    if (c.side !== "npc" || c.initiative !== null) return c;
    const d20 = Math.floor(rng() * 20) + 1;
    return { ...c, initiative: d20 + c.initiativeBonus };
  });
  return {
    ...battle,
    combatants: sortCombatantsByInitiative(rolled),
    activeTurnIndex: 0,
    updatedAt: Date.now(),
  };
}

/**
 * Applies a player's IRL initiative submission to their matching PC combatant.
 * On Round 1 before turns have advanced (activeTurnIndex === 0), automatically
 * keeps the initiative order sorted; mid-fight, preserves the active turn actor.
 */
export function applyPlayerInitiativeToBattle(
  battle: ActiveBattleState,
  params: { characterKey: string; characterName?: string; initiative: number }
): { battle: ActiveBattleState; matchedName: string | null } {
  if (!Number.isFinite(params.initiative)) {
    return { battle, matchedName: null };
  }
  const initVal = Math.round(params.initiative);
  let idx = battle.combatants.findIndex(
    (c) => c.side === "pc" && c.characterKey === params.characterKey
  );
  if (idx < 0 && params.characterName) {
    const lower = params.characterName.trim().toLowerCase();
    idx = battle.combatants.findIndex(
      (c) => c.side === "pc" && c.name.trim().toLowerCase() === lower
    );
  }
  if (idx < 0) {
    return { battle, matchedName: null };
  }

  const matchedName = battle.combatants[idx].name;
  const updatedList = battle.combatants.map((c, i) =>
    i === idx ? { ...c, initiative: initVal } : c
  );

  // Auto-sort during initial Initiative / Round 1 setup; preserve active turn actor mid-fight
  if (battle.status === "prep" || (battle.round === 1 && battle.activeTurnIndex === 0)) {
    return {
      battle: {
        ...battle,
        combatants: sortCombatantsByInitiative(updatedList),
        activeTurnIndex: 0,
        updatedAt: Date.now(),
      },
      matchedName,
    };
  }

  return {
    battle: {
      ...battle,
      combatants: updatedList,
      updatedAt: Date.now(),
    },
    matchedName,
  };
}

function tickCombatantEndTurn(c: BattleCombatant): BattleCombatant {
  const dummySheet = {
    id: c.id,
    characterKey: c.id,
    name: c.name,
    ancestry: "",
    className: "",
    level: 0,
    ac: c.ac ?? 0,
    maxHp: c.maxHp ?? 0,
    currentHp: c.currentHp ?? 0,
    focusPointsMax: 0,
    weapons: [],
    spellCasters: [],
    activeConditions: c.activeConditions,
    importedAt: 0,
  };
  const { sheet } = tickConditionsOnEndTurn(dummySheet);
  return {
    ...c,
    activeConditions: normalizeConditions(sheet.activeConditions),
  };
}

function clearCombatantStartTurn(c: BattleCombatant): BattleCombatant {
  const dummySheet = {
    id: c.id,
    characterKey: c.id,
    name: c.name,
    ancestry: "",
    className: "",
    level: 0,
    ac: c.ac ?? 0,
    maxHp: c.maxHp ?? 0,
    currentHp: c.currentHp ?? 0,
    focusPointsMax: 0,
    weapons: [],
    spellCasters: [],
    activeConditions: c.activeConditions,
    importedAt: 0,
  };
  const next = clearStartOfTurnConditions(dummySheet);
  return {
    ...c,
    activeConditions: normalizeConditions(next.activeConditions),
  };
}

export function advanceBattleTurn(
  battle: ActiveBattleState,
  delta: 1 | -1
): {
  battle: ActiveBattleState;
  endedCombatant?: BattleCombatant;
  startedCombatant?: BattleCombatant;
  persistentDamageDue: PersistentDamageEntry[];
} {
  const count = battle.combatants.length;
  if (count === 0) {
    return { battle, persistentDamageDue: [] };
  }

  const prevIndex = Math.max(0, Math.min(count - 1, battle.activeTurnIndex));
  const combatants = [...battle.combatants];
  let round = battle.round;
  let persistentDamageDue: PersistentDamageEntry[] = [];

  if (delta === 1) {
    const ending = combatants[prevIndex];
    persistentDamageDue = ending.persistentDamage ? [...ending.persistentDamage] : [];
    combatants[prevIndex] = tickCombatantEndTurn(ending);
  }

  let nextIndex = prevIndex + delta;
  if (nextIndex >= count) {
    nextIndex = 0;
    round += 1;
  } else if (nextIndex < 0) {
    nextIndex = count - 1;
    round = Math.max(1, round - 1);
  }

  if (delta === 1) {
    combatants[nextIndex] = clearCombatantStartTurn(combatants[nextIndex]);
  }

  const updatedBattle: ActiveBattleState = {
    ...battle,
    round,
    activeTurnIndex: nextIndex,
    combatants,
    updatedAt: Date.now(),
  };

  return {
    battle: updatedBattle,
    endedCombatant: combatants[prevIndex],
    startedCombatant: combatants[nextIndex],
    persistentDamageDue,
  };
}

function parseFormulaDieAndBonus(formula: string): {
  die: string;
  bonus: number;
} {
  const clean = formula.replace(/\s+/g, "");
  const m = clean.match(/^(\d*d\d+)([+-]\d+)?$/i);
  if (m) {
    return { die: m[1], bonus: m[2] ? Number(m[2]) : 0 };
  }
  return { die: clean || "1d6", bonus: 0 };
}

/**
 * Adapts a MonsterTemplate + live BattleCombatant instance into a CharacterSheet
 * so the GM can pilot any NPC directly inside CombatActionPanel with zero duplication.
 */
export function monsterToCharacterSheet(
  template: MonsterTemplate,
  combatant: BattleCombatant
): CharacterSheet {
  const weapons: WeaponEntry[] = template.attacks.map((atk) => {
    const { die, bonus } = parseFormulaDieAndBonus(atk.damageFormula);
    const displayBonus =
      atk.attackBonus >= 0 ? `+${atk.attackBonus}` : String(atk.attackBonus);
    return {
      id: atk.id,
      name: atk.name,
      display: `${atk.name} (${displayBonus}${atk.effectNote ? ` · ${atk.effectNote}` : ""})`,
      damageDie: die,
      damageBonus: bonus,
      damageType: atk.damageType,
      attackBonus: atk.attackBonus,
      potencyRune: 0,
      strikingRune: "",
      isRanged: atk.isRanged,
      isAgile: Boolean(
        atk.isAgile || atk.traits.some((t) => t.toLowerCase() === "agile")
      ),
      isStowed: false,
      traits: atk.traits,
    };
  });

  const spellCasters: SpellCasterEntry[] = [];
  if (template.spells && template.spells.length > 0) {
    const byRank = new Map<number, string[]>();
    for (const sp of template.spells) {
      const list = byRank.get(sp.rank) ?? [];
      list.push(sp.name);
      byRank.set(sp.rank, list);
    }
    const spellsByRank = Array.from(byRank.entries())
      .sort((a, b) => a[0] - b[0])
      .map(([rank, spells]) => ({ rank, spells }));

    spellCasters.push({
      id: `npc-caster-${combatant.id}`,
      name: `${template.name} Spells`,
      tradition: "innate",
      castingType: "innate",
      ability: "cha",
      spellDc: template.spellDc ?? 15 + Math.max(0, template.level),
      spellAttack: template.spellAttack ?? 7 + Math.max(0, template.level),
      perDay: [],
      spellsByRank,
      preparedByRank: [],
    });
  }

  return {
    id: combatant.id,
    characterKey: `npc:${combatant.id}`,
    sheetKind: "character",
    name: combatant.name,
    ancestry: template.traits.slice(0, 2).join(" ") || "Creature",
    className: `Monster Lv ${template.level}`,
    level: template.level,
    ac: combatant.ac ?? template.ac,
    maxHp: combatant.maxHp ?? template.maxHp,
    currentHp: combatant.currentHp ?? template.maxHp,
    focusPointsMax: 0,
    weapons,
    spellCasters,
    activeConditions: combatant.activeConditions,
    persistentDamage: combatant.persistentDamage ?? [],
    linkedTokenId: combatant.linkedTokenId,
    importedAt: template.updatedAt,
  };
}

function deriveStatusLabel(
  currentHp: number,
  maxHp: number,
  isDefeated: boolean
): "Healthy" | "Wounded" | "Bloodied" | "Critical" | "Defeated" {
  if (isDefeated || currentHp <= 0) return "Defeated";
  const pct = maxHp > 0 ? currentHp / maxHp : 1;
  if (pct <= 0.25) return "Critical";
  if (pct <= 0.5) return "Bloodied";
  if (pct < 0.9) return "Wounded";
  return "Healthy";
}

/**
 * Produces the privacy-filtered snapshot broadcast to Players.
 * Strips hidden combatants, hidden initiative, and exact HP before leaving the GM client.
 */
export function buildPlayerBattleSnapshot(
  battle: ActiveBattleState | null
): PlayerBattleSnapshot {
  if (!battle || battle.status === "ended") {
    return {
      visible: false,
      phase: "free_roam",
      combatants: [],
      updatedAt: Date.now(),
    };
  }

  // Stage 1 (Initiative): Show PCs' submitted initiatives ONLY — never leak enemies yet!
  if (battle.status === "prep") {
    const pcOnly: PlayerBattleCombatantView[] = battle.combatants
      .filter((c) => c.side === "pc")
      .map((c) => {
        const hasExactHp =
          c.currentHp !== undefined && c.maxHp !== undefined;
        const pct =
          hasExactHp && c.maxHp! > 0
            ? Math.max(0, Math.min(100, Math.round((c.currentHp! / c.maxHp!) * 100)))
            : undefined;
        return {
          id: c.id,
          side: "pc",
          name: c.name,
          characterKey: c.characterKey,
          linkedTokenId: c.linkedTokenId,
          initiative: c.initiative,
          ac: c.ac,
          currentHp: c.currentHp,
          maxHp: c.maxHp,
          hpPercent: pct,
          hpSteps: c.hpSteps,
          statusLabel: hasExactHp
            ? deriveStatusLabel(c.currentHp!, c.maxHp!, c.isDefeated)
            : (c.hpWords as PlayerBattleCombatantView["statusLabel"]),
          activeConditions: c.activeConditions as ConditionEntry[],
          isDefeated:
            c.isDefeated || (c.currentHp !== undefined && c.currentHp <= 0),
        };
      });

    return {
      visible: false,
      phase: "initiative",
      battleId: battle.id,
      name: battle.name,
      round: 1,
      showMapOverlays: false,
      combatants: pcOnly,
      updatedAt: battle.updatedAt,
    };
  }

  if (!battle.visibility.showInitiativeToPlayers) {
    return {
      visible: false,
      phase: "combat",
      battleId: battle.id,
      name: battle.name,
      round: battle.round,
      showMapOverlays: false,
      combatants: [],
      updatedAt: battle.updatedAt,
    };
  }

  const isConnectorBattle = battle.id.startsWith("connector:");
  const activeCombatant = battle.combatants[battle.activeTurnIndex];
  const visibleCombatants = battle.combatants.filter((c) => !c.isHiddenFromPlayers);
  let unrevealedCreatureNum = 0;
  let unrevealedHazardNum = 0;

  const mapped: PlayerBattleCombatantView[] = visibleCombatants.map((c) => {
    const hasExactHp = c.currentHp !== undefined && c.maxHp !== undefined;
    const pct =
      hasExactHp && c.maxHp! > 0
        ? Math.max(0, Math.min(100, Math.round((c.currentHp! / c.maxHp!) * 100)))
        : c.hpPercent;
    const isDefeated =
      c.isDefeated || (c.currentHp !== undefined && c.currentHp <= 0);

    let displayName = c.name;
    if (c.side !== "pc" && c.revealName === false) {
      if (c.combatantKind === "hazard") {
        unrevealedHazardNum += 1;
        displayName = `Hazard ${unrevealedHazardNum}`;
      } else {
        unrevealedCreatureNum += 1;
        displayName = `Creature ${unrevealedCreatureNum}`;
      }
    }

    const base: PlayerBattleCombatantView = {
      id: c.id,
      side: c.side,
      combatantKind: c.combatantKind,
      name: displayName,
      characterKey: c.characterKey,
      linkedTokenId: c.linkedTokenId,
      // Omit non-PC initiative for connected Hub fights (matching Hub player privacy)
      initiative:
        isConnectorBattle && c.side !== "pc" ? null : c.initiative,
      activeConditions: c.activeConditions as ConditionEntry[],
      isDefeated,
    };

    if (c.side === "pc") {
      return {
        ...base,
        ac: c.ac,
        currentHp: c.currentHp,
        maxHp: c.maxHp,
        tempHp: c.tempHp,
        hpPercent: pct,
        hpSteps: c.hpSteps,
        statusLabel: hasExactHp
          ? deriveStatusLabel(c.currentHp!, c.maxHp!, base.isDefeated)
          : (c.hpWords as PlayerBattleCombatantView["statusLabel"]),
      };
    }

    const withOptionalAc =
      c.revealAc === true && c.ac !== undefined ? { ...base, ac: c.ac } : base;

    // Respect per-combatant Hub hpView when provided
    if (c.hpView !== undefined) {
      if (c.hpView === "full") {
        return {
          ...withOptionalAc,
          currentHp: c.currentHp,
          maxHp: c.maxHp,
          tempHp: c.tempHp,
          hpPercent: pct,
          statusLabel: hasExactHp
            ? deriveStatusLabel(c.currentHp!, c.maxHp!, base.isDefeated)
            : (c.hpWords as PlayerBattleCombatantView["statusLabel"]),
        };
      }
      if (c.hpView === "bar") {
        return {
          ...withOptionalAc,
          hpPercent: pct,
        };
      }
      if (c.hpView === "steps") {
        return {
          ...withOptionalAc,
          hpSteps: c.hpSteps,
        };
      }
      if (c.hpView === "words") {
        return {
          ...withOptionalAc,
          statusLabel: hasExactHp
            ? deriveStatusLabel(c.currentHp!, c.maxHp!, base.isDefeated)
            : (c.hpWords as PlayerBattleCombatantView["statusLabel"]),
        };
      }
      return withOptionalAc;
    }

    // Local battle NPC HP filtering per GM visibility setting
    if (battle.visibility.playerMonsterHp === "exact" && hasExactHp) {
      return {
        ...withOptionalAc,
        currentHp: c.currentHp,
        maxHp: c.maxHp,
        hpPercent: pct,
        statusLabel: deriveStatusLabel(c.currentHp!, c.maxHp!, base.isDefeated),
      };
    }

    if (battle.visibility.playerMonsterHp === "status_bar") {
      return {
        ...withOptionalAc,
        hpPercent: pct,
        statusLabel: hasExactHp
          ? deriveStatusLabel(c.currentHp!, c.maxHp!, base.isDefeated)
          : (c.hpWords as PlayerBattleCombatantView["statusLabel"]),
      };
    }

    // "hidden" -> omit all HP numbers and bars
    return withOptionalAc;
  });

  return {
    visible: true,
    phase: "combat",
    battleId: battle.id,
    // Omit encounter title for players on connected Hub fights (matching Hub privacy)
    name: isConnectorBattle ? undefined : battle.name,
    round: battle.round,
    activeTurnCombatantId:
      activeCombatant && !activeCombatant.isHiddenFromPlayers
        ? activeCombatant.id
        : undefined,
    showMapOverlays: battle.visibility.showMapOverlaysToPlayers,
    playerMonsterHp: battle.visibility.playerMonsterHp,
    combatants: mapped,
    updatedAt: battle.updatedAt,
  };
}

/**
 * PF2e Encounter Threat XP calculator (Core Rulebook Table 10-1).
 */
export function computeEncounterThreat(
  slots: PlannedMonsterSlot[],
  templates: MonsterTemplate[],
  partyLevel: number
): { xp: number; label: "Trivial" | "Low" | "Moderate" | "Severe" | "Extreme" } {
  const tplById = new Map(templates.map((t) => [t.id, t]));
  const xpByDiff: Record<number, number> = {
    [-4]: 10,
    [-3]: 15,
    [-2]: 20,
    [-1]: 30,
    0: 40,
    1: 60,
    2: 80,
    3: 120,
    4: 160,
  };

  let xp = 0;
  for (const slot of slots) {
    const tpl = tplById.get(slot.templateId);
    const level = tpl?.level ?? partyLevel;
    const diff = Math.max(-4, Math.min(4, level - partyLevel));
    xp += xpByDiff[diff] ?? 40;
  }

  let label: "Trivial" | "Low" | "Moderate" | "Severe" | "Extreme" = "Trivial";
  if (xp >= 160) label = "Extreme";
  else if (xp >= 120) label = "Severe";
  else if (xp >= 80) label = "Moderate";
  else if (xp >= 60) label = "Low";

  return { xp, label };
}

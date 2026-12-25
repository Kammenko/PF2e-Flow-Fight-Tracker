import test from "node:test";
import assert from "node:assert/strict";
import type { CharacterSheet, PlannedEncounter } from "../src/core/types.ts";
import { BUILTIN_MONSTER_TEMPLATES } from "../src/features/battle/monsterCatalog.ts";
import {
  createBattleFromEncounter,
  sortCombatantsByInitiative,
  rollNpcInitiatives,
  applyPlayerInitiativeToBattle,
  beginActiveCombat,
  advanceBattleTurn,
  monsterToCharacterSheet,
  buildPlayerBattleSnapshot,
  computeEncounterThreat,
} from "../src/features/battle/battleEngine.ts";

const pcSheet: CharacterSheet = {
  id: "pc-1",
  characterKey: "valeros",
  name: "Valeros",
  ancestry: "Human",
  className: "Fighter",
  level: 1,
  ac: 18,
  maxHp: 20,
  currentHp: 18,
  focusPointsMax: 0,
  weapons: [],
  spellCasters: [],
  activeConditions: [{ name: "Shield Raised" }],
  linkedTokenId: "tok-valeros",
  importedAt: 1,
};

const sampleEncounter: PlannedEncounter = {
  id: "enc-1",
  name: "Crypt Ambush",
  setting: "Mossy stone crypt",
  includePartyPcs: true,
  slots: [
    {
      id: "slot-1",
      templateId: "builtin-goblin-pyro",
      displayName: "Goblin Pyro",
      linkedTokenId: "tok-pyro",
    },
    {
      id: "slot-2",
      templateId: "builtin-goblin-warrior",
      displayName: "Goblin Warrior #1",
      startHidden: false,
    },
    {
      id: "slot-3",
      templateId: "builtin-goblin-warrior",
      displayName: "Goblin Warrior #2",
      startHidden: true,
    },
  ],
  createdAt: 1,
  updatedAt: 1,
};

test("createBattleFromEncounter creates distinct combatants for PCs and planned monsters", () => {
  const battle = createBattleFromEncounter({
    encounter: sampleEncounter,
    templates: BUILTIN_MONSTER_TEMPLATES,
    pcs: [pcSheet],
    fightSessionId: "sess-1",
  });

  assert.equal(battle.name, "Crypt Ambush");
  assert.equal(battle.status, "active");
  assert.equal(battle.round, 1);
  assert.equal(battle.combatants.length, 4);
  assert.equal(battle.combatants.filter((c) => c.side === "pc").length, 1);
  assert.equal(battle.combatants.filter((c) => c.side === "npc").length, 3);
  const hidden = battle.combatants.find((c) => c.name === "Goblin Warrior #2");
  assert.equal(hidden?.isHiddenFromPlayers, true);
});

test("sortCombatantsByInitiative orders descending with bonus then PC tie-breaker", () => {
  const battle = createBattleFromEncounter({
    encounter: sampleEncounter,
    templates: BUILTIN_MONSTER_TEMPLATES,
    pcs: [pcSheet],
    fightSessionId: "sess-1",
  });

  battle.combatants[0].initiative = 15; // PC, bonus 0
  battle.combatants[1].initiative = 18; // Pyro
  battle.combatants[2].initiative = 15; // Warrior #1, bonus 2 -> higher bonus
  battle.combatants[3].initiative = 15; // Warrior #2, bonus 0 -> PC beats NPC on exact tie
  battle.combatants[3].initiativeBonus = 0;
  battle.combatants[0].initiativeBonus = 0;

  const sorted = sortCombatantsByInitiative(battle.combatants);
  assert.equal(sorted[0].name, "Goblin Pyro");
  assert.equal(sorted[1].name, "Goblin Warrior #1");
  assert.equal(sorted[2].name, "Valeros");
  assert.equal(sorted[3].name, "Goblin Warrior #2");
});

test("rollNpcInitiatives populates NPC initiatives without overwriting PCs", () => {
  const battle = createBattleFromEncounter({
    encounter: sampleEncounter,
    templates: BUILTIN_MONSTER_TEMPLATES,
    pcs: [pcSheet],
    fightSessionId: "sess-1",
  });

  const rolled = rollNpcInitiatives(battle, () => 0.5); // floor(0.5*20)+1 = 11
  const pc = rolled.combatants.find((c) => c.side === "pc");
  assert.equal(pc?.initiative, null);
  const pyro = rolled.combatants.find((c) => c.name === "Goblin Pyro");
  assert.equal(pyro?.initiative, 15); // 11 + perception 4
});

test("advanceBattleTurn ticks Frightened on ending turn, clears Shield Raised on starting turn, and increments round on wrap", () => {
  const battle = createBattleFromEncounter({
    encounter: sampleEncounter,
    templates: BUILTIN_MONSTER_TEMPLATES,
    pcs: [pcSheet],
    fightSessionId: "sess-1",
  });
  battle.combatants = battle.combatants.slice(0, 2); // Valeros + Pyro
  battle.combatants[0].activeConditions = [
    { name: "Frightened", value: 2 },
    { name: "Bless", roundsRemaining: 1 },
  ];
  battle.combatants[0].persistentDamage = [
    { id: "p1", formula: "1d6", damageType: "Fire", flatCheckDc: 15 },
  ];
  battle.combatants[1].activeConditions = [{ name: "Shield Raised" }];
  battle.activeTurnIndex = 0;

  const step1 = advanceBattleTurn(battle, 1);
  assert.equal(step1.battle.activeTurnIndex, 1);
  assert.equal(step1.battle.round, 1);
  assert.equal(step1.persistentDamageDue.length, 1);
  assert.deepEqual(step1.battle.combatants[0].activeConditions, [
    { name: "Frightened", value: 1 },
  ]);
  assert.deepEqual(step1.battle.combatants[1].activeConditions, []); // Shield Raised cleared

  const step2 = advanceBattleTurn(step1.battle, 1);
  assert.equal(step2.battle.activeTurnIndex, 0);
  assert.equal(step2.battle.round, 2);
});

test("buildPlayerBattleSnapshot enforces GM privacy toggles and strips hidden combatants", () => {
  const battle = createBattleFromEncounter({
    encounter: sampleEncounter,
    templates: BUILTIN_MONSTER_TEMPLATES,
    pcs: [pcSheet],
    fightSessionId: "sess-1",
  });
  const pyro = battle.combatants.find((c) => c.name === "Goblin Pyro")!;
  pyro.currentHp = 10; // out of 24 -> Bloodied

  // Hidden initiative mode
  battle.visibility.showInitiativeToPlayers = false;
  const hiddenSnap = buildPlayerBattleSnapshot(battle);
  assert.equal(hiddenSnap.visible, false);
  assert.equal(hiddenSnap.combatants.length, 0);

  // Status bar mode: hidden monster stripped, exact HP omitted on NPC
  battle.visibility.showInitiativeToPlayers = true;
  battle.visibility.playerMonsterHp = "status_bar";
  const barSnap = buildPlayerBattleSnapshot(battle);
  assert.equal(barSnap.visible, true);
  assert.equal(barSnap.combatants.length, 3); // Warrior #2 stripped
  const pyroBar = barSnap.combatants.find((c) => c.name === "Goblin Pyro")!;
  assert.equal(pyroBar.currentHp, undefined);
  assert.equal(pyroBar.maxHp, undefined);
  assert.equal(pyroBar.statusLabel, "Bloodied");

  // Hidden HP mode: even statusLabel & hpPercent omitted
  battle.visibility.playerMonsterHp = "hidden";
  const noHpSnap = buildPlayerBattleSnapshot(battle);
  const pyroNoHp = noHpSnap.combatants.find((c) => c.name === "Goblin Pyro")!;
  assert.equal(pyroNoHp.hpPercent, undefined);
  assert.equal(pyroNoHp.statusLabel, undefined);

  // Exact HP mode
  battle.visibility.playerMonsterHp = "exact";
  const exactSnap = buildPlayerBattleSnapshot(battle);
  const pyroExact = exactSnap.combatants.find((c) => c.name === "Goblin Pyro")!;
  assert.equal(pyroExact.currentHp, 10);
  assert.equal(pyroExact.maxHp, 24);
});

test("monsterToCharacterSheet adapts monster strikes and spells cleanly for CombatActionPanel", () => {
  const pyroTemplate = BUILTIN_MONSTER_TEMPLATES.find((m) => m.slug === "goblin-pyro")!;
  const battle = createBattleFromEncounter({
    encounter: sampleEncounter,
    templates: BUILTIN_MONSTER_TEMPLATES,
    pcs: [pcSheet],
    fightSessionId: "sess-1",
  });
  const pyroCombatant = battle.combatants.find((c) => c.name === "Goblin Pyro")!;
  const adapted = monsterToCharacterSheet(pyroTemplate, pyroCombatant);

  assert.equal(adapted.name, "Goblin Pyro");
  assert.equal(adapted.ac, 18);
  assert.equal(adapted.weapons[0].name, "Torch");
  assert.equal(adapted.weapons[0].isAgile, true);
  assert.equal(adapted.spellCasters.length, 1);
  assert.equal(adapted.spellCasters[0].spellDc, 17);
  assert.equal(adapted.linkedTokenId, "tok-pyro");
});

test("computeEncounterThreat computes PF2e XP budget accurately", () => {
  // Party Lv 1 vs Lv 1 Pyro (40 XP) + two Lv -1 Warriors (20 XP each) = 80 XP -> Moderate
  const threat = computeEncounterThreat(
    sampleEncounter.slots,
    BUILTIN_MONSTER_TEMPLATES,
    1
  );
  assert.equal(threat.xp, 80);
  assert.equal(threat.label, "Moderate");
});

test("applyPlayerInitiativeToBattle updates PC initiative and auto-sorts on Round 1 setup", () => {
  const battle = createBattleFromEncounter({
    encounter: sampleEncounter,
    templates: BUILTIN_MONSTER_TEMPLATES,
    pcs: [pcSheet],
    fightSessionId: "sess-1",
  });
  const withNpcs = rollNpcInitiatives(battle, () => 0.5);
  const { battle: afterPc, matchedName } = applyPlayerInitiativeToBattle(withNpcs, {
    characterKey: pcSheet.characterKey,
    characterName: pcSheet.name,
    initiative: 27,
  });

  assert.equal(matchedName, "Valeros");
  assert.equal(afterPc.combatants[0].name, "Valeros");
  assert.equal(afterPc.combatants[0].initiative, 27);
});

test("Battle lifecycle transitions Free Roam -> Initiative (PCs only) -> Combat -> Free Roam", () => {
  // 1. Free Roam (no battle)
  const freeRoamSnap = buildPlayerBattleSnapshot(null);
  assert.equal(freeRoamSnap.phase, "free_roam");
  assert.equal(freeRoamSnap.visible, false);

  // 2. Stage 1: Initiative ("prep") — only PCs sent to players, enemies stay hidden!
  const prepBattle = createBattleFromEncounter({
    encounter: sampleEncounter,
    templates: BUILTIN_MONSTER_TEMPLATES,
    pcs: [pcSheet],
    fightSessionId: "sess-flow",
    initialStatus: "prep",
  });
  const initSnap = buildPlayerBattleSnapshot(prepBattle);
  assert.equal(initSnap.phase, "initiative");
  assert.equal(initSnap.visible, false);
  assert.equal(initSnap.combatants.every((c) => c.side === "pc"), true);

  // 3. Stage 2: Begin Combat ("active")
  const activeBattle = beginActiveCombat(rollNpcInitiatives(prepBattle, () => 0.5));
  assert.equal(activeBattle.status, "active");
  assert.equal(activeBattle.round, 1);
  const combatSnap = buildPlayerBattleSnapshot(activeBattle);
  assert.equal(combatSnap.phase, "combat");
  assert.equal(combatSnap.visible, true);

  // 4. Stage 3: End Battle ("ended") -> back to Free Roam
  const endedSnap = buildPlayerBattleSnapshot({ ...activeBattle, status: "ended" });
  assert.equal(endedSnap.phase, "free_roam");
  assert.equal(endedSnap.visible, false);
});

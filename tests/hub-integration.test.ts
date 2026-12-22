import test from "node:test";
import assert from "node:assert/strict";
import { BUILTIN_MONSTER_TEMPLATES } from "../src/features/battle/monsterCatalog.ts";
import {
  exportEncounterToJson,
  parseEncounterImport,
} from "../src/features/battle/encounterImport.ts";
import {
  applyHubSyncBattleState,
  applyHubUpdateCombatant,
} from "../src/features/battle/hubSyncEngine.ts";
import type { ActiveBattleState } from "../src/core/types.ts";

test("parseEncounterImport parses smart plain-text lists, matches bestiary, and creates placeholders for unknown monsters", () => {
  const result = parseEncounterImport(
    "Goblin Raid\n3x Goblin Warrior\n1x Goblin Pyro, 2x Shadow Imp",
    BUILTIN_MONSTER_TEMPLATES
  );

  assert.equal(result.encounter.name, "Goblin Raid");
  assert.equal(result.encounter.slots.length, 6);
  const warriors = result.encounter.slots.filter((s) =>
    s.displayName.startsWith("Goblin Warrior")
  );
  assert.equal(warriors.length, 3);
  assert.equal(warriors[0].templateId, "builtin-goblin-warrior");

  // Unknown creature gets a placeholder custom template automatically
  assert.equal(result.newTemplates.length, 1);
  assert.equal(result.newTemplates[0].name, "Shadow Imp");
  const imps = result.encounter.slots.filter((s) =>
    s.displayName.startsWith("Shadow Imp")
  );
  assert.equal(imps.length, 2);
  assert.equal(imps[0].templateId, result.newTemplates[0].id);
});

test("parseEncounterImport + exportEncounterToJson round-trips pf2e-flow-encounter/v1 JSON with bundled custom monsters", () => {
  const customMonster = {
    ...BUILTIN_MONSTER_TEMPLATES[0],
    id: "custom-crypt-lord",
    slug: "crypt-lord",
    name: "Crypt Lord",
    level: 4,
    ac: 21,
    maxHp: 65,
    source: "custom" as const,
  };

  const imported = parseEncounterImport(
    JSON.stringify({
      schema: "pf2e-flow-encounter/v1",
      name: "Boss: Crypt Lord",
      setting: "Sunken vault",
      includePartyPcs: true,
      monsters: [customMonster],
      slots: [
        { displayName: "Crypt Lord", templateId: "custom-crypt-lord", startHidden: true },
        { displayName: "Skeleton Guard #1", monsterName: "Skeleton Guard" },
      ],
    }),
    BUILTIN_MONSTER_TEMPLATES
  );

  assert.equal(imported.encounter.name, "Boss: Crypt Lord");
  assert.equal(imported.encounter.setting, "Sunken vault");
  assert.equal(imported.newTemplates.length, 1);
  assert.equal(imported.encounter.slots.length, 2);
  assert.equal(imported.encounter.slots[0].startHidden, true);
  assert.equal(imported.encounter.slots[1].templateId, "builtin-skeleton-guard");

  const exportedJson = exportEncounterToJson(imported.encounter, [
    ...BUILTIN_MONSTER_TEMPLATES,
    ...imported.newTemplates,
  ]);
  const reimported = parseEncounterImport(exportedJson, BUILTIN_MONSTER_TEMPLATES);
  assert.equal(reimported.encounter.name, "Boss: Crypt Lord");
  assert.equal(reimported.encounter.slots.length, 2);
});

test("applyHubSyncBattleState preserves existing OBR linkedTokenId and updates HP, conditions, and active turn", () => {
  const existingBattle: ActiveBattleState = {
    id: "current",
    fightSessionId: "sess-1",
    name: "Crypt Ambush",
    status: "active",
    round: 1,
    activeTurnIndex: 0,
    combatants: [
      {
        id: "npc-1",
        externalId: "hub-m-1",
        side: "npc",
        name: "Goblin Pyro",
        linkedTokenId: "obr-token-pyro",
        plannedPosition: { x: 300, y: 450 },
        initiative: 18,
        initiativeBonus: 4,
        ac: 18,
        maxHp: 24,
        currentHp: 24,
        activeConditions: [],
        isHiddenFromPlayers: false,
        isDefeated: false,
      },
    ],
    visibility: {
      showInitiativeToPlayers: true,
      playerMonsterHp: "status_bar",
      showMapOverlaysToPlayers: true,
      showGmMapOverlays: true,
    },
    updatedAt: 1,
  };

  const synced = applyHubSyncBattleState(existingBattle, {
    name: "Crypt Ambush",
    round: 2,
    activeTurnExternalId: "hub-m-1",
    combatants: [
      {
        externalId: "hub-m-1",
        side: "npc",
        name: "Goblin Pyro",
        initiative: 18,
        ac: 18,
        maxHp: 24,
        currentHp: 11,
        conditions: ["Frightened 2", "Prone"],
        isHidden: true,
      },
      {
        externalId: "hub-pc-1",
        side: "pc",
        name: "Valeros",
        initiative: 22,
        ac: 23,
        maxHp: 68,
        currentHp: 60,
      },
    ],
  });

  assert.equal(synced.round, 2);
  assert.equal(synced.combatants.length, 2);
  const pyro = synced.combatants.find((c) => c.externalId === "hub-m-1")!;
  assert.equal(pyro.linkedTokenId, "obr-token-pyro");
  assert.deepEqual(pyro.plannedPosition, { x: 300, y: 450 });
  assert.equal(pyro.currentHp, 11);
  assert.equal(pyro.isHiddenFromPlayers, true);
  assert.deepEqual(pyro.activeConditions, [
    { name: "Frightened", value: 2 },
    { name: "Prone" },
  ]);
  assert.equal(synced.combatants[synced.activeTurnIndex].externalId, "hub-m-1");
});

test("applyHubUpdateCombatant patches a single combatant by externalId without corrupting HP on NaN", () => {
  const battle: ActiveBattleState = {
    id: "current",
    fightSessionId: "sess-1",
    name: "Fight",
    status: "active",
    round: 1,
    activeTurnIndex: 0,
    combatants: [
      {
        id: "npc-1",
        externalId: "hub-m-1",
        side: "npc",
        name: "Goblin Pyro",
        initiative: 18,
        initiativeBonus: 4,
        ac: 18,
        maxHp: 24,
        currentHp: 20,
        activeConditions: [],
        isHiddenFromPlayers: false,
        isDefeated: false,
      },
    ],
    visibility: {
      showInitiativeToPlayers: true,
      playerMonsterHp: "status_bar",
      showMapOverlaysToPlayers: true,
      showGmMapOverlays: true,
    },
    updatedAt: 1,
  };

  const patched = applyHubUpdateCombatant(battle, {
    externalId: "hub-m-1",
    currentHp: 7,
    conditions: ["Off-Guard", "Bless (8 rds)"],
    isHidden: true,
  });

  assert.equal(patched.combatants[0].currentHp, 7);
  assert.equal(patched.combatants[0].isHiddenFromPlayers, true);
  assert.deepEqual(patched.combatants[0].activeConditions, [
    { name: "Off-Guard" },
    { name: "Bless", roundsRemaining: 8 },
  ]);
});

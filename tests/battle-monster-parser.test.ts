import test from "node:test";
import assert from "node:assert/strict";
import {
  BUILTIN_MONSTER_TEMPLATES,
  parseImportedMonsterJson,
} from "../src/features/battle/monsterCatalog.ts";

test("BUILTIN_MONSTER_TEMPLATES includes at least 12 starter PF2e creatures", () => {
  assert.ok(BUILTIN_MONSTER_TEMPLATES.length >= 12);
  const pyro = BUILTIN_MONSTER_TEMPLATES.find((m) => m.slug === "goblin-pyro");
  assert.ok(pyro, "Expected Goblin Pyro in built-in bestiary");
  assert.equal(pyro.level, 1);
  assert.equal(pyro.ac, 18);
  assert.equal(pyro.maxHp, 24);
  assert.ok(pyro.attacks.length > 0);
});

test("parseImportedMonsterJson parses Foundry VTT PF2e NPC JSON cleanly", () => {
  const foundryNpc = JSON.stringify({
    name: "Goblin Pyro",
    type: "npc",
    system: {
      details: { level: { value: 1 } },
      traits: { size: { value: "sm" }, value: ["goblin", "humanoid"] },
      attributes: {
        ac: { value: 18 },
        hp: { max: 24, value: 24 },
        speed: { value: 25 },
        immunities: [],
        resistances: [{ type: "fire", value: 2 }],
        weaknesses: [{ type: "cold", value: 3 }],
      },
      saves: {
        fortitude: { value: 5 },
        reflex: { value: 8 },
        will: { value: 6 },
      },
      perception: { mod: 4 },
    },
    items: [
      {
        name: "Torch",
        type: "melee",
        system: {
          bonus: { value: 10 },
          traits: { value: ["agile", "finesse"] },
          damageRolls: {
            r1: { damage: "1d4+1", damageType: "bludgeoning" },
            r2: { damage: "1", damageType: "fire" },
          },
        },
      },
      {
        name: "Arcane Spontaneous Spells",
        type: "spellcastingEntry",
        system: { spelldc: { dc: 17, value: 9 } },
      },
      {
        name: "Breathe Fire",
        type: "spell",
        system: { level: { value: 1 } },
      },
      {
        name: "Goblin Scuttle",
        type: "action",
        system: {
          actionType: { value: "reaction" },
          description: { value: "<p>Steps 5 feet when an ally ends a move adjacent.</p>" },
        },
      },
    ],
  });

  const parsed = parseImportedMonsterJson(foundryNpc);
  assert.equal(parsed.name, "Goblin Pyro");
  assert.equal(parsed.level, 1);
  assert.equal(parsed.size, "small");
  assert.equal(parsed.ac, 18);
  assert.equal(parsed.maxHp, 24);
  assert.equal(parsed.fortitude, 5);
  assert.equal(parsed.reflex, 8);
  assert.equal(parsed.will, 6);
  assert.equal(parsed.perception, 4);
  assert.equal(parsed.attacks.length, 1);
  assert.equal(parsed.attacks[0].name, "Torch");
  assert.equal(parsed.attacks[0].attackBonus, 10);
  assert.equal(parsed.attacks[0].isAgile, true);
  assert.equal(parsed.spellDc, 17);
  assert.equal(parsed.spells?.[0]?.name, "Breathe Fire");
  assert.equal(parsed.abilities?.[0]?.name, "Goblin Scuttle");
  assert.equal(parsed.abilities?.[0]?.actions, "R");
});

test("parseImportedMonsterJson parses PF2e Monster Tool JSON and rejects invalid JSON", () => {
  const monsterToolJson = JSON.stringify({
    name: "Crypt Skeleton",
    level: -1,
    size: "Medium",
    ac: { value: 16 },
    hp: { value: 4 },
    fortitude: { value: 2 },
    reflex: { value: 8 },
    will: { value: 2 },
    perception: { value: 2 },
    speed: "25 ft",
    strikes: [
      {
        name: "Scimitar",
        type: "Melee",
        attack: 6,
        damage: "1d6+2 slashing",
        traits: "forceful, sweep",
      },
    ],
  });

  const parsed = parseImportedMonsterJson(monsterToolJson);
  assert.equal(parsed.name, "Crypt Skeleton");
  assert.equal(parsed.level, -1);
  assert.equal(parsed.ac, 16);
  assert.equal(parsed.maxHp, 4);
  assert.equal(parsed.attacks[0].name, "Scimitar");
  assert.equal(parsed.attacks[0].attackBonus, 6);

  assert.throws(() => parseImportedMonsterJson("{ not valid json"), /Invalid JSON/i);
});

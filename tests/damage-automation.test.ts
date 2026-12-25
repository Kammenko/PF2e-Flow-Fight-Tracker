import test from "node:test";
import assert from "node:assert/strict";
import {
  calculateIwrDamage,
  normalizeDamageType,
  parseAttackEffectNote,
  resolveAutoOutcomeForCombatant,
} from "../src/features/battle/damageAutomation.ts";
import { lookupSpellMetadata } from "../src/features/pathbuilder/spellDict.ts";
import type { BattleCombatant, MonsterTemplate } from "../src/core/types.ts";

const SKELETON_TEMPLATE: MonsterTemplate = {
  id: "tpl-skel",
  slug: "skeleton-guard",
  name: "Skeleton Guard",
  level: -1,
  size: "medium",
  traits: ["Mindless", "Skeleton", "Undead"],
  ac: 16,
  maxHp: 20,
  fortitude: 4,
  reflex: 8,
  will: 2,
  perception: 2,
  speed: "25 ft",
  immunities: ["death effects", "disease", "mental", "poison", "unconscious"],
  resistances: ["cold 5", "electricity 5", "fire 5", "piercing 5", "slashing 5"],
  weaknesses: ["bludgeoning 5", "vitality 5"],
  attacks: [],
  source: "custom",
  updatedAt: 1,
};

const DEMON_TEMPLATE: MonsterTemplate = {
  id: "tpl-demon",
  slug: "shadow-demon",
  name: "Shadow Demon",
  level: 7,
  size: "medium",
  traits: ["Demon", "Fiend", "Incorporeal"],
  ac: 25,
  maxHp: 90,
  fortitude: 13,
  reflex: 18,
  will: 16,
  perception: 16,
  speed: "fly 30 ft",
  immunities: ["poison", "precision"],
  resistances: ["all damage 5 (except force, ghost touch, or vitality)", "physical 10 (except silver)"],
  weaknesses: ["cold iron 5", "fire 5", "area damage 5"],
  attacks: [],
  source: "custom",
  updatedAt: 1,
};

test("normalizeDamageType maps shorthand S/P/B and legacy positive/negative cleanly", () => {
  assert.equal(normalizeDamageType("S"), "slashing");
  assert.equal(normalizeDamageType("P"), "piercing");
  assert.equal(normalizeDamageType("B"), "bludgeoning");
  assert.equal(normalizeDamageType("Positive"), "vitality");
  assert.equal(normalizeDamageType("Negative"), "void");
  assert.equal(normalizeDamageType("Fire"), "fire");
});

test("calculateIwrDamage enforces exact PF2e order: Immunity -> highest Weakness -> highest Resistance", () => {
  // Immunity negates all damage
  const immune = calculateIwrDamage({
    rawDamage: 18,
    damageType: "mental",
    immunities: SKELETON_TEMPLATE.immunities,
    resistances: SKELETON_TEMPLATE.resistances,
    weaknesses: SKELETON_TEMPLATE.weaknesses,
  });
  assert.equal(immune.finalDamage, 0);
  assert.equal(immune.immune, true);
  assert.match(immune.breakdown ?? "", /immune/i);

  // Shorthand "B" triggers bludgeoning weakness (+5)
  const weak = calculateIwrDamage({
    rawDamage: 12,
    damageType: "B",
    immunities: SKELETON_TEMPLATE.immunities,
    resistances: SKELETON_TEMPLATE.resistances,
    weaknesses: SKELETON_TEMPLATE.weaknesses,
  });
  assert.equal(weak.finalDamage, 17);
  assert.equal(weak.weaknessAdded, 5);

  // Shorthand "S" triggers slashing resistance (-5), floored at 0
  const resisted = calculateIwrDamage({
    rawDamage: 3,
    damageType: "S",
    immunities: SKELETON_TEMPLATE.immunities,
    resistances: SKELETON_TEMPLATE.resistances,
    weaknesses: SKELETON_TEMPLATE.weaknesses,
  });
  assert.equal(resisted.finalDamage, 0);
  assert.equal(resisted.resistanceSubtracted, 5);

  // Weakness does NOT trigger when rawDamage is 0 (e.g. Crit Pass basic save)
  const zeroDmg = calculateIwrDamage({
    rawDamage: 0,
    damageType: "bludgeoning",
    weaknesses: ["bludgeoning 5"],
  });
  assert.equal(zeroDmg.finalDamage, 0);
  assert.equal(zeroDmg.weaknessAdded, 0);
});

test("calculateIwrDamage handles all-damage/physical resistances, exceptions, and trait weaknesses", () => {
  // Force bypasses "all damage 5 (except force, ghost touch, or vitality)"
  const forceHit = calculateIwrDamage({
    rawDamage: 20,
    damageType: "force",
    resistances: DEMON_TEMPLATE.resistances,
    weaknesses: DEMON_TEMPLATE.weaknesses,
  });
  assert.equal(forceHit.finalDamage, 20);
  assert.equal(forceHit.resistanceSubtracted, 0);

  // Fireball (fire + area) triggers highest weakness (5) AND all damage 5 resistance -> 20 + 5 - 5 = 20
  const fireballHit = calculateIwrDamage({
    rawDamage: 20,
    damageType: "fire",
    traits: ["area"],
    resistances: DEMON_TEMPLATE.resistances,
    weaknesses: DEMON_TEMPLATE.weaknesses,
  });
  assert.equal(fireballHit.weaknessAdded, 5);
  assert.equal(fireballHit.resistanceSubtracted, 5);
  assert.equal(fireballHit.finalDamage, 20);

  // Silver slashing bypasses physical 10 (except silver), still faces all damage 5 -> 18 - 5 = 13
  const silverHit = calculateIwrDamage({
    rawDamage: 18,
    damageType: "S",
    traits: ["silver"],
    resistances: DEMON_TEMPLATE.resistances,
  });
  assert.equal(silverHit.resistanceSubtracted, 5);
  assert.equal(silverHit.finalDamage, 13);
});

test("parseAttackEffectNote extracts Grab, Knockdown, conditions, and persistent damage", () => {
  const grab = parseAttackEffectNote("plus Grab and 1d6 persistent bleed");
  assert.deepEqual(grab.conditions, ["Grabbed"]);
  assert.equal(grab.persistentDamage.length, 1);
  assert.equal(grab.persistentDamage[0].formula, "1d6");
  assert.equal(grab.persistentDamage[0].damageType, "Bleed");

  const knock = parseAttackEffectNote("plus Knockdown, Frightened 1");
  assert.ok(knock.conditions.includes("Prone"));
  assert.ok(knock.conditions.includes("Frightened 1"));
});

test("Spell DB exposes degree-based conditions & persistent damage for core PF2e spells", () => {
  const fear = lookupSpellMetadata("Fear");
  assert.ok(fear?.conditionsByDegree?.fail?.includes("Frightened 2"));
  assert.ok(fear?.conditionsByDegree?.crit_fail?.includes("Frightened 3"));

  const slow = lookupSpellMetadata("Slow");
  assert.ok(slow?.conditionsByDegree?.fail?.some((c) => c.startsWith("Slowed 1")));
  assert.ok(slow?.conditionsByDegree?.crit_fail?.some((c) => c.startsWith("Slowed 2")));

  const tempest = lookupSpellMetadata("Tempest Surge");
  assert.ok(tempest?.conditionsByDegree?.fail?.some((c) => c.startsWith("Clumsy 2")));
  assert.equal(tempest?.persistentDamageByDegree?.fail?.[0]?.damageType, "Electricity");
});

test("resolveAutoOutcomeForCombatant applies IWR, conditions, and persistent damage cleanly without sticking Flanked", () => {
  const combatant: BattleCombatant = {
    id: "npc-1",
    side: "npc",
    name: "Skeleton Guard",
    monsterTemplateId: "tpl-skel",
    linkedTokenId: "tok-1",
    initiative: 12,
    initiativeBonus: 2,
    ac: 16,
    maxHp: 20,
    currentHp: 20,
    activeConditions: [],
    persistentDamage: [],
    isHiddenFromPlayers: false,
    isDefeated: false,
  };

  const res = resolveAutoOutcomeForCombatant({
    combatant,
    template: SKELETON_TEMPLATE,
    rawDamage: 10,
    damageType: "B",
    conditions: ["Flanked", "Prone", "Frightened 2"],
    persistentDamage: [{ formula: "1d4", damageType: "Fire", flatCheckDc: 15 }],
  });

  // 10 + 5 Bludgeoning Weakness = 15 dmg -> HP 5/20
  assert.equal(res.updatedCombatant.currentHp, 5);
  assert.equal(res.iwr.finalDamage, 15);
  assert.equal(res.updatedCombatant.activeConditions.some((c) => c.name === "Flanked"), false);
  assert.equal(res.updatedCombatant.activeConditions.some((c) => c.name === "Prone"), true);
  assert.equal(res.updatedCombatant.activeConditions.some((c) => c.name === "Frightened" && c.value === 2), true);
  assert.equal(res.updatedCombatant.persistentDamage.length, 1);
  assert.equal(res.updatedCombatant.persistentDamage[0].damageType, "Fire");
});

import test from "node:test";
import assert from "node:assert/strict";
import type { CharacterSheet, SessionResources } from "../src/core/types.ts";
import { normalizeConditions } from "../src/features/combat/conditions.ts";
import {
  applyTenMinuteRest,
  applyDailyPrep,
} from "../src/features/combat/restUtils.ts";

function makeSheet(overrides: Partial<CharacterSheet> = {}): CharacterSheet {
  return {
    id: "c1",
    characterKey: "kyra",
    name: "Kyra",
    ancestry: "Human",
    className: "Cleric",
    level: 5,
    ac: 22,
    maxHp: 58,
    currentHp: 30,
    shield: {
      name: "Steel Shield",
      hardness: 5,
      maxHp: 20,
      currentHp: 8,
      brokenThreshold: 10,
    },
    focusPointsMax: 3,
    weapons: [],
    spellCasters: [],
    activeConditions: [
      { name: "Frightened", value: 2 },
      { name: "Off-Guard" },
      { name: "Shield Raised" },
      { name: "Grabbed" },
      { name: "Prone" },
      { name: "Drained", value: 1 },
    ],
    persistentDamage: [
      { id: "p1", formula: "1d6", damageType: "Fire", flatCheckDc: 15 },
    ],
    heroPoints: 0,
    dying: 0,
    wounded: 2,
    importedAt: 1,
    ...overrides,
  };
}

function makeResources(): SessionResources {
  return {
    characterKey: "kyra",
    expendedSlots: { "sc1:1": 2, "sc1:2": 1 },
    expendedFocusPoints: 2,
  };
}

test("applyTenMinuteRest refocuses +1 FP, clears combat conditions & persistent dmg, heals HP, clears Wounded at full HP, and repairs shield", () => {
  const res = applyTenMinuteRest({
    sheet: makeSheet(),
    resources: makeResources(),
    refocus: true,
    clearCombatState: true,
    healAmount: 30,
    repairShieldAmount: 10,
  });

  assert.equal(res.resources.expendedFocusPoints, 1);
  assert.equal(res.sheet.currentHp, 58);
  assert.equal(res.sheet.wounded, 0); // Cleared automatically on reaching full HP
  assert.equal(res.sheet.shield?.currentHp, 18);
  assert.deepEqual(res.sheet.persistentDamage, []);
  const condNames = normalizeConditions(res.sheet.activeConditions).map((c) => c.name);
  assert.deepEqual(condNames, ["Drained"]);
  assert.ok(res.summary.includes("+1 Focus"));
  assert.ok(res.summary.includes("+28 HP"));
});

test("applyTenMinuteRest respects clearWounded checkbox even when not at full HP", () => {
  const res = applyTenMinuteRest({
    sheet: makeSheet({ currentHp: 30, wounded: 1 }),
    resources: makeResources(),
    refocus: false,
    clearCombatState: false,
    healAmount: 10,
    clearWounded: true,
  });

  assert.equal(res.sheet.currentHp, 40);
  assert.equal(res.sheet.wounded, 0);
  assert.equal(res.resources.expendedFocusPoints, 2);
});

test("applyDailyPrep restores full HP, all spell slots, all focus points, clears Wounded/Dying, and resets Hero Points to 1", () => {
  const res = applyDailyPrep(
    makeSheet({ currentHp: 0, dying: 2, wounded: 2, heroPoints: 0 }),
    makeResources()
  );

  assert.equal(res.sheet.currentHp, 58);
  assert.equal(res.sheet.dying, 0);
  assert.equal(res.sheet.wounded, 0);
  assert.equal(res.sheet.heroPoints, 1);
  assert.deepEqual(res.sheet.persistentDamage, []);
  assert.deepEqual(res.resources.expendedSlots, {});
  assert.equal(res.resources.expendedFocusPoints, 0);
  const condNames = normalizeConditions(res.sheet.activeConditions).map((c) => c.name);
  assert.deepEqual(condNames, ["Drained"]);
});

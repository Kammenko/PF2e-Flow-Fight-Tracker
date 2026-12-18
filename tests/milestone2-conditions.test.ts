import test from "node:test";
import assert from "node:assert/strict";
import type { CharacterSheet } from "../src/core/types.ts";
import {
  VALUED_CONDITIONS,
  normalizeConditions,
  formatCondition,
  upsertCondition,
  stepConditionValue,
  removeCondition,
  tickConditionsOnEndTurn,
  clearStartOfTurnConditions,
  applyHpChangeWithDying,
  resolveDyingRecovery,
  getEffectiveConditions,
} from "../src/features/combat/conditions.ts";

function makeSheet(overrides: Partial<CharacterSheet> = {}): CharacterSheet {
  return {
    id: "char-1",
    characterKey: "valeros",
    name: "Valeros",
    ancestry: "Human",
    className: "Fighter",
    level: 5,
    ac: 23,
    maxHp: 68,
    currentHp: 68,
    focusPointsMax: 2,
    weapons: [],
    spellCasters: [],
    activeConditions: [],
    heroPoints: 1,
    dying: 0,
    wounded: 0,
    importedAt: 1,
    ...overrides,
  };
}

test("VALUED_CONDITIONS includes core PF2e valued conditions", () => {
  for (const name of [
    "Frightened",
    "Sickened",
    "Slowed",
    "Stunned",
    "Drained",
    "Clumsy",
    "Enfeebled",
  ]) {
    assert.ok(VALUED_CONDITIONS.includes(name), `Missing ${name}`);
  }
});

test("normalizeConditions migrates legacy string conditions cleanly without duplicates", () => {
  const result = normalizeConditions([
    "Frightened 2",
    "Prone",
    "Bless (5 rds)",
    { name: "Frightened", value: 2 },
    { name: "Clumsy", value: 1, roundsRemaining: 3 },
  ]);

  assert.deepEqual(result, [
    { name: "Frightened", value: 2 },
    { name: "Prone" },
    { name: "Bless", roundsRemaining: 5 },
    { name: "Clumsy", value: 1, roundsRemaining: 3 },
  ]);
});

test("formatCondition renders valued and timed entries cleanly for UI and Flow", () => {
  assert.equal(formatCondition({ name: "Prone" }), "Prone");
  assert.equal(formatCondition({ name: "Frightened", value: 2 }), "Frightened 2");
  assert.equal(formatCondition({ name: "Bless", roundsRemaining: 10 }), "Bless (10 rds)");
  assert.equal(
    formatCondition({ name: "Frightened", value: 2, roundsRemaining: 3 }),
    "Frightened 2 (3 rds)"
  );
});

test("stepConditionValue and upsertCondition increment, decrement, and remove at 0", () => {
  let sheet = makeSheet();
  sheet = upsertCondition(sheet, { name: "Frightened", value: 1 });
  sheet = stepConditionValue(sheet, "Frightened", 1);
  assert.deepEqual(normalizeConditions(sheet.activeConditions), [
    { name: "Frightened", value: 2 },
  ]);

  sheet = stepConditionValue(sheet, "Frightened", -1);
  assert.deepEqual(normalizeConditions(sheet.activeConditions), [
    { name: "Frightened", value: 1 },
  ]);

  sheet = stepConditionValue(sheet, "Frightened", -1);
  assert.deepEqual(normalizeConditions(sheet.activeConditions), []);

  sheet = upsertCondition(sheet, { name: "Prone" });
  sheet = removeCondition(sheet, "Prone");
  assert.deepEqual(normalizeConditions(sheet.activeConditions), []);
});

test("tickConditionsOnEndTurn decrements Frightened and round durations and removes expired entries", () => {
  const sheet = makeSheet({
    activeConditions: [
      { name: "Frightened", value: 2 },
      { name: "Bless", roundsRemaining: 1 },
      { name: "Haste", roundsRemaining: 4 },
      { name: "Prone" },
    ],
  });

  const ticked = tickConditionsOnEndTurn(sheet);
  assert.deepEqual(normalizeConditions(ticked.sheet.activeConditions), [
    { name: "Frightened", value: 1 },
    { name: "Haste", roundsRemaining: 3 },
    { name: "Prone" },
  ]);
  assert.ok(ticked.expired.includes("Bless"));
  assert.ok(ticked.decremented.some((s) => s.includes("Frightened")));

  const tickedAgain = tickConditionsOnEndTurn(ticked.sheet);
  assert.deepEqual(normalizeConditions(tickedAgain.sheet.activeConditions), [
    { name: "Haste", roundsRemaining: 2 },
    { name: "Prone" },
  ]);
  assert.ok(tickedAgain.expired.includes("Frightened"));
});

test("clearStartOfTurnConditions clears Shield Raised while preserving other conditions", () => {
  const sheet = makeSheet({
    activeConditions: [
      { name: "Shield Raised" },
      { name: "Prone" },
      { name: "Frightened", value: 1 },
    ],
  });
  const next = clearStartOfTurnConditions(sheet);
  assert.deepEqual(normalizeConditions(next.activeConditions), [
    { name: "Prone" },
    { name: "Frightened", value: 1 },
  ]);
});

test("applyHpChangeWithDying triggers Dying = 1 + Wounded (+1 on Crit), adds Unconscious/Prone, and increments Wounded on recovery", () => {
  const healthy = makeSheet({ currentHp: 12, wounded: 1, dying: 0 });
  const downed = applyHpChangeWithDying(healthy, 0);
  assert.equal(downed.triggeredDying, true);
  assert.equal(downed.sheet.currentHp, 0);
  assert.equal(downed.sheet.dying, 2);
  const downedNames = normalizeConditions(downed.sheet.activeConditions).map((c) => c.name);
  assert.ok(downedNames.includes("Unconscious"));
  assert.ok(downedNames.includes("Prone"));

  const critDowned = applyHpChangeWithDying(healthy, 0, { wasCrit: true });
  assert.equal(critDowned.sheet.dying, 3);

  const healed = applyHpChangeWithDying(downed.sheet, 10);
  assert.equal(healed.incrementedWounded, true);
  assert.equal(healed.sheet.dying, 0);
  assert.equal(healed.sheet.wounded, 2);
  assert.ok(
    !normalizeConditions(healed.sheet.activeConditions).some((c) => c.name === "Unconscious")
  );
});

test("resolveDyingRecovery handles Crit Pass, Pass, Fail, Crit Fail, and Hero Point Stabilize", () => {
  const dying2 = makeSheet({ currentHp: 0, dying: 2, wounded: 1, heroPoints: 2 });

  const critPass = resolveDyingRecovery(dying2, "crit_success");
  assert.equal(critPass.dying, 0);
  assert.equal(critPass.wounded, 2);

  const pass = resolveDyingRecovery(dying2, "success");
  assert.equal(pass.dying, 1);
  assert.equal(pass.wounded, 1);

  const fail = resolveDyingRecovery(dying2, "fail");
  assert.equal(fail.dying, 3);

  const critFail = resolveDyingRecovery(dying2, "crit_fail");
  assert.equal(critFail.dying, 4);

  const stabilized = resolveDyingRecovery(dying2, "stabilize_hero_point");
  assert.equal(stabilized.dying, 0);
  assert.equal(stabilized.heroPoints, 0);
  // Heroic Recovery removes Dying without increasing Wounded
  assert.equal(stabilized.wounded, 1);
});

test("getEffectiveConditions formats valued conditions and appends Bloodied for Flow", () => {
  const sheet = makeSheet({
    currentHp: 20,
    maxHp: 68,
    activeConditions: [{ name: "Frightened", value: 2 }, { name: "Prone" }],
  });
  const effective = getEffectiveConditions(sheet);
  assert.ok(effective.includes("Frightened 2"));
  assert.ok(effective.includes("Prone"));
  assert.ok(effective.includes("Bloodied"));
});

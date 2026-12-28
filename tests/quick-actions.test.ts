import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  buildReportActionCommand,
  formatReportActionError,
  normalizeDamageDrafts,
  splitCapturedTargets,
  type QuickTargetOption,
} from "../src/features/combat/quickActionHelpers.ts";
import { buildCommandEnvelope } from "../src/features/connector/client.ts";

describe("Freehand Quick Actions & Hub REPORT_ACTION payload builder", () => {
  it("builds a valid Area REPORT_ACTION matching Hub owlbear-integration.md schema", () => {
    const built = buildReportActionCommand({
      mode: "area",
      fightId: "12",
      actorId: "41",
      name: "Fireball",
      damageRows: [
        { amount: "28", type: "Fire" },
        { amount: "", type: "Force" },
        { amount: "4", type: "Spirit" },
      ],
      targets: ["44", "45", "44"],
      save: { type: "reflex", dc: "24", basic: true },
    });

    assert.equal(built.ok, true);
    if (!built.ok) return;

    assert.deepEqual(built.command, {
      type: "REPORT_ACTION",
      fightId: "12",
      actorId: "41",
      name: "Fireball",
      damage: [
        { amount: 28, type: "fire" },
        { amount: 4, type: "spirit" },
      ],
      save: { type: "reflex", dc: 24, basic: true },
      targets: ["44", "45"],
    });

    // Ensure buildCommandEnvelope accepts REPORT_ACTION
    const env = buildCommandEnvelope(built.command, "req-1");
    assert.equal(env.command.type, "REPORT_ACTION");
  });

  it("builds a valid Strike REPORT_ACTION with multi-damage and single target", () => {
    const built = buildReportActionCommand({
      mode: "strike",
      fightId: "12",
      actorId: "41",
      name: "Smoking Temple Sword",
      damageRows: [
        { amount: "14", type: "slashing" },
        { amount: "3", type: "fire" },
      ],
      targets: ["44"],
      attack: { die: "15", total: "31" },
    });

    assert.equal(built.ok, true);
    if (!built.ok) return;

    assert.deepEqual(built.command, {
      type: "REPORT_ACTION",
      fightId: "12",
      actorId: "41",
      name: "Smoking Temple Sword",
      damage: [
        { amount: 14, type: "slashing" },
        { amount: 3, type: "fire" },
      ],
      attack: { die: 15, total: 31 },
      targets: ["44"],
    });
  });

  it("validates missing targets, missing Save DC, and missing Attack total", () => {
    const noTargets = buildReportActionCommand({
      mode: "area",
      fightId: "12",
      actorId: "41",
      name: "Fireball",
      damageRows: [{ amount: "20", type: "fire" }],
      targets: [],
      save: { type: "reflex", dc: "22", basic: true },
    });
    assert.equal(noTargets.ok, false);

    const badDc = buildReportActionCommand({
      mode: "area",
      fightId: "12",
      actorId: "41",
      name: "Fireball",
      damageRows: [{ amount: "20", type: "fire" }],
      targets: ["44"],
      save: { type: "reflex", dc: "", basic: true },
    });
    assert.equal(badDc.ok, false);

    const badTotal = buildReportActionCommand({
      mode: "strike",
      fightId: "12",
      actorId: "41",
      name: "Fist",
      damageRows: [{ amount: "10", type: "bludgeoning" }],
      targets: ["44"],
      attack: { die: "12", total: "abc" },
    });
    assert.equal(badTotal.ok, false);
  });

  it("splits captured map tokens into enemies vs allies while excluding the caster", () => {
    const combatants: QuickTargetOption[] = [
      { id: "pc-1", name: "Ezren", kind: "pc", linkedTokenId: "tok-ezren" },
      { id: "pc-2", name: "Kyra", kind: "pc", linkedTokenId: "tok-kyra" },
      { id: "npc-1", name: "Goblin 1", kind: "creature", linkedTokenId: "tok-g1" },
      { id: "npc-2", name: "Goblin 2", kind: "creature" },
    ];

    const split = splitCapturedTargets({
      caughtTokens: [
        { id: "tok-ezren", name: "Ezren", position: { x: 0, y: 0 } },
        { id: "tok-kyra", name: "Kyra", position: { x: 100, y: 0 } },
        { id: "tok-g1", name: "Goblin 1", position: { x: 200, y: 0 } },
        { id: "tok-g2-unlinked", name: "Goblin 2", position: { x: 300, y: 0 } },
        { id: "tok-crate", name: "Crate", position: { x: 400, y: 0 } },
      ],
      combatants,
      actorId: "pc-1",
      actorTokenId: "tok-ezren",
    });

    assert.deepEqual(
      split.enemies.map((e) => e.id),
      ["npc-1", "npc-2"]
    );
    assert.deepEqual(
      split.allies.map((a) => a.id),
      ["pc-2"]
    );
    assert.deepEqual(
      split.unmatchedTokens.map((u) => u.name),
      ["Crate"]
    );
  });

  it("formats UNSUPPORTED_COMMAND gracefully and filters empty damage rows", () => {
    assert.deepEqual(
      normalizeDamageDrafts([
        { amount: "0", type: "fire" },
        { amount: "-5", type: "cold" },
        { amount: "12.4", type: "Acid" },
      ]),
      [{ amount: 12, type: "acid" }]
    );

    const msg = formatReportActionError({
      ok: false,
      status: 400,
      code: "UNSUPPORTED_COMMAND",
      error: "Unsupported command",
    });
    assert.match(msg, /REPORT_ACTION/i);
    assert.match(msg, /still filled in/i);
  });
});

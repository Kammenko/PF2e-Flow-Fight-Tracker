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
import {
  computeAoeArea,
  computeDraggedAoeSizeFt,
  interpolateFreehandCells,
  resolveOwnedCasterToken,
} from "../src/features/aoe/pf2eGrid.ts";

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

  it("builds valid Spell REPORT_ACTION commands for both Save and Spell Attack modes", () => {
    const electricArc = buildReportActionCommand({
      mode: "spell",
      spellResolution: "save",
      fightId: "12",
      actorId: "41",
      name: "Electric Arc",
      damageRows: [{ amount: "14", type: "electricity" }],
      targets: ["44", "45"],
      save: { type: "reflex", dc: "23", basic: true },
    });
    assert.equal(electricArc.ok, true);
    if (electricArc.ok) {
      assert.deepEqual(electricArc.command.targets, ["44", "45"]);
      assert.deepEqual(electricArc.command.save, {
        type: "reflex",
        dc: 23,
        basic: true,
      });
    }

    const tkp = buildReportActionCommand({
      mode: "spell",
      spellResolution: "attack",
      fightId: "12",
      actorId: "41",
      name: "Telekinetic Projectile",
      damageRows: [{ amount: "18", type: "bludgeoning" }],
      targets: ["44"],
      attack: { die: "17", total: "28" },
    });
    assert.equal(tkp.ok, true);
    if (tkp.ok) {
      assert.deepEqual(tkp.command.attack, { die: 17, total: 28 });
      assert.equal(tkp.command.save, undefined);
    }
  });
});

describe("PF2e AoE Player-Owned Caster Resolution, Cone & Drawable Freehand Area", () => {
  it("resolves player-owned caster token automatically by createdUserId or name so Cone/Line/Emanation work without manual sheet link", () => {
    const tokens = [
      { id: "tok-gob", name: "Goblin 1", createdUserId: "gm-1", position: { x: 450, y: 150 } },
      { id: "tok-pc", name: "Brannoc Reed", createdUserId: "player-7", position: { x: 150, y: 150 } },
    ];

    const byOwner = resolveOwnedCasterToken({
      tokens,
      playerId: "player-7",
      casterName: "Someone Else",
    });
    assert.equal(byOwner?.id, "tok-pc");

    const byName = resolveOwnedCasterToken({
      tokens,
      playerId: "player-other",
      casterName: "Brannoc Reed",
    });
    assert.equal(byName?.id, "tok-pc");

    // Cone aimed East from Brannoc Reed (cell 1,1) produces PF2e 15-ft cone squares outside caster's space
    const cone = computeAoeArea({
      shape: "cone",
      sizeFt: 15,
      cursorWorld: { x: 450, y: 150 },
      casterToken: byOwner,
      dpi: 100,
      includeCaster: false,
    });
    assert.equal(cone.missingCasterToken, undefined);
    assert.equal(cone.direction, "E");
    assert.equal(cone.cells.length, 7);
    assert.equal(
      cone.cells.some((c) => c.x === 1 && c.y === 1),
      false
    );
  });

  it("computes dragged burst size in 5-ft steps and interpolates freehand drawn grid cells without gaps", () => {
    const draggedFt = computeDraggedAoeSizeFt({
      originWorld: { x: 200, y: 200 },
      cursorWorld: { x: 600, y: 200 },
      dpi: 100,
    });
    assert.equal(draggedFt, 20);

    const painted = interpolateFreehandCells({ x: 0, y: 0 }, { x: 3, y: 1 });
    assert.equal(painted.length, 4);
    assert.deepEqual(painted[0], { x: 0, y: 0 });
    assert.deepEqual(painted[painted.length - 1], { x: 3, y: 1 });
  });
});

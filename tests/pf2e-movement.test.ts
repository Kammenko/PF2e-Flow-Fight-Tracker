import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  calculateFallOutcome,
  evaluatePf2eMovement,
  getClimbDistanceFt,
  resolveHighJumpOutcome,
  resolveLongJumpOutcome,
  shouldFallAtEndOfTurn,
} from "../src/features/movement/pf2eMovementEngine.ts";
import {
  parseMonsterSpeedString,
  parsePathbuilderJson,
} from "../src/features/pathbuilder/parser.ts";
import type { TerrainZone } from "../src/features/movement/types.ts";

describe("Pathbuilder & Monster Speed / Movement Feat Parsing", () => {
  it("parses Land Speed + speedBonus, Fledgling Flight, Quick Jump, and Cat Fall from Pathbuilder JSON", () => {
    const raw = JSON.stringify({
      success: true,
      build: {
        name: "A. S.",
        class: "Monk",
        ancestry: "Strix",
        level: 7,
        attributes: { ancestryhp: 8, classhp: 10, speed: 25, speedBonus: 15 },
        proficiencies: { acrobatics: 4 },
        feats: [
          ["Quick Jump", null, "Skill Feat", 2],
          ["Fledgling Flight", null, "Ancestry Feat", 5],
          ["Cat Fall", null, "Skill Feat", 4],
        ],
        specials: ["Wings (Strix)", "Incredible Movement"],
        weapons: [],
        spellCasters: [],
      },
    });

    const sheet = parsePathbuilderJson(raw);
    assert.equal(sheet.speeds?.land, 40);
    assert.equal(sheet.speeds?.fly, 40);
    assert.equal(sheet.movementFeats?.quickJump, true);
    assert.equal(sheet.movementFeats?.catFall, "expert");
  });

  it("parses monster speed strings into structured CharacterSpeeds", () => {
    const speeds = parseMonsterSpeedString(
      "25 feet, fly 40 feet, climb 20 feet, swim 15 feet"
    );
    assert.deepEqual(speeds, { land: 25, fly: 40, climb: 20, swim: 15 });
  });
});

describe("PF2e Remaster Movement, Terrain, Flight, Jumps, Climbs & Falls", () => {
  it("enforces strict Combat turn action budget and Difficult/Greater Difficult Terrain", () => {
    const zones: TerrainZone[] = [
      {
        id: "dt-1",
        kind: "difficult",
        name: "Rubble",
        minGx: 1,
        maxGx: 2,
        minGy: 0,
        maxGy: 0,
        elevationFt: 0,
        createdAt: 1,
      },
    ];

    // 3 squares East (15 ft) + 2 DT squares (+10 ft) = 25 ft -> 1A for 25 ft Land Speed
    const res1 = evaluatePf2eMovement({
      fromCell: { gx: 0, gy: 0 },
      toCell: { gx: 3, gy: 0 },
      fromElevationFt: 0,
      mode: "land",
      speeds: { land: 25 },
      remainingActions: 1,
      enforceTurnBudget: true,
      zones,
      isPlayer: true,
    });
    assert.equal(res1.allowed, true);
    assert.equal(res1.totalMovementCostFt, 25);
    assert.equal(res1.actionsRequired, 1);

    // 4 squares East (20 ft) + 2 DT (+10 ft) = 30 ft -> needs 2A, blocked when only 1A left
    const res2 = evaluatePf2eMovement({
      fromCell: { gx: 0, gy: 0 },
      toCell: { gx: 4, gy: 0 },
      fromElevationFt: 0,
      mode: "land",
      speeds: { land: 25 },
      remainingActions: 1,
      enforceTurnBudget: true,
      zones,
      isPlayer: true,
    });
    assert.equal(res2.allowed, false);
    assert.equal(res2.exceedsTurnBudget, true);
    assert.equal(res2.actionsRequired, 2);

    // Cannot Step into Difficult Terrain
    const stepBlocked = evaluatePf2eMovement({
      fromCell: { gx: 0, gy: 0 },
      toCell: { gx: 1, gy: 0 },
      fromElevationFt: 0,
      mode: "step",
      speeds: { land: 25 },
      remainingActions: 3,
      enforceTurnBudget: true,
      zones,
      isPlayer: true,
    });
    assert.equal(stepBlocked.allowed, false);
  });

  it("applies exact PF2e Fly upward 2x cost, downward 0.5x cost, ignores ground terrain, and checks airborne End-of-Turn fall", () => {
    const dtZone: TerrainZone = {
      id: "gdt-1",
      kind: "greater_difficult",
      name: "Deep Mud",
      minGx: 1,
      maxGx: 3,
      minGy: 0,
      maxGy: 0,
      elevationFt: 0,
      createdAt: 1,
    };

    // Fly 10 ft horizontally AND +10 ft upward -> upward costs 20 ft, ignores Deep Mud
    const flyUp = evaluatePf2eMovement({
      fromCell: { gx: 0, gy: 0 },
      toCell: { gx: 2, gy: 0 },
      fromElevationFt: 0,
      targetElevationFt: 10,
      mode: "fly",
      speeds: { land: 25, fly: 30 },
      remainingActions: 3,
      enforceTurnBudget: true,
      zones: [dtZone],
      isPlayer: true,
    });
    assert.equal(flyUp.allowed, true);
    assert.equal(flyUp.terrainExtraFt, 0);
    assert.equal(flyUp.verticalCostFt, 20);
    assert.equal(flyUp.totalMovementCostFt, 20);
    assert.equal(flyUp.resultingElevationFt, 10);

    // Airborne without using a Fly action at end of turn -> falls!
    assert.deepEqual(
      shouldFallAtEndOfTurn({
        tokenElevationFt: 15,
        groundElevationFt: 0,
        usedFlyActionThisTurn: false,
      }),
      { falls: true, fallDistanceFt: 15 }
    );
    assert.deepEqual(
      shouldFallAtEndOfTurn({
        tokenElevationFt: 15,
        groundElevationFt: 0,
        usedFlyActionThisTurn: true,
      }),
      { falls: false, fallDistanceFt: 0 }
    );
  });

  it("handles Holes/Pits (Free Leap vs Long Jump DC 15 vs Fall) and Elevated Platforms (Climb DC)", () => {
    const pit20: TerrainZone = {
      id: "pit-1",
      kind: "pit",
      name: "Spike Pit",
      minGx: 1,
      maxGx: 4, // 20 ft wide gap
      minGy: 0,
      maxGy: 0,
      elevationFt: -20,
      dc: 15,
      createdAt: 1,
    };
    const ledge15: TerrainZone = {
      id: "plat-1",
      kind: "platform",
      name: "Balcony",
      minGx: 0,
      maxGx: 0,
      minGy: 1,
      maxGy: 1,
      elevationFt: 15,
      dc: 18,
      createdAt: 1,
    };

    // Crossing 20 ft pit -> requires Long Jump DC 15 (1A with Quick Jump!)
    const jumpEval = evaluatePf2eMovement({
      fromCell: { gx: 0, gy: 0 },
      toCell: { gx: 5, gy: 0 },
      fromElevationFt: 0,
      mode: "land",
      speeds: { land: 40 },
      feats: { quickJump: true },
      remainingActions: 3,
      enforceTurnBudget: true,
      zones: [pit20],
      isPlayer: true,
    });
    assert.equal(jumpEval.requiredChecks.length, 1);
    assert.equal(jumpEval.requiredChecks[0].kind, "long_jump");
    assert.equal(jumpEval.requiredChecks[0].dc, 15);
    assert.equal(jumpEval.requiredChecks[0].actionCost, 1);

    // Stepping into the -20 ft pit -> triggers Fall check
    const fallEval = evaluatePf2eMovement({
      fromCell: { gx: 0, gy: 0 },
      toCell: { gx: 1, gy: 0 },
      fromElevationFt: 0,
      mode: "land",
      speeds: { land: 25, fly: 25 },
      remainingActions: 3,
      enforceTurnBudget: true,
      zones: [pit20],
      isPlayer: true,
    });
    assert.equal(fallEval.requiredChecks[0].kind, "fall");
    assert.equal(fallEval.requiredChecks[0].distanceFt, 20);
    assert.equal(fallEval.requiredChecks[0].canArrestFall, true);

    // Scaling +15 ft balcony -> requires Climb DC 18
    const climbEval = evaluatePf2eMovement({
      fromCell: { gx: 0, gy: 0 },
      toCell: { gx: 0, gy: 1 },
      fromElevationFt: 0,
      mode: "land",
      speeds: { land: 25 },
      remainingActions: 3,
      enforceTurnBudget: true,
      zones: [ledge15],
      isPlayer: true,
    });
    assert.equal(climbEval.requiredChecks[0].kind, "climb");
    assert.equal(climbEval.requiredChecks[0].dc, 18);
  });

  it("calculates Falling damage with Cat Fall, Grab an Edge, Arrest a Fall, and Jump/Climb helpers", () => {
    // 40 ft fall -> 20 dmg & Prone
    const rawFall = calculateFallOutcome({ fallDistanceFt: 40 });
    assert.equal(rawFall.damage, 20);
    assert.equal(rawFall.knockedProne, true);

    // 40 ft fall + Expert Cat Fall (-25 ft) -> 15 ft effective -> 7 dmg
    const catFall = calculateFallOutcome({
      fallDistanceFt: 40,
      catFall: "expert",
    });
    assert.equal(catFall.effectiveFallFt, 15);
    assert.equal(catFall.damage, 7);

    // 30 ft fall + Grab an Edge Crit (-30 ft) -> 0 dmg, not Prone
    const edgeCrit = calculateFallOutcome({
      fallDistanceFt: 30,
      grabEdgeDegree: "crit_success",
    });
    assert.equal(edgeCrit.damage, 0);
    assert.equal(edgeCrit.knockedProne, false);

    // Arrest a Fall -> 0 dmg, not Prone
    const arrest = calculateFallOutcome({
      fallDistanceFt: 80,
      arrestFallSuccess: true,
    });
    assert.equal(arrest.damage, 0);
    assert.equal(arrest.knockedProne, false);

    assert.equal(
      resolveLongJumpOutcome({
        degree: "success",
        checkResult: 23,
        landSpeedFt: 30,
      }).jumpDistanceFt,
      20
    );
    assert.equal(
      resolveHighJumpOutcome({ degree: "crit_success" }).verticalFt,
      8
    );
    assert.equal(
      getClimbDistanceFt({ landSpeedFt: 40, degree: "success" }).distanceFt,
      10
    );
  });

  it("enforces Prone/Grabbed conditions, GM Boundaries, and Hidden Trigger Zones", () => {
    const boundary: TerrainZone = {
      id: "b-1",
      kind: "boundary",
      name: "Locked Gate",
      minGx: 2,
      maxGx: 2,
      minGy: 0,
      maxGy: 2,
      elevationFt: 0,
      createdAt: 1,
    };
    const trigger: TerrainZone = {
      id: "t-1",
      kind: "trigger",
      name: "Crypt Ambush",
      minGx: 1,
      maxGx: 1,
      minGy: 0,
      maxGy: 0,
      elevationFt: 0,
      hidden: true,
      pauseAndAskGm: true,
      createdAt: 1,
    };

    // Prone cannot Stride
    const proneRes = evaluatePf2eMovement({
      fromCell: { gx: 0, gy: 0 },
      toCell: { gx: 1, gy: 0 },
      fromElevationFt: 0,
      mode: "land",
      speeds: { land: 25 },
      activeConditions: ["Prone"],
      enforceTurnBudget: true,
      zones: [],
      isPlayer: true,
    });
    assert.equal(proneRes.allowed, false);

    // Boundary blocks player movement
    const boundRes = evaluatePf2eMovement({
      fromCell: { gx: 0, gy: 0 },
      toCell: { gx: 3, gy: 0 },
      fromElevationFt: 0,
      mode: "land",
      speeds: { land: 25 },
      enforceTurnBudget: false,
      zones: [boundary],
      isPlayer: true,
    });
    assert.equal(boundRes.allowed, false);

    // Trigger zone is detected when crossed
    const trigRes = evaluatePf2eMovement({
      fromCell: { gx: 0, gy: 0 },
      toCell: { gx: 1, gy: 0 },
      fromElevationFt: 0,
      mode: "land",
      speeds: { land: 25 },
      enforceTurnBudget: false,
      zones: [trigger],
      isPlayer: true,
    });
    assert.equal(trigRes.crossedTriggers.length, 1);
    assert.equal(trigRes.crossedTriggers[0].id, "t-1");
  });
});

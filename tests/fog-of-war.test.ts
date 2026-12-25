import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  computeExploredOnlyCells,
  computeVisibleGridCells,
  filterVisibleHiddenTokens,
  hasLineOfSight,
  inferPf2eVisionRangeFt,
  isPointInVisionCone,
  shortestAngleDiffDeg,
  wallPointsToWorldSegments,
} from "../src/features/fog/visibilityMath.ts";
import type {
  FogHiddenTokenInfo,
  FogViewer,
  FogWallSegment,
} from "../src/features/fog/types.ts";

describe("Directional Vision Cone & 2D Wall Raycasting", () => {
  it("handles angle wrap-around across 0/360 degrees accurately", () => {
    assert.equal(shortestAngleDiffDeg(350, 10), 20);
    assert.equal(shortestAngleDiffDeg(10, 350), -20);
    assert.equal(shortestAngleDiffDeg(-90, 270), 0);
  });

  it("restricts sight strictly to facing direction cone and respects range", () => {
    // Viewer at (0, 0) facing East (0 deg) with 90-degree cone and 300px range
    const viewer: FogViewer = {
      tokenId: "pc-1",
      position: { x: 0, y: 0 },
      facingDeg: 0,
      coneAngleDeg: 90,
      rangePx: 300,
    };

    // Straight ahead within range -> visible
    assert.equal(
      isPointInVisionCone({ viewer, target: { x: 200, y: 0 }, walls: [] }),
      true
    );
    // 30 deg off-axis within 90 deg (+/-45) cone -> visible
    assert.equal(
      isPointInVisionCone({ viewer, target: { x: 173, y: 100 }, walls: [] }),
      true
    );
    // Directly behind viewer -> NOT visible
    assert.equal(
      isPointInVisionCone({ viewer, target: { x: -150, y: 0 }, walls: [] }),
      false
    );
    // Directly to the side (90 deg > 45 deg half-cone) -> NOT visible
    assert.equal(
      isPointInVisionCone({ viewer, target: { x: 0, y: 150 }, walls: [] }),
      false
    );
    // Beyond range -> NOT visible
    assert.equal(
      isPointInVisionCone({ viewer, target: { x: 400, y: 0 }, walls: [] }),
      false
    );
  });

  it("supports 360-degree full vision when GM sets coneAngleDeg to 360", () => {
    const viewer: FogViewer = {
      tokenId: "pc-1",
      position: { x: 0, y: 0 },
      facingDeg: 0,
      coneAngleDeg: 360,
      rangePx: 300,
    };

    assert.equal(
      isPointInVisionCone({ viewer, target: { x: -200, y: 0 }, walls: [] }),
      true
    );
    assert.equal(
      isPointInVisionCone({ viewer, target: { x: 0, y: -200 }, walls: [] }),
      true
    );
  });

  it("blocks sight behind closed walls/doors and opens sight when door blocking is false", () => {
    const closedDoor: FogWallSegment = {
      wallId: "door-1",
      a: { x: 100, y: -100 },
      b: { x: 100, y: 100 },
      blocking: true,
      isDoor: true,
    };

    assert.equal(
      hasLineOfSight({ x: 0, y: 0 }, { x: 200, y: 0 }, [closedDoor]),
      false
    );
    assert.equal(
      hasLineOfSight({ x: 0, y: 0 }, { x: 200, y: 0 }, [
        { ...closedDoor, blocking: false },
      ]),
      true
    );
  });

  it("transforms rotated wall polyline points into world-space segments", () => {
    const segs = wallPointsToWorldSegments({
      wallId: "w-1",
      points: [
        { x: 0, y: 0 },
        { x: 100, y: 0 },
      ],
      position: { x: 50, y: 50 },
      rotationDeg: 90,
      blocking: true,
    });
    assert.equal(segs.length, 1);
    assert.ok(Math.abs(segs[0].a.x - 50) < 1e-4);
    assert.ok(Math.abs(segs[0].a.y - 50) < 1e-4);
    assert.ok(Math.abs(segs[0].b.x - 50) < 1e-4);
    assert.ok(Math.abs(segs[0].b.y - 150) < 1e-4);
  });
});

describe("3-State Fog of War (Unexplored / Explored Static Map / Live Hidden Tokens)", () => {
  const dpi = 100;
  const enemyEast: FogHiddenTokenInfo = {
    tokenId: "gob-1",
    name: "Goblin 1",
    position: { x: 250, y: 50 },
    rotation: 0,
    scale: { x: 1, y: 1 },
    isStealthed: false,
  };
  const enemyWest: FogHiddenTokenInfo = {
    tokenId: "gob-2",
    name: "Goblin 2",
    position: { x: -250, y: 50 },
    rotation: 0,
    scale: { x: 1, y: 1 },
    isStealthed: false,
  };
  const stealthedEnemyEast: FogHiddenTokenInfo = {
    tokenId: "rogue-1",
    name: "Hidden Assassin",
    position: { x: 150, y: 50 },
    rotation: 0,
    scale: { x: 1, y: 1 },
    isStealthed: true,
  };

  it("keeps explored tiles dimmed after turning away while hiding live tokens outside active cone", () => {
    // 1. Player faces East (0 deg): sees East cells + enemyEast (NOT stealthedEnemyEast or enemyWest)
    const viewerFacingEast: FogViewer = {
      tokenId: "pc-1",
      position: { x: 50, y: 50 },
      facingDeg: 0,
      coneAngleDeg: 90,
      rangePx: 300,
    };

    const visibleEast = computeVisibleGridCells({
      viewers: [viewerFacingEast],
      walls: [],
      dpi,
    });
    assert.equal(visibleEast.has("2,0"), true);
    assert.equal(visibleEast.has("-2,0"), false);

    const seenLookingEast = filterVisibleHiddenTokens({
      mode: "directional_individual",
      hiddenTokens: [enemyEast, enemyWest, stealthedEnemyEast],
      viewers: [viewerFacingEast],
      walls: [],
      dpi,
    });
    assert.deepEqual(
      seenLookingEast.map((t) => t.tokenId),
      ["gob-1"]
    );

    // 2. Player turns West (180 deg): East cell "2,0" stays in explored memory (dimmed map),
    //    but live enemyEast VANISHES from player view while enemyWest appears!
    const explored = new Set(visibleEast);
    const viewerFacingWest: FogViewer = {
      ...viewerFacingEast,
      facingDeg: 180,
    };
    const visibleWest = computeVisibleGridCells({
      viewers: [viewerFacingWest],
      walls: [],
      dpi,
    });
    for (const k of visibleWest) explored.add(k);

    const exploredOnly = computeExploredOnlyCells(explored, visibleWest);
    assert.equal(exploredOnly.has("2,0"), true); // Dimmed static map remembered!
    assert.equal(exploredOnly.has("-2,0"), false); // Actively viewed right now!

    const seenLookingWest = filterVisibleHiddenTokens({
      mode: "directional_individual",
      hiddenTokens: [enemyEast, enemyWest, stealthedEnemyEast],
      viewers: [viewerFacingWest],
      walls: [],
      dpi,
    });
    assert.deepEqual(
      seenLookingWest.map((t) => t.tokenId),
      ["gob-2"]
    );
  });

  it("reveals all non-stealthed tokens immediately in reveal_all mode (Everyone Sees Everything)", () => {
    const visibleAll = filterVisibleHiddenTokens({
      mode: "reveal_all",
      hiddenTokens: [enemyEast, enemyWest, stealthedEnemyEast],
      viewers: [],
      walls: [],
      dpi,
    });
    assert.deepEqual(
      visibleAll.map((t) => t.tokenId),
      ["gob-1", "gob-2"]
    );
  });

  it("infers sensible PF2e vision range for Darkvision and Low-Light Vision sheets", () => {
    assert.equal(
      inferPf2eVisionRangeFt({ ancestry: "Dwarf", combatFeats: { featNames: [] } }, 30),
      60
    );
    assert.equal(
      inferPf2eVisionRangeFt({ ancestry: "Elf", combatFeats: { featNames: [] } }, 30),
      45
    );
    assert.equal(
      inferPf2eVisionRangeFt({ ancestry: "Human", combatFeats: { featNames: [] } }, 30),
      30
    );
  });
});

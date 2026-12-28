import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  computeExploredOnlyCells,
  computeUnexploredCellRuns,
  computeVisibleGridCells,
  detectWeakSensePings,
  evaluateClickMovePath,
  filterVisibleHiddenTokens,
  hasLineOfSight,
  inferPf2eVisionRangeFt,
  inferPf2eWeakSenses,
  isPointInVisionCone,
  mergeGridCellsToHorizontalRuns,
  resolvePlayerViewerTokenIds,
  shortestAngleDiffDeg,
  wallPointsToWorldSegments,
} from "../src/features/fog/visibilityMath.ts";
import {
  DEFAULT_FOG_CONFIG,
  DEFAULT_WEAK_SENSES,
  getEffectiveConeAngleDeg,
  type FogHiddenTokenInfo,
  type FogViewer,
  type FogWallSegment,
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

  it("defaults to PF2e RAW 360° vision unless directionalVisionEnabled is opted in", () => {
    assert.equal(DEFAULT_FOG_CONFIG.directionalVisionEnabled, false);
    assert.equal(getEffectiveConeAngleDeg(DEFAULT_FOG_CONFIG), 360);
    assert.equal(
      getEffectiveConeAngleDeg(DEFAULT_FOG_CONFIG, { coneAngleDeg: 90 }),
      360
    );
    assert.equal(
      getEffectiveConeAngleDeg(
        { directionalVisionEnabled: true, defaultConeAngleDeg: 110 },
        undefined
      ),
      110
    );
    assert.equal(
      getEffectiveConeAngleDeg(
        { directionalVisionEnabled: true, defaultConeAngleDeg: 110 },
        { coneAngleDeg: 90 }
      ),
      90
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

  it("merges adjacent grid cells into disjoint horizontal runs for local-only player fog", () => {
    const runs = mergeGridCellsToHorizontalRuns(
      new Set(["0,0", "1,0", "2,0", "5,0", "0,1", "1,1"])
    );
    assert.deepEqual(runs, [
      { gx: 0, gy: 0, widthCells: 3 },
      { gx: 5, gy: 0, widthCells: 1 },
      { gx: 0, gy: 1, widthCells: 2 },
    ]);

    const unexplored = computeUnexploredCellRuns({
      bounds: { minGx: 0, maxGx: 3, minGy: 0, maxGy: 0 },
      visibleCells: new Set(["1,0"]),
      exploredCells: new Set(["2,0"]),
    });
    assert.deepEqual(unexplored, [
      { gx: 0, gy: 0, widthCells: 1 },
      { gx: 3, gy: 0, widthCells: 1 },
    ]);
  });
});

describe("Weak / Imprecise Senses (Hearing, Scent, Tremorsense)", () => {
  const dpi = 100; // 100 px = 5 ft -> 30 ft = 600 px, muffled half-range = 300 px

  it("detects unseen enemies behind the player via Hearing & Scent without revealing stealthed or visible ones", () => {
    const viewer: FogViewer = {
      tokenId: "pc-1",
      position: { x: 0, y: 0 },
      facingDeg: 0, // facing East
      coneAngleDeg: 90,
      rangePx: 600,
      weakSenses: [
        { kind: "hearing", rangeFt: 30, throughWalls: true, enabled: true },
        { kind: "scent", rangeFt: 30, throughWalls: false, enabled: true },
      ],
    };

    const hiddenTokens: FogHiddenTokenInfo[] = [
      // Behind player (West, 200 px = 10 ft) -> detected!
      {
        tokenId: "gob-behind",
        name: "Sneaky Goblin",
        position: { x: -200, y: 0 },
        rotation: 0,
        scale: { x: 1, y: 1 },
        isStealthed: false,
      },
      // Already seen in front -> skipped by weak senses (live token already shown)
      {
        tokenId: "gob-front",
        name: "Visible Goblin",
        position: { x: 200, y: 0 },
        rotation: 0,
        scale: { x: 1, y: 1 },
        isStealthed: false,
      },
      // Stealthed creature right behind -> never leaks!
      {
        tokenId: "rogue-stealth",
        name: "Stealthed Rogue",
        position: { x: -100, y: 0 },
        rotation: 0,
        scale: { x: 1, y: 1 },
        isStealthed: true,
      },
    ];

    const pings = detectWeakSensePings({
      mode: "directional_individual",
      hiddenTokens,
      visibleTokenIds: new Set(["gob-front"]),
      viewers: [viewer],
      walls: [],
      dpi,
    });

    assert.equal(pings.length, 1);
    assert.equal(pings[0].tokenId, "gob-behind");
    assert.equal(pings[0].muffled, false);
  });

  it("halves Hearing range through walls (muffled), blocks Scent with walls, and lets Tremorsense penetrate walls", () => {
    const wall: FogWallSegment = {
      wallId: "w-1",
      a: { x: -100, y: -300 },
      b: { x: -100, y: 300 },
      blocking: true,
    };

    const enemyCloseBehindWall: FogHiddenTokenInfo = {
      tokenId: "e-close",
      name: "Close Orc",
      position: { x: -250, y: 0 }, // 12.5 ft (inside 15 ft half-hearing range)
      rotation: 0,
      scale: { x: 1, y: 1 },
      isStealthed: false,
    };
    const enemyFarBehindWall: FogHiddenTokenInfo = {
      tokenId: "e-far",
      name: "Far Orc",
      position: { x: -450, y: 0 }, // 22.5 ft (outside 15 ft muffled hearing, inside 30 ft tremorsense)
      rotation: 0,
      scale: { x: 1, y: 1 },
      isStealthed: false,
    };

    // Hearing (30 ft) detects close enemy muffled, misses far enemy behind wall
    const hearingPings = detectWeakSensePings({
      mode: "directional_individual",
      hiddenTokens: [enemyCloseBehindWall, enemyFarBehindWall],
      visibleTokenIds: new Set(),
      viewers: [
        {
          tokenId: "pc-1",
          position: { x: 0, y: 0 },
          facingDeg: 0,
          coneAngleDeg: 90,
          rangePx: 600,
          weakSenses: [
            { kind: "hearing", rangeFt: 30, throughWalls: true, enabled: true },
          ],
        },
      ],
      walls: [wall],
      dpi,
    });
    assert.deepEqual(
      hearingPings.map((p) => ({ id: p.tokenId, muffled: p.muffled })),
      [{ id: "e-close", muffled: true }]
    );

    // Scent (throughWalls: false) is blocked by the solid wall
    const scentPings = detectWeakSensePings({
      mode: "directional_individual",
      hiddenTokens: [enemyCloseBehindWall],
      visibleTokenIds: new Set(),
      viewers: [
        {
          tokenId: "pc-1",
          position: { x: 0, y: 0 },
          facingDeg: 0,
          coneAngleDeg: 90,
          rangePx: 600,
          weakSenses: [
            { kind: "scent", rangeFt: 30, throughWalls: false, enabled: true },
          ],
        },
      ],
      walls: [wall],
      dpi,
    });
    assert.equal(scentPings.length, 0);

    // Tremorsense (throughWalls: true) detects BOTH close & far enemies through the wall!
    const tremorPings = detectWeakSensePings({
      mode: "directional_individual",
      hiddenTokens: [enemyCloseBehindWall, enemyFarBehindWall],
      visibleTokenIds: new Set(),
      viewers: [
        {
          tokenId: "pc-1",
          position: { x: 0, y: 0 },
          facingDeg: 0,
          coneAngleDeg: 90,
          rangePx: 600,
          weakSenses: [
            {
              kind: "tremorsense",
              rangeFt: 30,
              throughWalls: true,
              enabled: true,
            },
          ],
        },
      ],
      walls: [wall],
      dpi,
    });
    assert.deepEqual(
      tremorPings.map((p) => p.tokenId),
      ["e-close", "e-far"]
    );
  });

  it("auto-enables PF2e Scent/Tremorsense from character ancestry or feats", () => {
    const senses = inferPf2eWeakSenses(
      { ancestry: "Kholo", combatFeats: { featNames: ["Tremorsense"] } },
      DEFAULT_WEAK_SENSES
    );
    assert.equal(senses.find((s) => s.kind === "scent")?.enabled, true);
    assert.equal(senses.find((s) => s.kind === "tremorsense")?.enabled, true);
  });

  it("resolves player viewer tokens via GM owner assignment, __ALL__ shared lights, OBR creator, or fallback", () => {
    const config = {
      ...DEFAULT_FOG_CONFIG,
      mode: "directional_individual" as const,
      tokenOverrides: {
        "tok-gm-assigned": {
          tokenId: "tok-gm-assigned",
          ownerPlayerId: "player-1",
        },
        "tok-shared-torch": {
          tokenId: "tok-shared-torch",
          ownerPlayerId: "__ALL__",
        },
        "tok-other": {
          tokenId: "tok-other",
          ownerPlayerId: "player-2",
        },
      },
    };

    const resolved = resolvePlayerViewerTokenIds({
      mode: "directional_individual",
      playerId: "player-1",
      playerName: "Alice",
      linkedSheetTokenIds: [],
      config,
      sceneTokens: [
        { id: "tok-gm-assigned", createdUserId: "gm" },
        { id: "tok-shared-torch", createdUserId: "gm" },
        { id: "tok-other", createdUserId: "gm" },
        { id: "tok-self-created", createdUserId: "player-1" },
      ],
    });
    assert.deepEqual(
      Array.from(resolved).sort(),
      ["tok-gm-assigned", "tok-self-created", "tok-shared-torch"]
    );

    // Fallback works when nothing else matches
    const fallbackOnly = resolvePlayerViewerTokenIds({
      mode: "directional_individual",
      playerId: "player-3",
      playerName: "Bob",
      linkedSheetTokenIds: [],
      playerFallbackTokenId: "tok-bob",
      config: DEFAULT_FOG_CONFIG,
      sceneTokens: [{ id: "tok-bob", createdUserId: "gm" }],
    });
    assert.deepEqual(Array.from(fallbackOnly), ["tok-bob"]);
  });
});

describe("Click-to-Move Path Validation & Facing", () => {
  it("snaps destination to grid center, computes PF2e 5-10-5 distance, checks wall collision, and faces travel direction", () => {
    const dpi = 100;
    const wall: FogWallSegment = {
      wallId: "w-1",
      a: { x: 200, y: -100 },
      b: { x: 200, y: 300 },
      blocking: true,
    };

    // Diagonal move 2 squares SE: (0,0) -> (2,2) = 5 + 10 = 15 ft, unblocked when no wall
    const openMove = evaluateClickMovePath({
      fromPosition: { x: 50, y: 50 },
      targetPointer: { x: 240, y: 260 },
      dpi,
      walls: [],
      blockThroughWalls: true,
      facingOffsetDeg: -90,
      currentRotationDeg: 0,
    });
    assert.deepEqual(openMove.toCell, { gx: 2, gy: 2 });
    assert.deepEqual(openMove.snappedPosition, { x: 250, y: 250 });
    assert.equal(openMove.distanceFt, 15);
    assert.equal(openMove.blockedByWall, false);
    // Moving SE (+45 deg screen) with Top-facing token (-90 offset) -> rotation 135 deg
    assert.equal(Math.round(openMove.facingRotationDeg), 135);

    // Same move with wall at x=200 -> blocked!
    const blockedMove = evaluateClickMovePath({
      fromPosition: { x: 50, y: 50 },
      targetPointer: { x: 240, y: 260 },
      dpi,
      walls: [wall],
      blockThroughWalls: true,
      facingOffsetDeg: -90,
      currentRotationDeg: 0,
    });
    assert.equal(blockedMove.blockedByWall, true);
  });
});

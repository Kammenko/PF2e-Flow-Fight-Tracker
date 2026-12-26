import type {
  CatFallRank,
  CharacterSpeeds,
  DegreeOfSuccess,
  MovementFeats,
} from "../../core/types";
import type {
  MovementEvaluationInput,
  MovementEvaluationResult,
  MovementMode,
  RequiredMovementCheck,
  TerrainZone,
} from "./types.ts";

/**
 * Traces all grid cells intersected by the straight line from `fromCell` to
 * `toCell` (excluding start cell when start !== end) using supercover stepping.
 */
export function traceGridPath(
  from: { gx: number; gy: number },
  to: { gx: number; gy: number }
): Array<{ gx: number; gy: number }> {
  const cells: Array<{ gx: number; gy: number }> = [];
  let x = from.gx;
  let y = from.gy;
  const dx = Math.abs(to.gx - from.gx);
  const dy = Math.abs(to.gy - from.gy);
  const sx = from.gx < to.gx ? 1 : -1;
  const sy = from.gy < to.gy ? 1 : -1;
  let err = dx - dy;

  const maxSteps = dx + dy + 2;
  for (let i = 0; i < maxSteps; i++) {
    if (x === to.gx && y === to.gy) {
      if (cells.length === 0 || cells[cells.length - 1].gx !== x || cells[cells.length - 1].gy !== y) {
        cells.push({ gx: x, gy: y });
      }
      break;
    }
    const e2 = 2 * err;
    if (e2 > -dy) {
      err -= dy;
      x += sx;
    }
    if (e2 < dx) {
      err += dx;
      y += sy;
    }
    cells.push({ gx: x, gy: y });
  }
  return cells;
}

/** Exact PF2e 5-10-5 alternating diagonal grid distance in feet. */
export function computePf2e5105DistanceFt(
  from: { gx: number; gy: number },
  to: { gx: number; gy: number }
): number {
  const dx = Math.abs(to.gx - from.gx);
  const dy = Math.abs(to.gy - from.gy);
  const diag = Math.min(dx, dy);
  const straight = Math.max(dx, dy) - diag;
  return (straight + diag + Math.floor(diag / 2)) * 5;
}

/** Returns all zones containing grid cell `(gx, gy)`. */
export function getZonesAtCell(
  gx: number,
  gy: number,
  zones: TerrainZone[]
): TerrainZone[] {
  return zones.filter(
    (z) => gx >= z.minGx && gx <= z.maxGx && gy >= z.minGy && gy <= z.maxGy
  );
}

/**
 * Resolves the effective ground floor elevation (in feet) at cell `(gx, gy)`.
 * Platforms (`> 0`) take highest elevation; Pits (`< 0`) take deepest floor if no platform overrides.
 */
export function getGroundElevationAtCell(
  gx: number,
  gy: number,
  zones: TerrainZone[],
  opts?: { includeHiddenPits?: boolean }
): number {
  const matching = getZonesAtCell(gx, gy, zones);
  let maxPlatform = 0;
  let minPit = 0;
  for (const z of matching) {
    if (z.kind === "platform" && z.elevationFt > maxPlatform) {
      maxPlatform = z.elevationFt;
    }
    if (z.kind === "pit" && z.elevationFt < minPit) {
      if (!z.hidden || opts?.includeHiddenPits) {
        minPit = z.elevationFt;
      }
    }
  }
  return maxPlatform > 0 ? maxPlatform : minPit;
}

/**
 * PF2e Remaster free horizontal Leap clearance distance:
 * - Land Speed < 15 ft -> 0 ft (cannot Leap)
 * - Land Speed 15..25 ft -> 10 ft (+5 ft with Powerful Leap)
 * - Land Speed 30+ ft -> 15 ft (+5 ft with Powerful Leap)
 */
export function getFreeHorizontalLeapFt(
  landSpeedFt: number,
  feats?: MovementFeats
): number {
  if (landSpeedFt < 15) return 0;
  const base = landSpeedFt >= 30 ? 15 : 10;
  return base + (feats?.powerfulLeap ? 5 : 0);
}

/**
 * PF2e Remaster free vertical Leap height:
 * - 3 ft normally, or 5 ft with Powerful Leap.
 */
export function getFreeVerticalLeapFt(feats?: MovementFeats): number {
  return feats?.powerfulLeap ? 5 : 3;
}

/**
 * PF2e Remaster Falling Damage & Prone calculation:
 * - Falls <= 5 ft deal 0 damage and do NOT knock Prone.
 * - Falls > 5 ft deal `floor(effectiveDistance / 2)` Bludgeoning damage and knock Prone if damage > 0.
 * - Cat Fall reduces effective distance: Trained -10 ft, Expert -25 ft, Master -50 ft, Legendary = 0 dmg & never Prone!
 * - Grab an Edge (Reaction): Success -20 ft, Crit Success -30 ft.
 * - Arrest a Fall (Reaction, requires Fly Speed): Success/Crit = 0 dmg & never Prone!
 */
export function calculateFallOutcome(params: {
  fallDistanceFt: number;
  catFall?: CatFallRank;
  grabEdgeDegree?: DegreeOfSuccess;
  arrestFallSuccess?: boolean;
}): {
  rawFallFt: number;
  effectiveFallFt: number;
  damage: number;
  knockedProne: boolean;
  note: string;
} {
  const rawFallFt = Math.max(0, Math.round(params.fallDistanceFt));
  if (rawFallFt <= 5) {
    return {
      rawFallFt,
      effectiveFallFt: rawFallFt,
      damage: 0,
      knockedProne: false,
      note: `Dropped ${rawFallFt} ft (<= 5 ft — safe landing, 0 damage).`,
    };
  }

  if (params.arrestFallSuccess) {
    return {
      rawFallFt,
      effectiveFallFt: 0,
      damage: 0,
      knockedProne: false,
      note: `Arrested a ${rawFallFt} ft fall (0 damage, landed safely).`,
    };
  }

  if (params.catFall === "legendary") {
    return {
      rawFallFt,
      effectiveFallFt: 0,
      damage: 0,
      knockedProne: false,
      note: `Cat Fall (Legendary): landed safely from ${rawFallFt} ft (0 damage, not Prone).`,
    };
  }

  let reduction = 0;
  const notes: string[] = [];

  if (params.catFall === "trained") {
    reduction += 10;
    notes.push("Cat Fall -10 ft");
  } else if (params.catFall === "expert") {
    reduction += 25;
    notes.push("Cat Fall -25 ft");
  } else if (params.catFall === "master") {
    reduction += 50;
    notes.push("Cat Fall -50 ft");
  }

  if (params.grabEdgeDegree === "crit_success") {
    reduction += 30;
    notes.push("Grab an Edge (Crit) -30 ft");
  } else if (params.grabEdgeDegree === "success") {
    reduction += 20;
    notes.push("Grab an Edge -20 ft");
  }

  const effectiveFallFt = Math.max(0, rawFallFt - reduction);
  const damage = effectiveFallFt > 5 ? Math.floor(effectiveFallFt / 2) : 0;
  const knockedProne = damage > 0;
  const suffix = notes.length > 0 ? ` (${notes.join(", ")})` : "";

  return {
    rawFallFt,
    effectiveFallFt,
    damage,
    knockedProne,
    note:
      damage > 0
        ? `Fell ${rawFallFt} ft${suffix} -> ${damage} Bludgeoning damage & Prone.`
        : `Fell ${rawFallFt} ft${suffix} -> 0 damage, landed on feet.`,
  };
}

/**
 * PF2e Remaster Climb distance on 1-action Athletics check:
 * - Base 5 ft, +5 ft per 20 ft of Land Speed above 20 (or full Climb Speed automatically).
 * - Crit Success adds +5 ft.
 */
export function getClimbDistanceFt(params: {
  landSpeedFt: number;
  climbSpeedFt?: number;
  degree: DegreeOfSuccess;
}): { distanceFt: number; fell: boolean; note: string } {
  if (params.climbSpeedFt && params.climbSpeedFt > 0) {
    return {
      distanceFt: params.climbSpeedFt,
      fell: false,
      note: `Climbed up to ${params.climbSpeedFt} ft using Climb Speed (no check).`,
    };
  }
  const baseMove = 5 + Math.floor(Math.max(0, params.landSpeedFt - 20) / 20) * 5;
  if (params.degree === "crit_success") {
    const dist = baseMove + 5;
    return {
      distanceFt: dist,
      fell: false,
      note: `Climb Crit Success: moved ${dist} ft.`,
    };
  }
  if (params.degree === "success") {
    return {
      distanceFt: baseMove,
      fell: false,
      note: `Climb Success: moved ${baseMove} ft.`,
    };
  }
  if (params.degree === "fail") {
    return {
      distanceFt: 0,
      fell: false,
      note: "Climb Fail: made no progress.",
    };
  }
  return {
    distanceFt: 0,
    fell: true,
    note: "Climb Crit Fail: lost grip and fell!",
  };
}

/**
 * PF2e Remaster Long Jump distance helper (flat DC 15 Athletics):
 * - Success/Crit: check result rounded down to nearest 5 ft, capped at Land Speed (unless Cloud Jump).
 * - Fail: normal free horizontal Leap.
 * - Crit Fail: normal free horizontal Leap, then fall Prone.
 */
export function resolveLongJumpOutcome(params: {
  degree: DegreeOfSuccess;
  checkResult?: number;
  landSpeedFt: number;
  feats?: MovementFeats;
}): { jumpDistanceFt: number; landedProne: boolean; note: string } {
  const normalLeap = getFreeHorizontalLeapFt(params.landSpeedFt, params.feats);
  if (params.degree === "crit_success" || params.degree === "success") {
    const raw = params.checkResult ?? (params.degree === "crit_success" ? 25 : 15);
    const rounded = Math.floor(raw / 5) * 5;
    const cap = params.feats?.cloudJump
      ? params.landSpeedFt * 3
      : params.landSpeedFt;
    const jumpDistanceFt = Math.max(normalLeap, Math.min(cap, rounded));
    return {
      jumpDistanceFt,
      landedProne: false,
      note: `Long Jump (${params.degree === "crit_success" ? "Crit" : "Success"}): cleared ${jumpDistanceFt} ft.`,
    };
  }
  if (params.degree === "fail") {
    return {
      jumpDistanceFt: normalLeap,
      landedProne: false,
      note: `Long Jump Fail: only Leaped ${normalLeap} ft.`,
    };
  }
  return {
    jumpDistanceFt: normalLeap,
    landedProne: true,
    note: `Long Jump Crit Fail: Leaped ${normalLeap} ft and landed Prone!`,
  };
}

/**
 * PF2e Remaster High Jump outcome helper (DC 30 Athletics):
 * - Crit Success: up to 8 ft vertical (or 5 ft vertical + 10 ft horizontal).
 * - Success: up to 5 ft vertical.
 * - Fail: normal vertical Leap (3 ft, or 5 ft Powerful Leap).
 * - Crit Fail: no Leap, fall Prone in starting space.
 */
export function resolveHighJumpOutcome(params: {
  degree: DegreeOfSuccess;
  feats?: MovementFeats;
}): { verticalFt: number; landedProne: boolean; note: string } {
  if (params.degree === "crit_success") {
    return {
      verticalFt: 8,
      landedProne: false,
      note: "High Jump Crit Success: cleared up to 8 ft vertically!",
    };
  }
  if (params.degree === "success") {
    return {
      verticalFt: 5,
      landedProne: false,
      note: "High Jump Success: cleared up to 5 ft vertically.",
    };
  }
  if (params.degree === "fail") {
    const base = getFreeVerticalLeapFt(params.feats);
    return {
      verticalFt: base,
      landedProne: false,
      note: `High Jump Fail: normal vertical Leap (${base} ft).`,
    };
  }
  return {
    verticalFt: 0,
    landedProne: true,
    note: "High Jump Crit Fail: failed to jump and fell Prone!",
  };
}

/**
 * Checks whether an airborne creature must fall at End of Turn because it did
 * not take a Fly action this turn (PF2e Player Core Fly rule).
 */
export function shouldFallAtEndOfTurn(params: {
  tokenElevationFt: number;
  groundElevationFt: number;
  usedFlyActionThisTurn?: boolean;
}): { falls: boolean; fallDistanceFt: number } {
  const heightAboveGround = params.tokenElevationFt - params.groundElevationFt;
  if (heightAboveGround > 0 && !params.usedFlyActionThisTurn) {
    return { falls: true, fallDistanceFt: heightAboveGround };
  }
  return { falls: false, fallDistanceFt: 0 };
}

function getEffectiveSpeedForMode(
  mode: MovementMode,
  speeds: CharacterSpeeds,
  encumbered: boolean
): number {
  const penalty = encumbered ? 10 : 0;
  const applyPenalty = (v: number) => Math.max(5, v - penalty);

  if (mode === "step" || mode === "crawl") return 5;
  if (mode === "fly") return speeds.fly ? applyPenalty(speeds.fly) : 0;
  if (mode === "climb") {
    return speeds.climb ? applyPenalty(speeds.climb) : 5;
  }
  if (mode === "swim") {
    return speeds.swim ? applyPenalty(speeds.swim) : 5;
  }
  if (mode === "burrow") return speeds.burrow ? applyPenalty(speeds.burrow) : 0;
  return applyPenalty(speeds.land || 25);
}

/**
 * Master PF2e Remaster movement evaluator for Click-to-Move & Exploration checks.
 * Evaluates conditions, speeds (Land/Fly/Climb/Swim/Burrow/Step/Crawl), terrain
 * costs, holes/pits (Leap / Long Jump / Fall), elevated heights (High Jump / Climb),
 * hidden pits, GM boundaries, and GM trigger zones!
 */
export function evaluatePf2eMovement(
  input: MovementEvaluationInput
): MovementEvaluationResult {
  const {
    fromCell,
    toCell,
    fromElevationFt,
    targetElevationFt,
    mode,
    speeds,
    feats,
    activeConditions = [],
    remainingActions = 3,
    enforceTurnBudget,
    zones,
    isPlayer,
  } = input;

  const lowerConds = new Set(
    activeConditions.map((c) => c.trim().toLowerCase().replace(/\s+\d+$/, ""))
  );
  const isProne = lowerConds.has("prone");
  const isEncumbered = lowerConds.has("encumbered");
  const isImmobilized =
    lowerConds.has("grabbed") ||
    lowerConds.has("restrained") ||
    lowerConds.has("immobilized") ||
    lowerConds.has("paralyzed") ||
    lowerConds.has("unconscious");

  const startGroundElevationFt = getGroundElevationAtCell(
    fromCell.gx,
    fromCell.gy,
    zones,
    { includeHiddenPits: true }
  );
  const endGroundElevationFt = getGroundElevationAtCell(
    toCell.gx,
    toCell.gy,
    zones,
    { includeHiddenPits: true }
  );

  const traversedCells = traceGridPath(fromCell, toCell);
  const horizontalDistanceFt = computePf2e5105DistanceFt(fromCell, toCell);
  const effectiveSpeedFt = getEffectiveSpeedForMode(mode, speeds, isEncumbered);

  const baseBlocked = (reason: string): MovementEvaluationResult => ({
    allowed: false,
    blockedReason: reason,
    modeUsed: mode,
    effectiveSpeedFt,
    horizontalDistanceFt,
    terrainExtraFt: 0,
    verticalCostFt: 0,
    totalMovementCostFt: horizontalDistanceFt,
    actionsRequired: 0,
    exceedsTurnBudget: false,
    startGroundElevationFt,
    endGroundElevationFt,
    resultingElevationFt: fromElevationFt,
    usedFreeLeap: false,
    requiredChecks: [],
    crossedTriggers: [],
    traversedCells,
    summaryLabel: reason,
  });

  if (isImmobilized) {
    return baseBlocked("Cannot move while Grabbed / Immobilized / Restrained.");
  }

  if (mode === "fly" && (!speeds.fly || speeds.fly <= 0)) {
    return baseBlocked("Character has no Fly Speed.");
  }
  if (mode === "burrow" && (!speeds.burrow || speeds.burrow <= 0)) {
    return baseBlocked("Character has no Burrow Speed.");
  }

  if (isProne && mode !== "crawl") {
    return baseBlocked("Prone: you can only Crawl (5 ft, 1A) or Stand (1A).");
  }

  if (mode === "crawl" && horizontalDistanceFt > 5) {
    return baseBlocked("Crawl moves a maximum of 5 ft (1 Action).");
  }

  if (mode === "step" && horizontalDistanceFt > 5) {
    return baseBlocked("Step moves a maximum of 5 ft (1 Action, no reactions).");
  }

  // Check GM boundaries and triggers along the path
  const crossedTriggers: TerrainZone[] = [];
  const seenTriggerIds = new Set<string>();
  let terrainExtraFt = 0;
  let pitCellsCrossed = 0;
  let deepestPitCrossed: TerrainZone | null = null;
  let waterCrossed: TerrainZone | null = null;
  let balanceCrossed: TerrainZone | null = null;

  for (const cell of traversedCells) {
    const cellZones = getZonesAtCell(cell.gx, cell.gy, zones);
    let cellDtExtra = 0;
    for (const z of cellZones) {
      if (isPlayer && z.kind === "boundary") {
        return baseBlocked(`Blocked by boundary: "${z.name}".`);
      }
      if (z.kind === "trigger" && !z.triggered && !seenTriggerIds.has(z.id)) {
        seenTriggerIds.add(z.id);
        crossedTriggers.push(z);
      }
      if (z.kind === "pit" && z.hidden && !z.triggered && mode !== "fly") {
        if (!seenTriggerIds.has(z.id)) {
          seenTriggerIds.add(z.id);
          crossedTriggers.push(z);
        }
      }
      if (mode !== "fly") {
        if (z.kind === "greater_difficult") {
          cellDtExtra = Math.max(cellDtExtra, 10);
        } else if (z.kind === "difficult") {
          cellDtExtra = Math.max(cellDtExtra, 5);
        }
        if (z.kind === "water") waterCrossed = z;
        if (z.kind === "balance") balanceCrossed = z;
        if (z.kind === "pit" && (!z.hidden || z.triggered)) {
          pitCellsCrossed += 1;
          if (!deepestPitCrossed || z.elevationFt < deepestPitCrossed.elevationFt) {
            deepestPitCrossed = z;
          }
        }
      }
    }
    terrainExtraFt += cellDtExtra;
  }

  if (mode === "step" && terrainExtraFt > 0) {
    return baseBlocked("Cannot Step into Difficult Terrain (PF2e rule).");
  }

  const requiredChecks: RequiredMovementCheck[] = [];
  let usedFreeLeap = false;
  let verticalCostFt = 0;

  // Target elevation: Fly can choose arbitrary mid-air elevation; ground modes settle on terrain elevation
  let resultingElevationFt =
    mode === "fly"
      ? targetElevationFt !== undefined
        ? targetElevationFt
        : Math.max(fromElevationFt, endGroundElevationFt)
      : endGroundElevationFt;

  // 1. Flight vertical costs (PF2e Player Core: Up = 2x difficult terrain, Straight Down = 0.5x safe!)
  if (mode === "fly") {
    const deltaH = resultingElevationFt - fromElevationFt;
    if (deltaH > 0) {
      // Moving upward counts as Difficult Terrain (+5 ft per 5 ft upward)
      verticalCostFt = deltaH * 2;
    } else if (deltaH < 0) {
      // Moving straight down moves 10 ft per 5 ft spent
      verticalCostFt = Math.ceil(Math.abs(deltaH) / 2 / 5) * 5;
    }
    // Flying ignores ground difficult terrain & pits
    terrainExtraFt = 0;
  } else {
    // 2. Ground / Climb / Swim elevation & gap checks
    const endsInsidePit = endGroundElevationFt < fromElevationFt;
    const crossedVisiblePitToSolidGround =
      pitCellsCrossed > 0 && endGroundElevationFt >= fromElevationFt;

    if (crossedVisiblePitToSolidGround && deepestPitCrossed) {
      const gapWidthFt = pitCellsCrossed * 5;
      const freeLeapFt = getFreeHorizontalLeapFt(effectiveSpeedFt, feats);
      // Jumping clears terrain underneath
      terrainExtraFt = 0;
      if (gapWidthFt <= freeLeapFt) {
        usedFreeLeap = true;
      } else {
        const jumpActions: 1 | 2 = feats?.quickJump ? 1 : 2;
        requiredChecks.push({
          kind: "long_jump",
          title: `Long Jump across ${deepestPitCrossed.name} (${gapWidthFt} ft gap)`,
          skillLabel: "Athletics",
          dc: 15,
          actionCost: jumpActions,
          distanceFt: gapWidthFt,
          summary: feats?.quickJump
            ? `Quick Jump (1A): Roll Athletics DC 15 — must roll >= ${gapWidthFt} to clear the pit!`
            : `Long Jump (2A, incl. 10 ft Stride): Roll Athletics DC 15 — result rounded down to 5 ft must be >= ${gapWidthFt} ft!`,
          zoneId: deepestPitCrossed.id,
          zoneName: deepestPitCrossed.name,
        });
      }
    } else if (endsInsidePit) {
      const dropFt = fromElevationFt - endGroundElevationFt;
      if (dropFt > 5) {
        const pitZones = getZonesAtCell(toCell.gx, toCell.gy, zones);
        const pit = pitZones.find((z) => z.kind === "pit");
        requiredChecks.push({
          kind: "fall",
          title: `Drop / Fall ${dropFt} ft${pit ? ` into ${pit.name}` : ""}`,
          skillLabel: "Reflex",
          dc: pit?.dc ?? 15,
          actionCost: 0,
          distanceFt: dropFt,
          summary: `Falling ${dropFt} ft deals ${Math.floor(
            dropFt / 2
          )} Bludgeoning damage & Prone (unless Cat Fall / Grab an Edge / Arrest a Fall).`,
          canGrabEdge: true,
          canArrestFall: Boolean(speeds.fly && speeds.fly > 0),
          zoneId: pit?.id,
          zoneName: pit?.name,
        });
      }
    }

    // Moving UP onto an elevated platform or out of a pit
    const climbUpFt = endGroundElevationFt - fromElevationFt;
    if (climbUpFt > 0) {
      const endZones = getZonesAtCell(toCell.gx, toCell.gy, zones);
      const startZones = getZonesAtCell(fromCell.gx, fromCell.gy, zones);
      const climbZone =
        endZones.find((z) => z.kind === "platform") ??
        startZones.find((z) => z.kind === "pit");
      const freeVertLeap = getFreeVerticalLeapFt(feats);

      if (climbUpFt <= freeVertLeap) {
        usedFreeLeap = true;
      } else if (mode === "climb" || climbUpFt > 8) {
        if (!speeds.climb || speeds.climb <= 0) {
          requiredChecks.push({
            kind: "climb",
            title: `Climb ${climbUpFt} ft${climbZone ? ` (${climbZone.name})` : ""}`,
            skillLabel: "Athletics",
            dc: climbZone?.dc ?? 15,
            actionCost: 1,
            distanceFt: climbUpFt,
            summary: `Climb (1A, Athletics DC ${climbZone?.dc ?? 15}): ${
              feats?.combatClimber ? "1 hand free" : "2 hands free & Off-Guard"
            }. Crit Fail = Fall!`,
            zoneId: climbZone?.id,
            zoneName: climbZone?.name,
          });
        }
      } else {
        // 4..8 ft height -> High Jump or Climb option
        const jumpActions: 1 | 2 = feats?.quickJump ? 1 : 2;
        requiredChecks.push({
          kind: "high_jump",
          title: `High Jump or Climb ${climbUpFt} ft`,
          skillLabel: "Athletics",
          dc: climbUpFt <= 5 ? 30 : 30,
          actionCost: jumpActions,
          distanceFt: climbUpFt,
          summary: `High Jump (Athletics DC 30: Success 5 ft, Crit 8 ft) — or switch to Climb (DC ${
            climbZone?.dc ?? 15
          }).`,
          zoneId: climbZone?.id,
          zoneName: climbZone?.name,
        });
      }
    }

    // Water / Swim check
    if (waterCrossed && (!speeds.swim || speeds.swim <= 0)) {
      requiredChecks.push({
        kind: "swim",
        title: `Swim through ${waterCrossed.name}`,
        skillLabel: "Athletics",
        dc: waterCrossed.dc ?? 15,
        actionCost: 1,
        distanceFt: horizontalDistanceFt,
        summary: `Swim (1A, Athletics DC ${
          waterCrossed.dc ?? 15
        }): Success moves 5 ft (+5 ft per 20 ft Speed), Crit +5 ft.`,
        zoneId: waterCrossed.id,
        zoneName: waterCrossed.name,
      });
    }

    // Narrow ledge / Slippery Balance check
    if (balanceCrossed) {
      requiredChecks.push({
        kind: "balance",
        title: `Balance across ${balanceCrossed.name}`,
        skillLabel: "Acrobatics",
        dc: balanceCrossed.dc ?? 15,
        actionCost: 1,
        distanceFt: horizontalDistanceFt,
        summary: `Balance (1A, Acrobatics DC ${
          balanceCrossed.dc ?? 15
        }): Off-Guard while balancing; Crit Fail = Fall!`,
        zoneId: balanceCrossed.id,
        zoneName: balanceCrossed.name,
      });
    }
  }

  const totalMovementCostFt =
    mode === "fly"
      ? Math.max(horizontalDistanceFt, verticalCostFt)
      : horizontalDistanceFt + terrainExtraFt;

  let actionsRequired = 0;
  if (totalMovementCostFt > 0 || resultingElevationFt !== fromElevationFt) {
    if (mode === "step" || mode === "crawl" || usedFreeLeap) {
      actionsRequired = 1;
    } else if (effectiveSpeedFt > 0) {
      actionsRequired = Math.max(1, Math.ceil(totalMovementCostFt / effectiveSpeedFt));
    } else {
      actionsRequired = 1;
    }
  }

  // Account for 2-action jump activity minimum when required
  for (const chk of requiredChecks) {
    if (chk.actionCost > actionsRequired) {
      actionsRequired = chk.actionCost;
    }
  }

  const exceedsTurnBudget =
    enforceTurnBudget && actionsRequired > Math.max(0, remainingActions);

  const modeTag =
    mode === "fly"
      ? "Fly"
      : mode === "climb"
      ? "Climb"
      : mode === "swim"
      ? "Swim"
      : mode === "step"
      ? "Step"
      : mode === "crawl"
      ? "Crawl"
      : usedFreeLeap
      ? "Leap"
      : "Stride";

  const summaryParts = [`${modeTag} ${totalMovementCostFt} ft`];
  if (actionsRequired > 0) {
    summaryParts.push(`${actionsRequired}A`);
  }
  if (terrainExtraFt > 0) {
    summaryParts.push(`incl. +${terrainExtraFt} ft terrain`);
  }
  if (resultingElevationFt !== fromElevationFt) {
    summaryParts.push(
      `elev ${fromElevationFt >= 0 ? `+${fromElevationFt}` : fromElevationFt} -> ${
        resultingElevationFt >= 0 ? `+${resultingElevationFt}` : resultingElevationFt
      } ft`
    );
  }
  if (requiredChecks.length > 0) {
    summaryParts.push(requiredChecks[0].title);
  }

  return {
    allowed: !exceedsTurnBudget,
    blockedReason: exceedsTurnBudget
      ? `Requires ${actionsRequired} Actions (${totalMovementCostFt} ft / ${effectiveSpeedFt} ft Speed) — only ${remainingActions} Action${
          remainingActions === 1 ? "" : "s"
        } left this turn.`
      : undefined,
    modeUsed: mode,
    effectiveSpeedFt,
    horizontalDistanceFt,
    terrainExtraFt,
    verticalCostFt,
    totalMovementCostFt,
    actionsRequired,
    exceedsTurnBudget,
    startGroundElevationFt,
    endGroundElevationFt,
    resultingElevationFt,
    usedFreeLeap,
    requiredChecks,
    crossedTriggers,
    traversedCells,
    summaryLabel: summaryParts.join(" · "),
  };
}

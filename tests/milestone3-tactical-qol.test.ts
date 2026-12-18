import test from "node:test";
import assert from "node:assert/strict";
import { isFlanked, type TokenFootprint } from "../src/features/aoe/pf2eGrid.ts";
import {
  pushUndoEntry,
  popUndoEntry,
  type UndoEntry,
} from "../src/features/combat/undoStack.ts";
import { applyDamageModifier } from "../src/features/combat/hpMath.ts";

function fp(minX: number, minY: number, width = 1, height = 1): TokenFootprint {
  const cells = [];
  for (let x = minX; x < minX + width; x++) {
    for (let y = minY; y < minY + height; y++) {
      cells.push({ x, y });
    }
  }
  return {
    minX,
    minY,
    maxX: minX + width - 1,
    maxY: minY + height - 1,
    cells,
  };
}

test("isFlanked detects opposite horizontal, vertical, and diagonal flanks on 1x1 target", () => {
  const target = fp(2, 2);
  // Horizontal opposite sides
  assert.equal(isFlanked(fp(1, 2), target, [fp(3, 2)]).flanked, true);
  // Vertical opposite sides
  assert.equal(isFlanked(fp(2, 1), target, [fp(2, 3)]).flanked, true);
  // Opposite diagonal corners
  assert.equal(isFlanked(fp(1, 1), target, [fp(3, 3)]).flanked, true);
  assert.equal(isFlanked(fp(3, 1), target, [fp(1, 3)]).flanked, true);
});

test("isFlanked rejects adjacent perpendicular positions and non-adjacent tokens on 1x1 target", () => {
  const target = fp(2, 2);
  // Perpendicular adjacent sides (left + top) -> NOT opposite
  assert.equal(isFlanked(fp(1, 2), target, [fp(2, 1)]).flanked, false);
  // Adjacent corner + adjacent side (top-left + top) -> NOT opposite
  assert.equal(isFlanked(fp(1, 1), target, [fp(2, 1)]).flanked, false);
  // Attacker 10 ft away (not adjacent)
  assert.equal(isFlanked(fp(0, 2), target, [fp(3, 2)]).flanked, false);
  // Ally 10 ft away (not adjacent)
  assert.equal(isFlanked(fp(1, 2), target, [fp(4, 2)]).flanked, false);
});

test("isFlanked supports 2x2 Large targets accurately", () => {
  // Large 2x2 target occupies cells (1,1), (2,1), (1,2), (2,2) -> rect [1..3, 1..3]
  const largeTarget = fp(1, 1, 2, 2);
  // Opposite left & right edges (even offset rows!)
  assert.equal(isFlanked(fp(0, 1), largeTarget, [fp(3, 2)]).flanked, true);
  // Opposite top & bottom edges
  assert.equal(isFlanked(fp(1, 0), largeTarget, [fp(2, 3)]).flanked, true);
  // Opposite diagonal corners
  assert.equal(isFlanked(fp(0, 0), largeTarget, [fp(3, 3)]).flanked, true);
  // Perpendicular edges (left + top) -> NOT flanked
  assert.equal(isFlanked(fp(0, 1), largeTarget, [fp(1, 0)]).flanked, false);
});

test("pushUndoEntry caps at 10 entries and popUndoEntry pops LIFO", () => {
  let stack: UndoEntry[] = [];
  for (let i = 1; i <= 12; i++) {
    stack = pushUndoEntry(stack, {
      id: `u-${i}`,
      label: `Action ${i}`,
      timestamp: i,
      eventId: `ev-${i}`,
      sessionId: "sess-1",
    });
  }
  assert.equal(stack.length, 10);
  assert.equal(stack[0].id, "u-3");
  assert.equal(stack[9].id, "u-12");

  const popped = popUndoEntry(stack);
  assert.equal(popped.entry?.id, "u-12");
  assert.equal(popped.nextStack.length, 9);
});

test("applyDamageModifier handles half, double, and +/- resistance/weakness offsets", () => {
  assert.equal(applyDamageModifier(15, "half"), 7);
  assert.equal(applyDamageModifier(15, "double"), 30);
  assert.equal(applyDamageModifier(12, { offset: -5 }), 7);
  assert.equal(applyDamageModifier(3, { offset: -5 }), 0);
  assert.equal(applyDamageModifier(10, { offset: 5 }), 15);
});

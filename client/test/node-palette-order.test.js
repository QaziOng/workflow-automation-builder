import assert from "node:assert/strict";
import { test } from "node:test";

import {
  moveNodePaletteItem,
  normalizeNodePaletteOrder,
} from "../src/utils/node-palette-order.js";

test("normalizes saved palette order and includes newly available node types", () => {
  assert.deepEqual(
    normalizeNodePaletteOrder(
      ["action", "action", "unknown", "trigger"],
      ["trigger", "action", "condition"],
    ),
    ["action", "trigger", "condition"],
  );
  assert.deepEqual(
    normalizeNodePaletteOrder("invalid", ["trigger", "action"]),
    ["trigger", "action"],
  );
});

test("moves a palette item to its dropped position without mutating the source", () => {
  const order = ["trigger", "action", "condition"];

  assert.deepEqual(
    moveNodePaletteItem(order, "condition", "trigger"),
    ["condition", "trigger", "action"],
  );
  assert.deepEqual(
    moveNodePaletteItem(order, "trigger", "condition"),
    ["action", "condition", "trigger"],
  );
  assert.deepEqual(order, ["trigger", "action", "condition"]);
  assert.equal(moveNodePaletteItem(order, "missing", "action"), order);
});

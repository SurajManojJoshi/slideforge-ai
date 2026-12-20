import test from "node:test";
import assert from "node:assert/strict";
import { txt, txtFill } from "../../src/lib/design/scene.ts";

const box = { x: 0, y: 0, w: 260, h: 120 };

test("txtFill grows short text into its box (benchmark decks never leave body text at 10 pt in empty space)", () => {
  const [plain] = txt("Detects disease earlier", box, 10, "#000");
  const [grown] = txtFill("Detects disease earlier", box, 10, 18, "#000");
  assert.equal(plain.size, 10);
  assert.ok(grown.size > 15, `expected growth, got ${grown.size}`);
  assert.ok(grown.size <= 18);
});

test("txtFill never grows text that already fills its box, and never overflows", () => {
  const long = "Machine learning systems learn patterns from historical data and apply them to new cases, ".repeat(6);
  const [grown] = txtFill(long, box, 10, 18, "#000");
  assert.ok(grown.size <= 10);
  assert.equal(grown.overflow, undefined);
});
